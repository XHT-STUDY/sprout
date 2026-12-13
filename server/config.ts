import type { Env } from './router.ts';
import { DEFAULT_RATE_LIMITS, type RateLimits } from './limiter.ts';

export interface Config {
  apiKey: string;
  baseUrl: string;
  model: string;
  backupModel: string;
  maxTokensPerRequest: number;
  runBudgetMs: number;
  /** 随请求发给模型的额外参数（JSON），用来放各厂商自己的开关。 */
  extraBody: Record<string, unknown>;
  rateLimits: RateLimits;
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = value === undefined ? Number.NaN : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseExtraBody(raw: string | undefined): Record<string, unknown> {
  const fallback: Record<string, unknown> = { enable_thinking: false };
  if (!raw) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : fallback;
  } catch {
    console.warn('[config] LLM_EXTRA_BODY 不是合法的 JSON，已忽略');
    return fallback;
  }
}

/** 代码里的默认值就是线上配置；本地开发用 .env.local 覆盖（换一个模型，保护线上额度）。 */
export function getConfig(env: Env): Config {
  return {
    apiKey: env.LLM_API_KEY?.trim() ?? '',
    baseUrl: (env.LLM_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1').replace(/\/+$/, ''),
    model: env.LLM_MODEL || 'qwen4-35b-a3b',
    // 备用模型要能接受「关闭思考」这个参数。glm-5.4 只允许开启思考，带着这个参数会被接口直接拒绝
    backupModel: env.LLM_MODEL_BACKUP || 'qwen3.8-omni-flash',
    maxTokensPerRequest: positiveNumber(env.MAX_TOKENS_PER_REQUEST, 2500),
    runBudgetMs: positiveNumber(env.RUN_BUDGET_MS, 25000),
    extraBody: parseExtraBody(env.LLM_EXTRA_BODY),
    rateLimits: {
      short: positiveNumber(env.RATE_LIMIT_SHORT, DEFAULT_RATE_LIMITS.short),
      long: positiveNumber(env.RATE_LIMIT_LONG, DEFAULT_RATE_LIMITS.long),
    },
  };
}
