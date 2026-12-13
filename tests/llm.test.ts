import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../server/config.ts';
import { classifyError, estimateTokens, streamChat, type ChatMessage, type StreamChatResult } from '../server/llm.ts';
import { rawSse, sse, stalling } from './helpers/upstream.ts';

const config: Config = {
  apiKey: 'sk-test',
  baseUrl: 'http://mock/v1',
  model: 'mock',
  backupModel: 'backup',
  maxTokensPerRequest: 10,
  runBudgetMs: 25000,
  extraBody: {},
  rateLimits: { short: 1, long: 1 },
};
const messages: ChatMessage[] = [{ role: 'user', content: '写一个文件' }];
/** 预算很小，方便用几段短文本触发截断 */
const budget = { maxTokens: 10, stopWhen: (_text: string, tokens: number) => tokens >= 10 };
const long = 'a'.repeat(40);

function stubFetch(response: Response) {
  vi.stubGlobal('fetch', vi.fn(async () => response));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('小步请求的截断', () => {
  it('到了预算先写到行尾；模型接着往下写，就在那一行末尾断开，后面的内容不往外发', async () => {
    stubFetch(sse([long, ' b\n', 'c\n']));
    const deltas: string[] = [];
    const result = await streamChat(config, 'mock', { ...budget, messages, onDelta: (text) => deltas.push(text) });
    expect(result.finish).toBe('budget');
    expect(result.text).toBe(`${long} b\n`);
    expect(deltas.join('')).toBe(result.text);
  });

  it('预算恰好在一行末尾用完、模型就此收尾：算正常结束，不用再多续写一次', async () => {
    stubFetch(sse([long, ' b\n']));
    const result = await streamChat(config, 'mock', { ...budget, messages });
    expect(result.finish).toBe('stop');
    expect(result.text).toBe(`${long} b\n`);
  });

  it('到预算后模型在同一行上又补了几个字才结束：内容一个不少', async () => {
    // 预算放大一点：离预算太远（超过 1.2 倍）才会不再等、直接断开
    const wide = { maxTokens: 50, stopWhen: (_text: string, tokens: number) => tokens >= 50 };
    const start = 'a'.repeat(180);
    const deltas: string[] = [];
    stubFetch(sse([start, ' b\n', ' tail']));
    const result = await streamChat(config, 'mock', { ...wide, messages, onDelta: (text) => deltas.push(text) });
    expect(result.finish).toBe('stop');
    expect(result.text).toBe(`${start} b\n tail`);
    expect(deltas.join('')).toBe(result.text);
  });

  it('到预算后模型在同一行上写个没完，超过了 1.2 倍预算就不再等', async () => {
    const wide = { maxTokens: 50, stopWhen: (_text: string, tokens: number) => tokens >= 50 };
    const start = 'a'.repeat(180);
    stubFetch(sse([start, ' b\n', 'c'.repeat(80)]));
    const result = await streamChat(config, 'mock', { ...wide, messages });
    expect(result.finish).toBe('budget');
    expect(result.text).toBe(`${start} b\n`);
  });

  it('达到 max_tokens 被截断时如实报告，不冒充正常结束', async () => {
    stubFetch(sse([long], 'length'));
    const result = await streamChat(config, 'mock', { ...budget, messages });
    expect(result.finish).toBe('length');
  });

  it('一个字都没输出就到了预算，也算正常结束', async () => {
    stubFetch(sse([]));
    const result = await streamChat(config, 'mock', { ...budget, messages });
    expect(result.finish).toBe('stop');
    expect(result.text).toBe('');
  });
});

describe('token 用量', () => {
  it('模型在最后报告了真实用量，就用它，不再用估算值', async () => {
    stubFetch(sse([long]));
    const result = await streamChat(config, 'mock', { maxTokens: 100, stopWhen: () => false, messages });
    expect(result.outputTokens).toBe(42);
    expect(result.outputTokens).not.toBe(estimateTokens(long));
  });
});

describe('等不下去的时候', () => {
  it('写到一半模型卡住了：手上已有的内容算一段，让前端续写，而不是报错', async () => {
    stalling('already written', 400);
    const result = await streamChat(config, 'mock', { ...budget, messages, hardTimeoutMs: 40 });
    expect(result.finish).toBe('budget');
    expect(result.text).toBe('already written');
  });

  it('等不到第一个字就按超时处理', async () => {
    stalling('', 400);
    await expect(streamChat(config, 'mock', { ...budget, messages, firstTokenTimeoutMs: 40 })).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('整次请求的上限从发起时算起：首字等得再久，也不会超出平台给的时长', async () => {
    vi.useFakeTimers();
    // 一个由测试控制的数据流：想让它什么时候吐内容都行，请求中止时跟着断开
    let source: ReadableStreamDefaultController<Uint8Array> | undefined;
    const encoder = new TextEncoder();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            source = controller;
          },
        });
        init.signal?.addEventListener('abort', () => source?.error(new DOMException('Aborted', 'AbortError')), { once: true });
        return new Response(stream, { status: 200 });
      }),
    );
    let outcome: StreamChatResult | undefined;
    void streamChat(config, 'mock', { ...budget, messages, firstTokenTimeoutMs: 1000, hardTimeoutMs: 200 }).then((result) => {
      outcome = result;
    });

    await vi.advanceTimersByTimeAsync(150);
    // 第 150 毫秒模型才开口，然后卡住。从发起算起已经 210 毫秒，超过了 200 毫秒的上限
    source?.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'late' } }] })}\n\n`));
    await vi.advanceTimersByTimeAsync(60);
    expect(outcome).toMatchObject({ finish: 'budget', text: 'late' });
  });
});

describe('输出没有正常结束', () => {
  const delta = (content: string) => ({ choices: [{ index: 0, delta: { content } }] });

  it('连接说断就断、没等到结束标记：手上的内容只算一段，不冒充写完', async () => {
    // 真实模型出现过：只发来 main.js 这七个字符，连接就断了
    stubFetch(rawSse([delta('main.js')]));
    const result = await streamChat(config, 'mock', { ...budget, messages });
    expect(result).toMatchObject({ finish: 'budget', text: 'main.js', modelFinished: false });
  });

  it('只有结束信号、没有 finish_reason，也算说完了', async () => {
    stubFetch(rawSse([delta('写完了'), '[DONE]']));
    const result = await streamChat(config, 'mock', { ...budget, messages });
    expect(result).toMatchObject({ finish: 'stop', text: '写完了', modelFinished: false });
  });

  it('一个字都没有、也没有结束标记：按接口出错处理', async () => {
    stubFetch(rawSse([]));
    await expect(streamChat(config, 'mock', { ...budget, messages })).rejects.toMatchObject({ kind: 'upstream' });
  });

  it('状态码是 200、错误夹在数据里：照样按错误抛出，不把前面的半截当成完整结果', async () => {
    stubFetch(rawSse([delta('main.js'), { error: { code: 'data_inspection_failed', message: 'Output data may contain inappropriate content.' } }, '[DONE]']));
    await expect(streamChat(config, 'mock', { ...budget, messages })).rejects.toMatchObject({ kind: 'upstream' });
  });

  it('正常的结束：如实记下模型说完了', async () => {
    stubFetch(sse(['写完了']));
    const result = await streamChat(config, 'mock', { ...budget, messages });
    expect(result.modelFinished).toBe(true);
  });
});

describe('模型的错误', () => {
  it('额度用完按额度错误处理，而不是当成普通的服务器错误', async () => {
    stubFetch(
      new Response(JSON.stringify({ error: { message: "This model's free quota is used up", code: 'AllocationQuota.FreeTierOnly' } }), {
        status: 403,
      }),
    );
    await expect(streamChat(config, 'mock', { ...budget, messages })).rejects.toMatchObject({ kind: 'quota', status: 403 });
  });

  it('密钥不对时带着状态码抛出', async () => {
    stubFetch(new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 }));
    await expect(streamChat(config, 'mock', { ...budget, messages })).rejects.toMatchObject({ kind: 'auth', status: 401 });
  });
});

describe('错误的分类', () => {
  it('额度相关的字样优先于状态码', () => {
    expect(classifyError(403, 'AllocationQuota.FreeTierOnly')).toBe('quota');
    expect(classifyError(429, '额度已用完')).toBe('quota');
  });

  it('其余按状态码', () => {
    expect(classifyError(429, 'too many requests')).toBe('rate_limit');
    expect(classifyError(401, '')).toBe('auth');
    expect(classifyError(404, 'model not found')).toBe('bad_request');
    expect(classifyError(500, '')).toBe('upstream');
  });
});

describe('估算 token', () => {
  it('同样多的字，中文比英文更费 token', () => {
    expect(estimateTokens('中文中文中文')).toBeGreaterThan(estimateTokens('abcdefghij'));
    expect(estimateTokens('')).toBe(0);
  });
});
