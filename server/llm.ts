/**
 * 极简的 OpenAI 兼容流式客户端。只用「流式文本」这一项能力，
 * 所以千问、GLM、DeepSeek 这类提供 OpenAI 兼容接口的模型都能直接接。
 */
import type { Config } from './config.ts';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type LlmErrorKind = 'quota' | 'auth' | 'rate_limit' | 'bad_request' | 'upstream' | 'timeout' | 'network';

// 注意：本地服务用 Node 自带的类型剥离运行，不支持构造函数参数属性写法
export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  readonly status: number | undefined;

  constructor(kind: LlmErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'LlmError';
    this.kind = kind;
    this.status = status;
  }
}

export interface StreamChatOptions {
  messages: ChatMessage[];
  maxTokens: number;
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
  /** 每收到一段增量调用一次；返回 true 表示在下一个换行处停下。 */
  stopWhen?: (text: string, outputTokens: number) => boolean;
  /** 等第一个 token 的最长时间，超过就按超时处理。 */
  firstTokenTimeoutMs?: number;
  /** 整次请求的硬上限，从发起请求算起；超过就把已有内容当作一段返回。 */
  hardTimeoutMs?: number;
  temperature?: number;
}

export interface StreamChatResult {
  text: string;
  /** stop：模型自然结束；budget：到了预算，在行边界停下；length：达到 max_tokens。 */
  finish: 'stop' | 'budget' | 'length';
  /** 模型自己说「说完了」（带 finish_reason）。排查输出不完整的问题时用 */
  modelFinished: boolean;
  outputTokens: number;
  model: string;
  firstTokenMs: number;
}

/** 粗略估算 token 数：ASCII 约 3.5 个字符一个 token，中文约 0.8 个一个。 */
export function estimateTokens(text: string): number {
  let ascii = 0;
  let wide = 0;
  for (const char of text) {
    if (char.codePointAt(0)! > 0x7f) wide += 1;
    else ascii += 1;
  }
  return Math.ceil(ascii / 3.5 + wide * 0.8);
}

const QUOTA_WORDS = /freetier|allocationquota|arrearage|quota|balance|额度|欠费|余量|insufficient/i;

export function classifyError(status: number, body: string): LlmErrorKind {
  if (QUOTA_WORDS.test(body)) return 'quota';
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (status === 400 || status === 404 || status === 422) return 'bad_request';
  return 'upstream';
}

interface StreamChunk {
  choices?: {
    delta?: { content?: string | null };
    finish_reason?: string | null;
  }[];
  usage?: { completion_tokens?: number };
  /** 有些服务在流里报错：状态码是 200，错误放在数据块里 */
  error?: unknown;
}

function isAbort(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
}

/**
 * 发起一次流式请求，边收边通过 onDelta 吐出增量，结束后返回完整文本。
 *
 * stopWhen 返回 true 后不会立刻断开，而是等到下一个换行才停，
 * 这样小步请求的截断点总是落在完整的行上，续写时不会有半行。
 */
export async function streamChat(
  config: Config,
  model: string,
  options: StreamChatOptions,
): Promise<StreamChatResult> {
  const { messages, maxTokens, onDelta, stopWhen } = options;
  const started = performance.now();
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  // 是我们自己等不下去了（首字超时，或者整次到了上限），不是对方断开
  let timedOut = false;
  const giveUp = () => {
    timedOut = true;
    controller.abort();
  };
  // 首个 token 有独立超时
  let firstTokenTimer: ReturnType<typeof setTimeout> | undefined;
  let hardTimer: ReturnType<typeof setTimeout> | undefined;
  const armFirstTokenTimeout = () => {
    firstTokenTimer = setTimeout(giveUp, options.firstTokenTimeoutMs ?? 20000);
  };
  // 整次请求的上限从发起时就开始计：平台对单次请求有硬性的时长上限，
  // 首字等得久，留给后面写的就少，不能等首字到了才开始算
  const armHardTimeout = () => {
    hardTimer = setTimeout(giveUp, options.hardTimeoutMs ?? 90000);
  };
  armFirstTokenTimeout();
  armHardTimeout();

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let text = '';
  let finish: StreamChatResult['finish'] = 'stop';
  // 模型通常在最后一个数据块里才报告真实用量；在那之前用估算值判断预算
  let reportedTokens = 0;
  let outputTokens = 0;
  let firstTokenMs = 0;
  let cutting = false;
  // 到预算时恰好停在一行末尾：先不断，看模型是就此收尾，还是接着往下写
  let heldAt = -1;
  // 模型说完了（带 finish_reason），或者服务明确发了结束信号，这一次才算完整
  let sawEnd = false;
  let sawFinish = false;

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: maxTokens,
        temperature: options.temperature ?? 0.5,
        ...config.extraBody,
      }),
    });

    if (!response.ok) {
      const body = (await response.text().catch(() => '')).slice(0, 600);
      throw new LlmError(classifyError(response.status, body), `模型接口返回 ${response.status}：${body}`, response.status);
    }
    if (!response.body) throw new LlmError('upstream', '模型接口没有返回内容');

    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let done = false;

    while (!done) {
      const { value, done: streamEnded } = await reader.read();
      if (streamEnded) break;
      // 已经主动断开（到了上限）：手上有的内容照常返回，不再往下读
      if (controller.signal.aborted) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') {
          sawEnd = true;
          done = true;
          break;
        }
        let chunk: StreamChunk;
        try {
          chunk = JSON.parse(payload) as StreamChunk;
        } catch {
          continue;
        }
        if (chunk.error) {
          const detail = JSON.stringify(chunk.error).slice(0, 600);
          throw new LlmError(classifyError(0, detail), `模型接口在输出中途报错：${detail}`);
        }
        if (typeof chunk.usage?.completion_tokens === 'number') reportedTokens = chunk.usage.completion_tokens;
        const choice = chunk.choices?.[0];
        const delta = choice?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          if (!firstTokenMs) {
            firstTokenMs = performance.now() - started;
            clearTimeout(firstTokenTimer);
          }
          // 暂扣期间的内容先不往外发：模型接着写就丢掉，就此收尾就补发
          const emit = heldAt === -1;
          text += delta;
          outputTokens = reportedTokens || estimateTokens(text);
          if (emit) onDelta?.(delta);

          if (heldAt === -1) {
            if (stopWhen?.(text, outputTokens)) {
              if (text.endsWith('\n')) heldAt = text.length;
              else cutting = true;
            }
            // 到了预算、正在等行尾：这一行一结束就停在这里，看模型是收尾还是接着写
            if (cutting && text.endsWith('\n')) heldAt = text.length;
          } else if (text.includes('\n', heldAt) || outputTokens > maxTokens * 1.2) {
            // 模型接着往下写了：在刚才那一行的末尾断开
            text = text.slice(0, heldAt);
            finish = 'budget';
            done = true;
            break;
          }
          // 离预算太远就不等行尾了，直接断
          if (cutting && heldAt === -1 && outputTokens > maxTokens * 1.2) {
            finish = 'budget';
            done = true;
            break;
          }
        }
        if (choice?.finish_reason) {
          sawEnd = true;
          sawFinish = true;
          finish = choice.finish_reason === 'length' ? 'length' : 'stop';
        }
      }
      if (finish === 'budget') controller.abort();
    }
  } catch (err) {
    if (finish === 'budget') {
      // 预算截断是我们主动断开的，不算错误
    } else if (isAbort(err) || options.signal?.aborted) {
      if (options.signal?.aborted) throw err;
      if (text.length > 0) {
        finish = 'budget';
      } else {
        throw new LlmError('timeout', '模型响应超时，没有在限定时间内返回内容');
      }
    } else if (err instanceof LlmError) {
      throw err;
    } else {
      throw new LlmError('network', `连不上模型接口：${(err as Error).message}`);
    }
  } finally {
    clearTimeout(firstTokenTimer);
    clearTimeout(hardTimer);
    options.signal?.removeEventListener('abort', onAbort);
    await reader?.cancel().catch(() => undefined);
  }

  // 连接断了，没等到结束标记：手上的内容只是一段，不算写完，让调用方带着它续写
  if (!sawEnd && !timedOut && finish !== 'budget') {
    // 到预算时暂扣的那一段也不要，它可能停在半行
    if (heldAt !== -1) text = text.slice(0, heldAt);
    if (text) finish = 'budget';
    else throw new LlmError('upstream', '模型接口的连接中断了，没有返回内容');
  }
  if (!text && finish === 'budget') finish = 'stop';
  // 等到上限自己断开的：已经写出来的内容算一段，让前端带着它续写；一个字都没有就按超时处理
  if (timedOut) {
    if (text) {
      if (finish === 'stop') finish = 'budget';
    } else {
      throw new LlmError('timeout', '模型响应超时，没有在限定时间内返回内容');
    }
  }
  // 模型在那一行之后自然收尾了：把暂扣的内容补发出去
  if (heldAt !== -1 && finish !== 'budget') onDelta?.(text.slice(heldAt));
  // 模型在最后报告了真实用量就用它：显示给用户的数、冒烟报告里的额度消耗都该是实数，不是估算
  return { text, finish, modelFinished: sawFinish, outputTokens: reportedTokens || outputTokens, model, firstTokenMs };
}
