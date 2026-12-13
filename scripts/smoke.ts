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
 *   --only        只跑第几个示例需求（从 1 数），盯着一个失败的场景反复试时省额度
 *   --max-tokens  这次测试最多花多少输出 token，到了就停（默认 150000）
 *   --target      单次生成的秒数上限，用来统计有没有超时（默认 90）
 *
 * 不需要开本地服务，直接调用 server 里的模型客户端和提示词。
 * 查产出用的是产品里审查员的那套代码（src/lib/qa.ts）：静态检查之外，还在无头浏览器的沙箱里把应用真实跑一遍；
 * 没通过就像产品里那样让工程师修，最多两轮。所以这里的「通过」就是用户最后拿到的结果。
 * 只查语法不够：脚本开头剩一行文件名，语法上没错，一运行就是 main is not defined。
 * 浏览器没装也不拦着，退回只做静态检查，并在小结里说明。
 * 每次的产出写到 .smoke/ 目录，可以逐个翻看；artifacts.json 里还留着模型每一段的原始输出。
 */
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ZodType } from 'zod';
import { getConfig, type Config } from '../server/config.ts';
import { LlmError, estimateTokens, streamChat, type StreamChatResult } from '../server/llm.ts';
import { buildMessages, tokenBudgetFor } from '../server/prompts.ts';
import { appendSegment, cleanModelOutput } from '../src/lib/runtime/assemble.ts';
import { describeIssues, parseJson } from '../src/lib/json.ts';
import { staticChecks } from '../src/lib/qa-static.ts';
import { planRepair } from '../src/lib/repair.ts';
import {
  FILE_NAMES,
  SMOKE_PROMPTS,
  designSchema,
  leadPlanSchema,
  prdSchema,
  type FileName,
  type QaCheck,
  type QaReport,
  type RunRequest,
} from '../src/lib/protocol.ts';
import { loadEnv } from './dotenv.ts';

/** 和产品里保持一致：单个文件最多续写这么多次 */
const MAX_ROUNDS_PER_FILE = 8;
const OUT_DIR = '.smoke';

type Review = (files: Record<string, string>) => Promise<QaCheck[]>;

/** 把产品里的审查员放进无头浏览器：先在 Node 里打一份浏览器能用的包，再注入一个空白页面。 */
async function openReviewer(): Promise<{ checks: Review; close: () => Promise<void> } | undefined> {
  try {
    const bundle = await build({
      stdin: {
        contents: "import { runQa } from './src/lib/qa.ts'; globalThis.__sproutQa = runQa;",
        resolveDir: process.cwd(),
        loader: 'ts',
      },
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      logLevel: 'silent',
    });
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    return {
      checks: async (files) => {
        // 这个函数会被送到浏览器里执行，那里的 globalThis 才是注入过审查员的页面
        const report = await page.evaluate(async (files) => {
          const run = (globalThis as unknown as { __sproutQa: (files: Record<string, string>) => Promise<QaReport> }).__sproutQa;
          return run(files);
        }, files);
        return report.checks;
      },
      close: () => browser.close(),
    };
  } catch {
    return undefined;
  }
}

interface RequestLogItem {
  stage: string;
  target: string;
  model: string;
  ms: number;
  finish: string;
  /** 模型自己说「说完了」（带 finish_reason）；连接中途断开的没有 */
  modelFinished: boolean;
  chars: number;
  outputTokens: number;
}

interface Attempt {
  prompt: string;
  ok: boolean;
  /** 三个文件刚写完、还没修复时就通过了审查 */
  firstPass: boolean;
  /** 审查没过之后让工程师修了几轮 */
  repairs: number;
  ms: number;
  outputTokens: number;
  inputTokens: number;
  requests: number;
  /** 每次请求的来龙去脉 */
  requestLog: RequestLogItem[];
  models: string[];
  lines: Record<string, number>;
  /** 每个文件分了几段写（1 段就是没有续写） */
  rounds: Record<string, number>;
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
/** 只跑第几个示例需求（从 1 数）：盯着一个失败的场景反复试的时候省额度 */
const ONLY = Number(arg('only', '0'));
const MAX_TOKENS = Number(arg('max-tokens', '150000'));
const TARGET_SECONDS = Number(arg('target', '90'));
const prompts = ONLY > 0 ? [SMOKE_PROMPTS[ONLY - 1]] : SMOKE_PROMPTS.slice(0, PROMPT_COUNT);

async function createApp(
  prompt: string,
  config: Config,
  review: Review,
  onStart: (label: string) => void,
): Promise<{ attempt: Attempt; artifacts: object }> {
  const started = performance.now();
  let requests = 0;
  let outputTokens = 0;
  let inputTokens = 0;
  const models = new Set<string>();
  const files: Record<string, string> = {};
  const rounds: Record<string, number> = {};
  /** 模型每一段的原始输出，排查清理规则够不够时用 */
  const raw: Record<string, string[]> = {};
  const requestLog: RequestLogItem[] = [];
  /** 领队起的名字、需求卡、设计板：工程师每次写文件都要带着 */
  const context: RunRequest['project'] = { files: {} };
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
      // 时间预算按单次请求算，和接口里的做法一致
      const started = performance.now();
      try {
        const result = await streamChat(config, model, {
          messages,
          maxTokens: Math.round(budget * 1.5),
          stopWhen: (_text, tokens) => tokens >= budget || performance.now() - started > config.runBudgetMs * 0.6,
        });
        outputTokens += result.outputTokens;
        models.add(model);
        // 每次请求的来龙去脉：排查「只回了半截」这类问题时要看
        requestLog.push({
          stage: body.stage,
          target: body.project.target ?? '',
          model,
          ms: Math.round(performance.now() - started),
          finish: result.finish,
          modelFinished: result.modelFinished,
          chars: result.text.length,
          outputTokens: result.outputTokens,
        });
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
        issue = `上一次的输出不合格（${describeIssues(checked.error)}），请严格按约定的格式重新输出。`;
      } else {
        issue = `上一次的输出不合格（不是合法的 JSON：${parsed.error}），请严格按约定的格式重新输出。`;
      }
    }
    throw new Error(`${stage} 两次都没有给出合格的 JSON`);
  };

  /**
   * 和产品里的工程师一样：一个文件一次或几段写完，每写完一段就清掉围栏和粘在开头的文件名。
   * key 用文件名，或者「修复 main.js」：记录段数和原始输出时区分开。
   */
  const write = async (key: string, project: RunRequest['project']): Promise<string> => {
    const target = project.target as FileName;
    const { note, ...rest } = project;
    let text = '';
    let restarted = false;
    rounds[key] = 0;
    raw[key] = [];
    for (let round = 0; round < MAX_ROUNDS_PER_FILE; round += 1) {
      rounds[key] += 1;
      const result = await chat({
        stage: 'engineer',
        request: prompt,
        project: { ...context, ...rest, prefix: text || undefined, note },
      });
      raw[key].push(result.text);
      text = appendSegment(text, result.text);
      const last = round === MAX_ROUNDS_PER_FILE - 1;
      if (result.finish === 'stop' || last) {
        // 模型偶尔只回一个文件名、别的什么都没写：这一轮不作数，从头再要一次（只重试一回）
        if (restarted || last || cleanModelOutput(text, target)) break;
        restarted = true;
        text = '';
      }
    }
    const cleaned = cleanModelOutput(text, target);
    if (!cleaned) throw new Error(`${key} 写出来是空的`);
    return cleaned;
  };

  let checks: QaCheck[] = [];
  let repairs = 0;
  let firstPass = false;

  try {
    onStart('领队读需求');
    const plan = await json('lead', leadPlanSchema, { title: '', files: {} });
    onStart('产品经理写需求卡');
    const prd = await json('pm', prdSchema, { files: {} }, plan.brief);
    onStart('设计师出设计板');
    const design = await json('design', designSchema, { prd, files: {} }, plan.brief);
    artifacts = { plan, prd, design };
    Object.assign(context, { title: plan.title, prd, design });

    for (const target of FILE_NAMES) {
      onStart(`工程师写 ${target}`);
      files[target] = await write(target, { files, target, note: plan.brief });
    }

    checks = await review(files);
    firstPass = checks.every((check) => check.passed);
    // 审查没过就交给工程师修，修完再查：和产品里一样最多两轮
    while (!checks.every((check) => check.passed)) {
      const repair = planRepair({ passed: false, checks, interactive: 0 }, repairs + 1);
      if (!repair) break;
      repairs += 1;
      for (const target of repair.targets) {
        onStart(`修复 ${target}（第 ${repairs} 轮）`);
        // 修复时现有代码就是刚刚跑过的那一版
        files[target] = await write(`修复 ${target}`, { files: {}, previous: { ...files }, target, note: repair.note });
      }
      checks = await review(files);
    }
  } catch (err) {
    failure = err instanceof LlmError ? `模型接口出错（${err.kind}）：${err.message}` : String((err as Error)?.message ?? err);
  }

  const attempt: Attempt = {
    prompt,
    ok: !failure && checks.every((check) => check.passed),
    firstPass,
    repairs,
    ms: Math.round(performance.now() - started),
    outputTokens,
    inputTokens,
    requests,
    requestLog,
    models: [...models],
    lines: Object.fromEntries(FILE_NAMES.map((name) => [name, (files[name] ?? '').split('\n').length])),
    rounds,
    checks,
    error: failure,
  };
  return { attempt, artifacts: { ...artifacts, files, raw, requestLog, checks } };
}

/** 没通过的那一次，把每次请求的来龙去脉也打出来：停在哪一步、模型是不是真的说完了 */
function describeRequests(log: Attempt['requestLog']): string {
  return log
    .map((item) => `  ${item.stage}${item.target ? ` ${item.target}` : ''} · ${item.model} · ${(item.ms / 1000).toFixed(1)} 秒 · ${item.finish}${item.modelFinished ? '' : '（没有 finish_reason）'} · ${item.chars} 个字符`)
    .join('\n');
}

function describe(attempt: Attempt): string {
  const lines = [
    attempt.error
      ? `✗ ${attempt.error}`
      : `${attempt.ok ? '✓' : '✗'} ${(attempt.ms / 1000).toFixed(0)} 秒 · 输出 ${attempt.outputTokens} tokens · 输入约 ${attempt.inputTokens} · ${attempt.requests} 次请求`,
  ];
  if (attempt.requests > 0) {
    const files = FILE_NAMES.map((name) => {
      const rounds = attempt.rounds[name] ?? 0;
      return `${name} ${attempt.lines[name] ?? 0} 行${rounds > 1 ? `（${rounds} 段）` : ''}`;
    });
    lines.push(`  文件：${files.join(' / ')}${attempt.models.length > 1 ? ` · 中途换用了备用模型` : ''}`);
    if (attempt.repairs > 0) {
      const fixed = Object.keys(attempt.rounds).filter((key) => key.startsWith('修复'));
      lines.push(`  审查没过，让工程师修了 ${attempt.repairs} 轮（${fixed.join('、')}）${attempt.ok ? '，修好了' : '，还是没过'}`);
    }
  }
  for (const check of attempt.checks.filter((item) => !item.passed)) {
    lines.push(`  没过：${check.label}——${check.detail}`);
  }
  if (!attempt.ok && attempt.requestLog.length > 0) lines.push(describeRequests(attempt.requestLog));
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
console.log(`${RUNS} 遍 × ${ONLY > 0 ? `第 ${ONLY} 个需求` : `前 ${PROMPT_COUNT} 个需求`} · 最多花 ${MAX_TOKENS} 个输出 token\n`);

await mkdir(OUT_DIR, { recursive: true });
const reviewer = await openReviewer();
if (!reviewer) console.log('没能在无头浏览器里打开审查员（可以试试 npx playwright install chromium），这次只做静态检查。\n');
const review: Review = reviewer ? reviewer.checks : async (files) => staticChecks(files);
const attempts: Attempt[] = [];
let spent = 0;

try {
  outer: for (let run = 1; run <= RUNS; run += 1) {
    for (const prompt of prompts) {
      if (spent >= MAX_TOKENS) {
        console.log(`已经花掉 ${spent} 个输出 token，到了上限，先停在这里。`);
        break outer;
      }
      console.log(`▶ 第 ${attempts.length + 1} 次：${prompt}`);
      const { attempt, artifacts } = await createApp(prompt, config, review, (label) => console.log(`  … ${label}`));
      spent += attempt.outputTokens;
      attempts.push(attempt);
      console.log(describe(attempt));

      const dir = join(OUT_DIR, `${String(attempts.length).padStart(2, '0')}-${attempt.ok ? 'ok' : 'fail'}`);
      await mkdir(dir, { recursive: true });
      for (const name of FILE_NAMES) await writeFile(join(dir, name), (artifacts as { files: Record<string, string> }).files[name] ?? '');
      await writeFile(join(dir, 'artifacts.json'), JSON.stringify({ ...artifacts, attempt }, null, 2));
    }
  }
} finally {
  await reviewer?.close();
}

const passed = attempts.filter((attempt) => attempt.ok).length;
const firstTried = attempts.filter((attempt) => attempt.firstPass).length;
const repaired = attempts.filter((attempt) => attempt.ok && attempt.repairs > 0).length;
const average = (pick: (attempt: Attempt) => number) =>
  attempts.length ? Math.round(attempts.reduce((sum, attempt) => sum + pick(attempt), 0) / attempts.length) : 0;
const slow = attempts.filter((attempt) => attempt.ms > TARGET_SECONDS * 1000).length;
console.log('\n── 小结 ──');
console.log(
  `通过 ${passed} / ${attempts.length}（一次就过 ${firstTried} 次，修复后通过 ${repaired} 次）· 平均 ${(average((attempt) => attempt.ms) / 1000).toFixed(0)} 秒（超过 ${TARGET_SECONDS} 秒的 ${slow} 次）`,
);
console.log(
  `平均每次：输出 ${average((attempt) => attempt.outputTokens)} tokens，输入约 ${average((attempt) => attempt.inputTokens)}，${average((attempt) => attempt.requests)} 次请求`,
);
console.log(reviewer ? '每次的产出都在无头浏览器里真实跑过。' : '注意：这次只做了静态检查，没有在浏览器里真实运行。');
console.log(`产出都写在 ${OUT_DIR}/ 目录里，可以逐个打开看。`);
process.exit(passed === attempts.length && attempts.length > 0 ? 0 : 1);
