/**
 * 打包后的云函数要能直接调用。
 * 线上跑的是 dist/cloud-functions 里打包好的文件，不是源码。这里用和构建脚本相同的选项
 * 在内存里打一次包，再按平台调用云函数的方式真的调一遍。
 */
import path from 'node:path';
import { build } from 'esbuild';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FUNCTION_BUILD_OPTIONS, FUNCTIONS_DIR } from '../scripts/build-functions.ts';
import { sse, stalling } from './helpers/upstream.ts';

interface Context {
  request: Request;
  /** 平台传进来的环境变量 */
  env?: Record<string, string | undefined>;
  clientIp?: string;
}

type CloudFunction = (context: Context) => Promise<Response> | Response;

let loads = 0;

/**
 * 按平台调用云函数的方式拿到入口函数。
 * 每次都重新打一份、当作新模块引入：模块里的状态（比如限流的计数）不会在测试之间串掉。
 */
async function loadFunction(name: 'health' | 'run' | 'stream-test'): Promise<CloudFunction> {
  const output = await build({
    ...FUNCTION_BUILD_OPTIONS,
    entryPoints: [path.join(FUNCTIONS_DIR, `${name}.ts`)],
    write: false,
    logLevel: 'silent',
  });
  // 打好的包不落盘，直接当成一个模块引入。末尾带上序号，否则内容相同的包会被当成同一个模块
  const code = `${output.outputFiles[0].text}\n// 第 ${++loads} 份`;
  const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  const loaded = (await import(url)) as { default: CloudFunction; onRequest?: CloudFunction };
  // 平台靠导出的名字认入口函数（onRequest）。打包之后这个名字必须还在，否则线上没有这个接口的路由：
  // 2026-12-13 在平台上实测过，只导出 default 的那一版，/api/health 返回的是首页
  expect(loaded.onRequest).toBe(loaded.default);
  return loaded.default;
}

/** 把响应里的 SSE 拆成 [事件名, 数据] */
async function readEvents(response: Response): Promise<[string, Record<string, unknown>][]> {
  const text = await response.text();
  return text
    .split('\n\n')
    .filter(Boolean)
    .map((frame) => {
      const [event, data] = frame.split('\n');
      return [event.slice('event: '.length), JSON.parse(data.slice('data: '.length))];
    });
}

const ENV = { LLM_API_KEY: 'secret-key', LLM_BASE_URL: 'https://model.local/v1/', LLM_MODEL: 'online-model' };
const leadRequest = { stage: 'lead', request: '做一个番茄钟', project: { files: {} } };
const post = (body: unknown) =>
  new Request('http://sprout.local/api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('健康检查', () => {
  it('只报模型名和是否配好，不带密钥', async () => {
    const onRequest = await loadFunction('health');
    const response = await onRequest({ request: new Request('http://sprout.local/api/health'), env: ENV });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({ ok: true, model: 'online-model', backupModel: 'qwen3.8-omni-flash', configured: true });
    expect(JSON.stringify(body)).not.toContain('secret-key');
  });

  it('没有密钥时如实说没配好', async () => {
    const onRequest = await loadFunction('health');
    const { LLM_API_KEY: _key, ...withoutKey } = ENV;
    const body = await (await onRequest({ request: new Request('http://sprout.local/api/health'), env: withoutKey })).json();
    expect(body).toMatchObject({ configured: false });
  });

  it('没有这个接口就说没有', async () => {
    const onRequest = await loadFunction('health');
    const response = await onRequest({ request: new Request('http://sprout.local/api/nope'), env: ENV });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('生成接口', () => {
  it('发给模型的请求带着密钥；返回的流按 开始、增量、结束 的顺序出来', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => sse(['{"intent":"create"', ',"title":"番茄钟"}']));
    vi.stubGlobal('fetch', fetchMock);
    const onRequest = await loadFunction('run');

    const response = await onRequest({ request: post(leadRequest), env: ENV, clientIp: '203.0.113.7' });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('text/event-stream');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://model.local/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret-key');
    const sent = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(sent).toMatchObject({
      model: 'online-model',
      stream: true,
      stream_options: { include_usage: true },
      enable_thinking: false,
    });
    // 领队的输出预算是 600 个 token，给模型的上限放到 1.5 倍
    expect(sent.max_tokens).toBe(900);

    expect(await readEvents(response)).toEqual([
      ['start', { model: 'online-model' }],
      ['delta', { text: '{"intent":"create"' }],
      ['delta', { text: ',"title":"番茄钟"}' }],
      ['done', expect.objectContaining({ finish: 'stop', model: 'online-model', outputTokens: 42 })],
    ]);
  });

  it('没配密钥：直接说明，不去调模型', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const onRequest = await loadFunction('run');

    const response = await onRequest({ request: post(leadRequest), env: {} });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: 'not_configured' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('请求不合法：指出哪里不对，不去调模型', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const onRequest = await loadFunction('run');

    const response = await onRequest({
      request: post({ stage: 'engineer', request: '写代码', project: { files: {} } }),
      env: ENV,
    });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body).toMatchObject({ error: { code: 'bad_request' } });
    expect(JSON.stringify(body)).toContain('工程师阶段必须指定要写的文件');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('模型卡住了：到了时间上限就带着已经写出来的内容返回，不等着被平台掐断', async () => {
    stalling('已经写了一半', 400);
    const onRequest = await loadFunction('run');

    const response = await onRequest({
      request: post(leadRequest),
      env: { ...ENV, RUN_BUDGET_MS: '120' },
      clientIp: '203.0.113.7',
    });
    const events = await readEvents(response);
    expect(events.map(([name]) => name)).toEqual(['start', 'delta', 'done']);
    expect(events.at(-1)?.[1]).toMatchObject({ finish: 'budget' });
  });

  it('同一个 IP 请求太频繁会被限流，并告诉它要等多久；别的 IP 不受影响', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => sse(['{"intent":"answer"}']));
    vi.stubGlobal('fetch', fetchMock);
    const onRequest = await loadFunction('run');
    const env = { ...ENV, RATE_LIMIT_SHORT: '1' };

    const first = await onRequest({ request: post(leadRequest), env, clientIp: '203.0.113.7' });
    expect(first.status).toBe(200);
    await first.text();

    const second = await onRequest({ request: post(leadRequest), env, clientIp: '203.0.113.7' });
    expect(second.status).toBe(429);
    const { error } = (await second.json()) as { error: { code: string; retryAfterSec?: number } };
    expect(error.code).toBe('rate_limited');
    expect(error.retryAfterSec).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const other = await onRequest({ request: post(leadRequest), env, clientIp: '203.0.113.8' });
    expect(other.status).toBe(200);
  });
});

describe('流式链路自检', () => {
  it('先给一条，之后每秒一条，最后标明结束', async () => {
    const onRequest = await loadFunction('stream-test');
    const response = await onRequest({ request: new Request('http://sprout.local/api/stream-test?seconds=1') });
    expect(response.headers.get('Content-Type')).toContain('text/event-stream');
    expect(response.headers.get('X-Accel-Buffering')).toBe('no');

    const frames = (await response.text()).trim().split('\n\n');
    expect(frames.slice(0, 2).map((frame) => JSON.parse(frame.slice('data: '.length)).i)).toEqual([1, 2]);
    expect(frames.at(-1)).toBe('event: done\ndata: {}');
  }, 10_000);
});
