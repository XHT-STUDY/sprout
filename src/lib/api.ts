import { messageForError, type RunFinish, type RunRequest } from './protocol.ts';
import { readSseStream } from './sse.ts';

export class RunApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'RunApiError';
    this.code = code;
    this.status = status;
  }
}

export interface RunResult {
  finish: RunFinish;
  outputTokens: number;
  model: string;
  firstTokenMs: number;
}

/**
 * 发起一次小步请求并消费它的流。返回时这一次请求已经结束；
 * finish 为 budget 表示到了预算、还没写完，需要带着已有内容续写。
 */
export async function streamRun(
  body: RunRequest,
  handlers: { onDelta: (text: string) => void; onModel?: (model: string) => void },
  signal: AbortSignal,
): Promise<RunResult> {
  let response: Response;
  try {
    response = await fetch('/api/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new RunApiError('network_error', messageForError('network_error'), 0);
  }

  if (!response.ok) {
    let code = 'http_error';
    let message = `请求失败（${response.status}）`;
    try {
      const data = (await response.json()) as { error?: { code?: string; message?: string } };
      code = data.error?.code ?? code;
      message = data.error?.message ?? message;
    } catch {
      // 响应不是 JSON，用默认提示
    }
    throw new RunApiError(code, messageForError(code, message), response.status);
  }

  let result: RunResult | null = null;
  await readSseStream(response, (event) => {
    if (event.event === 'delta') {
      handlers.onDelta((JSON.parse(event.data) as { text: string }).text);
    } else if (event.event === 'start') {
      handlers.onModel?.((JSON.parse(event.data) as { model: string }).model);
    } else if (event.event === 'done') {
      result = JSON.parse(event.data) as RunResult;
    } else if (event.event === 'error') {
      const data = JSON.parse(event.data) as { code: string; message: string };
      throw new RunApiError(data.code, messageForError(data.code, data.message), 200);
    }
  });

  if (!result) throw new RunApiError('stream_ended', messageForError('stream_ended'), 200);
  return result;
}

export async function fetchHealth(): Promise<{ ok: boolean; model: string; backupModel: string; configured: boolean }> {
  const response = await fetch('/api/health', { cache: 'no-store' });
  if (!response.ok) throw new Error(`health ${response.status}`);
  return (await response.json()) as { ok: boolean; model: string; backupModel: string; configured: boolean };
}
