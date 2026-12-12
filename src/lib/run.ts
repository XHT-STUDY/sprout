/**
 * 运行编排：一次运行是一串步骤。领队先听需求、决定让谁来做，
 * 之后每一步向 /api/run 发一次或几次小步请求，支持停止和续跑。
 * 这里只负责「怎么做」；「做哪些步骤」由领队的计划和审查结果决定。
 */
import type { ZodType } from 'zod';
import { RunApiError, streamRun, type RunResult } from './api.ts';
import { runQa } from './qa.ts';
import { cleanModelOutput, isComplete } from './runtime/assemble.ts';
import {
  FILE_NAMES,
  designSchema,
  leadPlanSchema,
  messageForError,
  prdSchema,
  type FileName,
  type LeadPlan,
  type Project,
  type QaReport,
  type RunRecord,
  type RunRequest,
  type StepState,
} from './protocol.ts';
import { useSprout } from './store/sprout.ts';

/** 单个文件最多续写这么多次，防止模型反复停在同一处 */
const MAX_ROUNDS_PER_FILE = 8;
/** 输出 JSON 的步骤最多要几次：第一次不合格就带着原因再要一次 */
const JSON_ATTEMPTS = 2;
/** 审查没通过时，最多让工程师修几轮 */
const MAX_REPAIRS = 2;
/** 流式输出时往界面刷新的间隔 */
const FLUSH_INTERVAL_MS = 50;

const aborts = new Map<string, AbortController>();

export function isRunning(projectId: string): boolean {
  return aborts.has(projectId);
}

export function stopRun(projectId: string): void {
  aborts.get(projectId)?.abort();
}

function currentProject(projectId: string): Project {
  return useSprout.getState().projects.find((item) => item.id === projectId) as Project;
}

export function titleFrom(message: string): string {
  const cleaned = message.replace(/[「」“”"'。．.!！?？:：]+/g, ' ').trim();
  return cleaned.length > 18 ? `${cleaned.slice(0, 18)}…` : cleaned || '新项目';
}

/** 用户发来一句话：新建项目（或沿用当前项目），启动一次运行。 */
export async function startRun(userMessage: string): Promise<void> {
  const store = useSprout.getState();
  let project = store.activeProject();
  if (project && isRunning(project.id)) return;
  if (!project) project = store.createProject(titleFrom(userMessage));

  const now = Date.now();
  const run: RunRecord = {
    id: crypto.randomUUID(),
    userMessage,
    status: 'running',
    // 先只放领队这一步，后面让谁来做，等领队听完需求再定
    steps: [{ stage: 'lead', label: '理解需求', status: 'running', startedAt: now }],
    startedAt: now,
    ranMs: 0,
    outputTokens: 0,
    baseFiles: Object.keys(project.files).length > 0 ? { ...project.files } : undefined,
  };
  store.appendRun(project.id, run);
  await executeRun(project.id, run.id);
}

/** 中途停下或出错之后，从没做完的那一步继续。 */
export async function resumeRun(projectId: string, runId: string): Promise<void> {
  const project = useSprout.getState().projects.find((item) => item.id === projectId);
  const run = project?.runs.find((item) => item.id === runId);
  if (!project || !run || isRunning(projectId)) return;
  if (run.status !== 'stopped' && run.status !== 'error') return;
  // 计时从这一刻重新开始；之前只累计真正在跑的那段时间，停着等待的不算
  useSprout.getState().patchRun(projectId, runId, {
    status: 'running',
    error: undefined,
    startedAt: Date.now(),
    endedAt: undefined,
    ranMs: run.ranMs + ((run.endedAt ?? Date.now()) - run.startedAt),
  });
  await executeRun(projectId, runId);
}

async function executeRun(projectId: string, runId: string): Promise<void> {
  const abort = new AbortController();
  aborts.set(projectId, abort);
  const { signal } = abort;

  try {
    for (;;) {
      const project = useSprout.getState().projects.find((item) => item.id === projectId);
      const run = project?.runs.find((item) => item.id === runId);
      if (!project || !run) return;

      const index = run.steps.findIndex((step) => step.status !== 'done' && step.status !== 'skipped');
      if (index === -1) {
        finishRun(projectId, run);
        return;
      }

      const step = run.steps[index];
      useSprout.getState().patchStep(projectId, runId, index, {
        status: 'running',
        startedAt: step.startedAt ?? Date.now(),
        error: undefined,
      });

      try {
        switch (step.stage) {
          case 'lead':
            await leadStep(projectId, run, index, step, signal);
            break;
          case 'pm':
            await artifactStep(projectId, run, index, step, signal, {
              key: 'prd',
              schema: prdSchema,
              project: () => ({ files: {} }),
              save: (prd, store) => store.setArtifacts(projectId, { prd }),
            });
            break;
          case 'design':
            await artifactStep(projectId, run, index, step, signal, {
              key: 'design',
              schema: designSchema,
              project: (current) => ({ prd: current.prd, files: {} }),
              save: (design, store) => store.setArtifacts(projectId, { design }),
            });
            break;
          case 'qa':
            await qaStep(projectId, run, index, signal);
            break;
          default:
            await writeStep(projectId, run, index, step, signal);
        }
      } catch (err) {
        if (signal.aborted) {
          // 停下时这一步回到「等待」状态，已经写出来的草稿留着，续跑时接着写
          useSprout.getState().patchStep(projectId, runId, index, { status: 'pending' });
          useSprout.getState().patchRun(projectId, runId, {
            status: 'stopped',
            endedAt: Date.now(),
            ranMs: run.ranMs + (Date.now() - run.startedAt),
          });
          return;
        }
        const failure = describeFailure(err);
        useSprout.getState().patchStep(projectId, runId, index, { status: 'error', error: failure.message });
        useSprout.getState().patchRun(projectId, runId, {
          status: 'error',
          error: failure,
          endedAt: Date.now(),
          ranMs: run.ranMs + (Date.now() - run.startedAt),
        });
        return;
      }
    }
  } finally {
    if (aborts.get(projectId) === abort) aborts.delete(projectId);
  }
}

/** 领队听完需求，写下简报，并定下后面让谁来做。 */
async function leadStep(
  projectId: string,
  run: RunRecord,
  index: number,
  step: StepState,
  signal: AbortSignal,
): Promise<void> {
  const plan = await requestJsonStep(projectId, run, index, step, signal, {
    schema: leadPlanSchema,
    project: (project) => ({ title: project.title, files: project.files }),
  });

  const store = useSprout.getState();
  store.patchStep(projectId, run.id, index, { artifact: { lead: plan } });
  const project = currentProject(projectId);
  const current = project.runs.find((item) => item.id === run.id) as RunRecord;
  store.setRunSteps(projectId, run.id, [...current.steps, ...planSteps(plan, project)]);

  // 第一版用领队起的名字，比从用户那句话里截出来的准
  const provisional = project.title === titleFrom(run.userMessage) || project.title === '新项目';
  if (project.versions.length === 0 && provisional && plan.title.trim()) {
    store.renameProject(projectId, plan.title.trim());
  }
}

/** 把领队的计划变成具体的步骤。 */
function planSteps(plan: LeadPlan, project: Project): StepState[] {
  const engineer = (targets: FileName[]): StepState[] =>
    targets.map((target) => ({
      stage: 'engineer',
      label: `编写 ${target}`,
      target,
      status: 'pending',
      note: plan.brief,
    }));
  const qa: StepState = { stage: 'qa', label: '运行应用，逐项检查', status: 'pending' };

  // 还没有完整的应用：不管领队怎么判断，都从头做一遍
  if (!isComplete(project.files)) {
    return [
      { stage: 'pm', label: '写需求卡', status: 'pending', note: plan.brief },
      { stage: 'design', label: '出设计板', status: 'pending', note: plan.brief },
      ...engineer([...FILE_NAMES]),
      qa,
    ];
  }
  if (plan.intent === 'answer') return [];

  const targets = FILE_NAMES.filter((name) => plan.files?.includes(name));
  return [...engineer(targets.length > 0 ? targets : [...FILE_NAMES]), qa];
}

/** 产品经理、设计师这类「输出一个 JSON」的步骤。 */
async function artifactStep<T>(
  projectId: string,
  run: RunRecord,
  index: number,
  step: StepState,
  signal: AbortSignal,
  options: {
    key: 'prd' | 'design';
    schema: ZodType<T>;
    project: (project: Project) => RunRequest['project'];
    save: (value: T, store: ReturnType<typeof useSprout.getState>) => void;
  },
): Promise<void> {
  const value = await requestJsonStep(projectId, run, index, step, signal, options);
  useSprout.getState().patchStep(projectId, run.id, index, { artifact: { [options.key]: value } });
  options.save(value, useSprout.getState());
}

/**
 * 向模型要一个符合 schema 的 JSON。不合格（被截断、不是 JSON、缺字段）
 * 就带着原因再要一次，还不行就报错，由用户决定是否重试。
 */
async function requestJsonStep<T>(
  projectId: string,
  run: RunRecord,
  index: number,
  step: StepState,
  signal: AbortSignal,
  options: { schema: ZodType<T>; project: (project: Project) => RunRequest['project'] },
): Promise<T> {
  const patchStep = (patch: Partial<StepState>) => useSprout.getState().patchStep(projectId, run.id, index, patch);
  let tokens = 0;
  let issue: string | undefined;

  for (let attempt = 1; attempt <= JSON_ATTEMPTS; attempt += 1) {
    let text = '';
    let lastFlush = 0;
    const project = currentProject(projectId);
    const result = await streamRun(
      {
        stage: step.stage as 'lead' | 'pm' | 'design',
        request: run.userMessage,
        project: {
          ...options.project(project),
          note: [
            step.note,
            issue ? `上一次的输出不合格（${issue}），请严格按约定的格式重新输出。` : undefined,
          ]
            .filter(Boolean)
            .join('\n'),
        },
      },
      {
        onDelta: (delta) => {
          text += delta;
          const now = performance.now();
          if (now - lastFlush > FLUSH_INTERVAL_MS) {
            lastFlush = now;
            patchStep({ draft: text });
          }
        },
      },
      signal,
    );

    tokens += result.outputTokens;
    patchStep({ draft: text });
    useSprout.getState().patchRun(projectId, run.id, { outputTokens: run.outputTokens + tokens });

    if (result.finish !== 'stop') {
      issue = '输出太长，被截断了，请写得更精简';
      continue;
    }
    const parsed = parseJson(text);
    if (!parsed.ok) {
      issue = `不是合法的 JSON（${parsed.error}）`;
      continue;
    }
    const checked = options.schema.safeParse(parsed.value);
    if (!checked.success) {
      issue = checked.error.issues
        .slice(0, 2)
        .map((item) => `${item.path.join('.') || '格式'}：${item.message}`)
        .join('；');
      continue;
    }

    patchStep({ status: 'done', draft: undefined, endedAt: Date.now() });
    return checked.data;
  }

  throw new RunApiError('bad_output', messageForError('bad_output'), 200);
}

/** 模型偶尔会在 JSON 外面带点别的东西：取出最外层的对象再解析。 */
function parseJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  let body = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/.exec(body);
  if (fenced) body = fenced[1].trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end <= start) return { ok: false, error: '没有找到 JSON 对象' };
  try {
    return { ok: true, value: JSON.parse(body.slice(start, end + 1)) };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** 审查员：不调模型，把应用真实跑一遍。 */
async function qaStep(projectId: string, run: RunRecord, index: number, signal: AbortSignal): Promise<void> {
  const report = await runQa(currentProject(projectId).files, { signal });
  if (signal.aborted) throw new DOMException('已停止', 'AbortError');

  useSprout.getState().patchStep(projectId, run.id, index, {
    status: 'done',
    artifact: { qa: report },
    endedAt: Date.now(),
  });
  if (!report.passed) scheduleRepair(projectId, run, report);
}

/** 审查没过：把发现的问题交给工程师修，修完再查一遍。 */
function scheduleRepair(projectId: string, run: RunRecord, report: QaReport): void {
  const store = useSprout.getState();
  const project = store.projects.find((item) => item.id === projectId);
  const current = project?.runs.find((item) => item.id === run.id);
  if (!project || !current) return;

  // 算上这一次，已经几次没通过
  const failedRounds = current.steps.filter((step) => step.artifact?.qa && !step.artifact.qa.passed).length;
  if (failedRounds > MAX_REPAIRS) return;

  const failed = report.checks.filter((check) => !check.passed);
  // 每一项没过的检查都指出了问题多半在哪个文件，只让工程师改那几个；第二轮还没好就三个文件一起改
  const suspects = new Set(failed.flatMap((check) => [...(check.files ?? []), ...(check.file ? [check.file] : [])]));
  const named = FILE_NAMES.filter((name) => suspects.has(name));
  const targets: FileName[] =
    failedRounds >= MAX_REPAIRS ? [...FILE_NAMES] : named.length > 0 ? named : ['main.js'];
  const note = [
    `审查员把应用实际跑了一遍，发现 ${failed.length} 个问题：`,
    ...failed.map((check) => `- ${check.label}：${check.detail}`),
    failedRounds > 1 ? '上一轮修复后问题还在，请更彻底地排查，尤其是页面结构和脚本有没有对不上。' : '',
    '请修复这些问题，只改动需要改的地方，其它部分保持原样。',
  ]
    .filter(Boolean)
    .join('\n');

  const repairs: StepState[] = targets.map((target) => ({
    stage: 'engineer',
    label: `修复 ${target}`,
    target,
    status: 'pending',
    note,
    repair: true,
  }));
  store.setRunSteps(projectId, run.id, [
    ...current.steps,
    ...repairs,
    { stage: 'qa', label: '修复后再查一遍', status: 'pending' },
  ]);
}

/** 工程师写一个文件：一次或多次小步请求，直到模型写完。 */
async function writeStep(
  projectId: string,
  run: RunRecord,
  index: number,
  step: StepState,
  signal: AbortSignal,
): Promise<void> {
  const target = step.target as FileName;
  let text = step.draft ?? '';
  let tokens = 0;
  let rounds = 0;

  for (;;) {
    const project = currentProject(projectId);
    // 修复时现有代码就是刚刚跑过的那一版；其它时候以这次运行开始前的版本为准
    const previous = step.repair ? { ...project.files } : run.baseFiles;
    // 本次运行里已经写好的文件，后面的文件要和它们对得上
    const files: Record<string, string> = {};
    if (!step.repair) {
      for (let i = 0; i < index; i += 1) {
        const name = run.steps[i].target;
        if (name && project.files[name]) files[name] = project.files[name];
      }
    }

    let lastFlush = 0;
    let result: RunResult;
    try {
      result = await streamRun(
        {
          stage: 'engineer',
          request: run.userMessage,
          project: {
            title: project.title,
            prd: project.prd,
            design: project.design,
            files,
            previous,
            target,
            prefix: text.length > 0 ? text : undefined,
            note: step.note,
          },
        },
        {
          onDelta: (delta) => {
            text += delta;
            const now = performance.now();
            if (now - lastFlush > FLUSH_INTERVAL_MS) {
              lastFlush = now;
              useSprout.getState().patchStep(projectId, run.id, index, { draft: text });
            }
          },
        },
        signal,
      );
    } catch (err) {
      // 停止或出错：把已经收到的内容全部留进草稿，续跑时才能从真正停下的地方接着写
      useSprout.getState().patchStep(projectId, run.id, index, { draft: text });
      throw err;
    }

    tokens += result.outputTokens;
    rounds += 1;
    useSprout.getState().patchStep(projectId, run.id, index, { draft: text });
    // budget：到了预算在行边界停下，带着已有内容续写
    if (result.finish === 'stop' || rounds >= MAX_ROUNDS_PER_FILE) break;
  }

  const cleaned = cleanModelOutput(text, target);
  if (!cleaned) {
    throw new RunApiError('empty_output', messageForError('empty_output'), 200);
  }
  useSprout.getState().setFile(projectId, target, cleaned);
  useSprout.getState().patchRun(projectId, run.id, { outputTokens: run.outputTokens + tokens });
  useSprout.getState().patchStep(projectId, run.id, index, { status: 'done', draft: undefined, endedAt: Date.now() });
}

function finishRun(projectId: string, run: RunRecord): void {
  const project = useSprout.getState().projects.find((item) => item.id === projectId);
  if (!project) return;
  const store = useSprout.getState();
  store.patchRun(projectId, run.id, { status: 'done', endedAt: Date.now() });

  // 只是回答问题的运行没有改代码，不用存版本
  const changed = run.steps.some((step) => step.stage === 'engineer' && step.status === 'done');
  if (!changed) return;
  const versionId = crypto.randomUUID();
  store.commitVersion(projectId, {
    id: versionId,
    n: project.versions.length + 1,
    label: run.userMessage.replace(/\s+/g, ' ').slice(0, 40),
    files: { ...project.files },
    createdAt: Date.now(),
  });
  store.patchRun(projectId, run.id, { versionId });
  store.remount();
}

function describeFailure(err: unknown): { code: string; message: string } {
  if (err instanceof RunApiError) return { code: err.code, message: err.message };
  return { code: 'unknown', message: '出了点意外，请重试' };
}
