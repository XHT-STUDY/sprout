import { LlmError, streamChat } from '../llm.ts';
import { getConfig } from '../config.ts';
import { checkRateLimit } from '../limiter.ts';
import { buildMessages, tokenBudgetFor } from '../prompts.ts';
import { error, route } from '../router.ts';
import { runRequestSchema, type RunFinish } from '../../src/lib/protocol.ts';

/** 这些错误值得换备用模型再试一次 */
const QUOTA_COOLDOWN_MS = 10 * 60 * 1000;
const exhaustedUntil = new Map<string, number>();

function sseHeaders(): Record<string, string> {
  return {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  };
}

function describeError(err: unknown): { code: string; message: string } {
  if (err instanceof LlmError) {
    switch (err.kind) {
      case 'quota':
        return { code: 'quota_exhausted', message: '模型的免费额度已经用完，暂时无法继续生成' };
      case 'rate_limit':
        return { code: 'rate_limited', message: '当前使用的人有点多，稍等几秒再试' };
      case 'timeout':
        return { code: 'timeout', message: '模型响应超时了，请重试' };
      default:
        console.warn(`[run] 模型出错（${err.kind}）：${err.message}`);
        return { code: 'model_error', message: '模型服务暂时不可用，请稍后重试' };
    }
  }
  return { code: 'model_error', message: '模型服务暂时不可用，请稍后重试' };
}

/**
 * 一次小步请求：模型流式输出一段文本（一个阶段，或一个文件的一段）。
 * 到了预算会在行边界停下并返回 finished: false，由前端发起续写。
 */
route('POST', '/api/run', async ({ request, env, clientIp }) => {
  const config = getConfig(env);

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return error(400, 'bad_request', '请求不是合法的 JSON');
  }
  const parsed = runRequestSchema.safeParse(payload);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('；');
    return error(400, 'bad_request', '请求内容不合法', { detail });
  }
  if (!config.apiKey) return error(503, 'not_configured', '站点还没有配置模型密钥');

  const limit = checkRateLimit(clientIp ?? 'unknown', config.rateLimits);
  if (!limit.ok) {
    return error(429, 'rate_limited', '请求太频繁了，稍等片刻再试', {
      retryAfterSec: Math.max(1, Math.ceil(limit.retryAfterMs / 1000)),
    });
  }

  const body = parsed.data;
  const messages = buildMessages(body);
  const tokenBudget = tokenBudgetFor(body.stage, config.maxTokensPerRequest);
  const started = performance.now();

  // 主模型额度用完后先冷却一会儿，后续请求直接走备用模型
  const now = Date.now();
  const candidates = [config.model, config.backupModel].filter(
    (model, index, list) => model && list.indexOf(model) === index && (exhaustedUntil.get(model) ?? 0) <= now,
  );

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      let emitted = 0;
      let lastFailure: { code: string; message: string } | undefined;

      try {
        for (const model of candidates) {
          try {
            send('start', { model });
            const result = await streamChat(config, model, {
              messages,
              maxTokens: Math.round(tokenBudget * 1.5),
              signal: request.signal,
              // 云函数单次最长 30 秒：整次请求的上限必须比它短，否则平台会先把连接掐断，
              // 用户看到的就成了「连接中断」，而不是带着已写的内容续写
              firstTokenTimeoutMs: Math.min(12_000, config.runBudgetMs / 2),
              hardTimeoutMs: config.runBudgetMs,
              onDelta: (text) => {
                emitted += 1;
                send('delta', { text });
              },
              stopWhen: (_text, tokens) => tokens >= tokenBudget || performance.now() - started > config.runBudgetMs * 0.6,
            });
            // 达到 max_tokens 说明内容被上限截断了，让前端带着已有内容续写
            const finish: RunFinish = result.finish === 'length' ? 'budget' : result.finish;
            send('done', {
              finish,
              outputTokens: result.outputTokens,
              model: result.model,
              firstTokenMs: Math.round(result.firstTokenMs),
            });
            return;
          } catch (err) {
            // 已经输出了一部分就不能换模型重来，否则内容会接不上
            if (emitted > 0) throw err;
            lastFailure = describeError(err);
            if (err instanceof LlmError && err.kind === 'quota') exhaustedUntil.set(model, Date.now() + QUOTA_COOLDOWN_MS);
            console.warn(`[run] ${model} 不可用，尝试下一个模型`);
          }
        }
        send('error', lastFailure ?? describeError(new Error('没有可用的模型')));
      } catch (err) {
        // 中途断开：告诉前端，并保留已经收到的内容
        const described =
          request.signal.aborted ? { code: 'aborted', message: '已停止' } : describeError(err);
        try {
          send('error', described);
        } catch {
          // 流已关闭
        }
      } finally {
        try {
          controller.close();
        } catch {
          // 已关闭
        }
      }
    },
  });

  return new Response(stream, { headers: sseHeaders() });
});
