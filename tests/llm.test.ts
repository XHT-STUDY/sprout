import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../server/config.ts';
import { classifyError, estimateTokens, streamChat, type ChatMessage } from '../server/llm.ts';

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

/** 一个假的流式响应：按顺序吐出几段文本，最后带上结束原因 */
function sse(content: string[], finishReason = 'stop'): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const frame = (payload: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      for (const text of content) frame({ id: 'mock', choices: [{ index: 0, delta: { content: text } }] });
      frame({ id: 'mock', choices: [{ index: 0, delta: {}, finish_reason: finishReason }], usage: { completion_tokens: 42 } });
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, { status: 200 });
}

function stubFetch(response: Response) {
  vi.stubGlobal('fetch', vi.fn(async () => response));
}

/** 一个会卡住的流：先吐出一段，然后迟迟不给下一段。会响应中止信号，和真实的请求一样。 */
function stalling(first: string, delayMs: number): void {
  const encoder = new TextEncoder();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const signal = init.signal as AbortSignal;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          if (first) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: first } }] })}\n\n`));
          }
          signal.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')), { once: true });
          setTimeout(() => {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: '迟到的' } }] })}\n\n`));
            controller.close();
          }, delayMs);
        },
      });
      return new Response(stream, { status: 200 });
    }),
  );
}

afterEach(() => {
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
