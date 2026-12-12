export interface SseEvent {
  event: string;
  data: string;
}

function dispatch(block: string, onEvent: (event: SseEvent) => void): void {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  if (data.length > 0) onEvent({ event, data: data.join('\n') });
}

/** 逐条读取 SSE 响应。连接被取消时抛出中止错误，由调用方决定如何处理。 */
export async function readSseStream(response: Response, onEvent: (event: SseEvent) => void): Promise<void> {
  if (!response.body) throw new Error('响应没有内容');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const drain = (final: boolean) => {
    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      dispatch(block, onEvent);
      boundary = buffer.indexOf('\n\n');
    }
    if (final && buffer.trim()) dispatch(buffer, onEvent);
  };

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      drain(false);
    }
    buffer = (buffer + decoder.decode()).replace(/\r\n/g, '\n');
    drain(true);
  } finally {
    // 中途抛错或被调用方中止时，别让连接在后台继续下载
    await reader.cancel().catch(() => undefined);
  }
}
