/**
 * 真实模型冒烟测试：用线上的提示词和预算，把「从一句话到应用」的完整流程跑几遍，
 * 再用确定性的检查判断每次的产出合不合格。改完提示词、换了模型，跑一遍就知道效果。
 *
 *     npm run smoke -- --runs 1 --prompts 5
 *
 *   --env         读哪个配置文件（默认 .env.local；填 .env.mock 可以先用假模型试跑这个脚本）
 *   --model       这一轮换成别的模型，用来比较不同模型的效果
 *   --probe       不生成应用，只向主模型和备用模型各发一句很短的话，确认都调得通
 *   --runs        每个需求跑几遍（默认 1）
 *   --prompts     用前几个示例需求（默认 5）
 *   --max-tokens  这次测试最多花多少输出 token，到了就停（默认 150000）
 *   --target      单次生成的秒数上限，用来统计有没有超时（默认 90）
 *
 * 不需要开本地服务，直接调用 server 里的模型客户端和提示词。
 * 这里只做静态检查（语法、样式是否完整）；「把应用跑起来」的检查需要浏览器，由产品里的审查员做。
 * 每次的产出写到 .smoke/ 目录，方便逐个翻看。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ZodType } from 'zod';
import { getConfig, type Config } from '../server/config.ts';
import { LlmError, estimateTokens, streamChat, type StreamChatResult } from '../server/llm.ts';
import { buildMessages, tokenBudgetFor } from '../server/prompts.ts';
import { cleanModelOutput } from '../src/lib/runtime/assemble.ts';
import { parseJson } from '../src/lib/json.ts';
import { staticChecks } from '../src/lib/qa-static.ts';
import {
  FILE_NAMES,
  SMOKE_PROMPTS,
  designSchema,
  leadPlanSchema,
  prdSchema,
  type QaCheck,
  type RunRequest,
} from '../src/lib/protocol.ts';
import { loadEnv } from './dotenv.ts';

/** 和产品里保持一致：单个文件最多续写这么多次 */
const MAX_ROUNDS_PER_FILE = 8;
const OUT_DIR = '.smoke';

interface Attempt {
  prompt: string;
  ok: boolean;
  ms: number;
  outputTokens: number;
  inputTokens: number;
  requests: number;
  models: string[];
  lines: Record<string, number>;
  checks: QaCheck[];
  error?: string;
}

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}

const ENV_FILE = arg('env', '.env.local');
const RUNS = Number(arg('runs', '1'));
const PROMPT_COUNT = Number(arg('prompts', '5'));
const MAX_TOKENS = Number(arg('max-tokens', '150000'));
const TARGET_SECONDS = Number(arg('target', '90'));

async function createApp(prompt: string, config: Config, onStart: (label: string) => void): Promise<{ attempt: Attempt; artifacts: object }> {
  const started = performance.now();
  let requests = 0;
  let outputTokens = 0;
  let inputTokens = 0;
  const models = new Set<string>();
  const files: Record<string, string> = {};
  let artifacts: object = {};
  let failure: string | undefined;

  const chat = async (body: RunRequest): Promise<StreamChatResult> => {
    const messages = buildMessages(body);
    const budget = tokenBudgetFor(body.stage, config.maxTokensPerRequest);
    inputTokens += messages.reduce((sum, message) => sum + estimateTokens(message.content), 0);
    // 主模型额度用完或被限流，就换备用模型；换过之后这一次生成就一直用它
    const candidates = models.has(config.backupModel) ? [config.backupModel] : [config.model, config.backupModel];
    let lastError: unknown;
    for (const model of candidates) {
      requests += 1;
      try {
        const result = await streamChat(config, model, {
          messages,
          maxTokens: Math.round(budget * 1.5),
          stopWhen: (_text, tokens) => tokens >= budget || performance.now() - started > config.runBudgetMs * 0.6,
        });
        outputTokens += result.outputTokens;
        models.add(model);
        return result;
      } catch (err) {
        lastError = err;
        // 密钥不对、请求格式不对这类问题，换模型也没用
        if (!(err instanceof LlmError) || err.kind === 'auth' || err.kind === 'bad_request') break;
      }
    }
    throw lastError;
  };

  const json = async <T>(stage: 'lead' | 'pm' | 'design', schema: ZodType<T>, project: RunRequest['project'], note?: string): Promise<T> => {
    let issue: string | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await chat({ stage, request: prompt, project: { ...project, note: [note, issue].filter(Boolean).join('\n') } });
      if (result.finish !== 'stop') {
        issue = '上一次的输出不合格（输出太长，被截断了），请写得更精简，只输出一个 JSON 对象。';
        continue;
      }
      const parsed = parseJson(result.text);
      if (parsed.ok) {
        const checked = schema.safeParse(parsed.value);
        if (checked.success) return checked.data;
        issue = `上一次的输出不合格（${checked.error.issues
          .slice(0, 2)
          .map((item) => `${item.path.join('.') || '格式'}：${item.message}`)
          .join('；')}），请严格按约定的格式重新输出。`;
      } else {
        issue = `上一次的输出不合格（不是合法的 JSON：${parsed.error}），请严格按约定的格式重新输出。`;
      }
    }
    throw new Error(`${stage} 两次都没有给出合格的 JSON`);
  };

  try {
    onStart('领队读需求');
    const plan = await json('lead', leadPlanSchema, { title: '', files: {} });
    onStart('产品经理写需求卡');
    const prd = await json('pm', prdSchema, { files: {} }, plan.brief);
    onStart('设计师出设计板');
    const design = await json('design', designSchema, { prd, files: {} }, plan.brief);
    artifacts = { plan, prd, design };

    for (const target of FILE_NAMES) {
      onStart(`工程师写 ${target}`);
      let text = '';
      for (let round = 0; round < MAX_ROUNDS_PER_FILE; round += 1) {
        const result = await chat({
          stage: 'engineer',
          request: prompt,
          project: { title: plan.title, prd, design, files, target, prefix: text || undefined, note: plan.brief },
        });
        text += result.text;
        if (result.finish === 'stop') break;
      }
      files[target] = cleanModelOutput(text, target);
    }
  } catch (err) {
    failure = err instanceof LlmError ? `模型接口出错（${err.kind}）：${err.message}` : String((err as Error)?.message ?? err);
  }

  const checks = staticChecks(files);
  const attempt: Attempt = {
    prompt,
    ok: !failure && checks.every((check) => check.passed),
    ms: Math.round(performance.now() - started),
    outputTokens,
    inputTokens,
    requests,
    models: [...models],
    lines: Object.fromEntries(FILE_NAMES.map((name) => [name, (files[name] ?? '').split('\n').length])),
    checks,
    error: failure,
  };
  return { attempt, artifacts: { ...artifacts, files, checks } };
}

function describe(attempt: Attempt): string {
  const lines = [
    attempt.error
      ? `✗ ${attempt.error}`
      : `${attempt.ok ? '✓' : '✗'} ${(attempt.ms / 1000).toFixed(0)} 秒 · 输出 ${attempt.outputTokens} tokens · 输入约 ${attempt.inputTokens} · ${attempt.requests} 次请求`,
  ];
  if (attempt.requests > 0) {
    lines.push(`  行数：${FILE_NAMES.map((name) => `${name} ${attempt.lines[name] ?? 0}`).join(' / ')}${attempt.models.length > 1 ? ` · 中途换用了备用模型` : ''}`);
  }
  for (const check of attempt.checks.filter((item) => !item.passed)) {
    lines.push(`  没过：${check.label}——${check.detail}`);
  }
  return lines.join('\n');
}

const env = await loadEnv(ENV_FILE);
if (arg('model', '')) env.LLM_MODEL = arg('model', '');
const config = getConfig(env);
if (!config.apiKey) {
  console.error(`没有在 ${ENV_FILE} 里找到 LLM_API_KEY。把密钥填进去，或者用 --env 指定别的配置文件。`);
  process.exit(2);
}

// 备用模型平时用不上，要到主模型额度用完的那一刻才顶上去，所以上线前单独试一次
if (process.argv.includes('--probe')) {
  let failed = false;
  for (const model of [config.model, config.backupModel]) {
    try {
      const result = await streamChat(config, model, {
        messages: [{ role: 'user', content: '只回复两个字：你好' }],
        maxTokens: 200,
      });
      console.log(
        `${model}：可用 · ${(result.firstTokenMs / 1000).toFixed(1)} 秒开口 · 输出 ${result.outputTokens} tokens · 回答「${result.text.trim().slice(0, 30)}」`,
      );
    } catch (err) {
      console.log(`${model}：不可用 · ${err instanceof LlmError ? `${err.kind}：${err.message}` : String(err)}`);
      failed = true;
    }
  }
  process.exit(failed ? 1 : 0);
}

console.log(`模型 ${config.model}（备用 ${config.backupModel}）· 单次输出预算 ${config.maxTokensPerRequest} tokens · 配置来自 ${ENV_FILE}`);
console.log(`${RUNS} 遍 × 前 ${PROMPT_COUNT} 个需求 · 最多花 ${MAX_TOKENS} 个输出 token\n`);

await mkdir(OUT_DIR, { recursive: true });
const attempts: Attempt[] = [];
let spent = 0;

outer: for (let run = 1; run <= RUNS; run += 1) {
  for (const prompt of SMOKE_PROMPTS.slice(0, PROMPT_COUNT)) {
    if (spent >= MAX_TOKENS) {
      console.log(`已经花掉 ${spent} 个输出 token，到了上限，先停在这里。`);
      break outer;
    }
    console.log(`▶ 第 ${attempts.length + 1} 次：${prompt}`);
    const { attempt, artifacts } = await createApp(prompt, config, (label) => console.log(`  … ${label}`));
    spent += attempt.outputTokens;
    attempts.push(attempt);
    console.log(describe(attempt));

    const dir = join(OUT_DIR, `${String(attempts.length).padStart(2, '0')}-${attempt.ok ? 'ok' : 'fail'}`);
    await mkdir(dir, { recursive: true });
    for (const name of FILE_NAMES) await writeFile(join(dir, name), (artifacts as { files: Record<string, string> }).files[name] ?? '');
    await writeFile(join(dir, 'artifacts.json'), JSON.stringify({ ...artifacts, attempt }, null, 2));
  }
}

const passed = attempts.filter((attempt) => attempt.ok).length;
const average = (pick: (attempt: Attempt) => number) =>
  attempts.length ? Math.round(attempts.reduce((sum, attempt) => sum + pick(attempt), 0) / attempts.length) : 0;
const slow = attempts.filter((attempt) => attempt.ms > TARGET_SECONDS * 1000).length;
console.log('\n── 小结 ──');
console.log(
  `通过 ${passed} / ${attempts.length} · 平均 ${(average((attempt) => attempt.ms) / 1000).toFixed(0)} 秒（超过 ${TARGET_SECONDS} 秒的 ${slow} 次）`,
);
console.log(
  `平均每次：输出 ${average((attempt) => attempt.outputTokens)} tokens，输入约 ${average((attempt) => attempt.inputTokens)}，${average((attempt) => attempt.requests)} 次请求`,
);
console.log(`产出都写在 ${OUT_DIR}/ 目录里，可以逐个打开看。`);
process.exit(passed === attempts.length && attempts.length > 0 ? 0 : 1);
