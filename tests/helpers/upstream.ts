/**
 * 测试用的假模型接口。tests/llm.test.ts 和 tests/bundle.test.ts 共用。
 */
import { vi } from 'vitest';

/** 一个假的流式响应：按顺序吐出几段文本，最后带上结束原因 */
export function sse(content: string[], finishReason = 'stop'): Response {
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

/** 自己拼数据帧的假响应，用来模拟不守规矩的接口：没说完就断开、错误夹在数据里 */
export function rawSse(frames: unknown[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(`data: ${typeof frame === 'string' ? frame : JSON.stringify(frame)}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, { status: 200 });
}

/** 一个会卡住的流：先吐出一段，然后迟迟不给下一段。会响应中止信号，和真实的请求一样。 */
export function stalling(first: string, delayMs: number): void {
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
            // 请求已经断了就不再往里写
            if (signal.aborted) return;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: '迟到的' } }] })}\n\n`));
            controller.close();
          }, delayMs);
        },
      });
      return new Response(stream, { status: 200 });
    }),
  );
}
