import { route } from '../router.ts';

const MAX_SECONDS = 120;

const RUNTIME_HEADER =
  typeof process !== 'undefined' && process.versions?.node ? `node ${process.versions.node}` : 'unknown';

/**
 * 流式链路冒烟测试：每秒推一条事件，共 `seconds` 条。
 * 用来确认托管平台会不会缓冲或截断长连接，并量出实际的截断时间。
 */
route('GET', '/api/stream-test', ({ request }) => {
  const requested = Number(new URL(request.url).searchParams.get('seconds'));
  const seconds = Math.min(Math.max(Number.isFinite(requested) && requested > 0 ? requested : 60, 1), MAX_SECONDS);
  const encoder = new TextEncoder();
  const started = Date.now();
  let timer: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let sent = 0;
      const push = () => {
        sent += 1;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ i: sent, ms: Date.now() - started })}\n\n`));
      };
      push();
      timer = setInterval(() => {
        push();
        if (sent >= seconds) {
          controller.enqueue(encoder.encode('event: done\ndata: {}\n\n'));
          controller.close();
          clearInterval(timer);
        }
      }, 1000);
    },
    cancel() {
      clearInterval(timer);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // 关闭反向代理的缓冲，否则事件会被攒到结束才一起发出
      'X-Accel-Buffering': 'no',
      'X-Runtime': RUNTIME_HEADER,
    },
  });
});
