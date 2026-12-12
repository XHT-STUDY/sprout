/**
 * 运行编排：决定一次运行有哪些步骤，逐步向 /api/run 发请求，支持停止和续跑。
 * 这里只负责「怎么做」；「做哪些步骤」由 steps 决定。
 */
import { RunApiError, streamRun } from './api.ts';
import { cleanModelOutput } from './runtime/assemble.ts';
import { FILE_NAMES, type FileName, type Project, type RunRecord, type StepState } from './protocol.ts';
import { useSprout } from './store/sprout.ts';

/** 单个文件最多续写这么多次，防止模型反复停在同一处 */
const MAX_ROUNDS_PER_FILE = 8;
/** 流式输出时往界面刷新的间隔 */
const FLUSH_INTERVAL_MS = 50;

const aborts = new Map<string, AbortController>();

export function isRunning(projectId: string): boolean {
  return aborts.has(projectId);
}

export function stopRun(projectId: string): void {
  aborts.get(projectId)?.abort();
}

function engineerSteps(): StepState[] {
  return FILE_NAMES.map((target, index) => ({
    stage: 'engineer',
    label: `编写 ${target}`,
    target,
    status: index === 0 ? 'running' : 'pending',
  }));
}

export function titleFrom(message: string): string {
  const cleaned = message.replace(/[「」“”"'。．.!！?？:：]+/g, ' ').trim();
  return cleaned.length > 18 ? `${cleaned.slice(0, 18)}…` : cleaned || '新项目';
}

/** 用户发来一句话：新建项目（或沿用当前项目），启动一次运行。 */
export async function startRun(userMessage: string): Promise<void> {
  const store = useSprout.getState();
  let project = store.activeProject();
  if (!project) project = store.createProject(titleFrom(userMessage));

  const now = Date.now();
  const run: RunRecord = {
    id: crypto.randomUUID(),
    userMessage,
    status: 'running',
    steps: engineerSteps(),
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
  // 计时从这一刻重新开始，之前花掉的时间单独累加，不算上中间等待的部分
  useSprout.getState().patchRun(projectId, runId, {
    status: 'running',
    error: undefined,
    startedAt: Date.now(),
    ranMs: run.ranMs + (Date.now() - run.startedAt),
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
        await writeStep(projectId, run, index, step, signal);
      } catch (err) {
        if (signal.aborted) {
          // 停下时这一步回到「等待」状态，已经写出来的草稿留着，续跑时接着写
          useSprout.getState().patchStep(projectId, runId, index, { status: 'pending' });
          useSprout.getState().patchRun(projectId, runId, {
            status: 'stopped',
            ranMs: run.ranMs + (Date.now() - run.startedAt),
          });
          return;
        }
        const failure = describeFailure(err);
        useSprout.getState().patchStep(projectId, runId, index, { status: 'error', error: failure.message });
        useSprout.getState().patchRun(projectId, runId, {
          status: 'error',
          error: failure,
          ranMs: run.ranMs + (Date.now() - run.startedAt),
        });
        return;
      }
    }
  } finally {
    if (aborts.get(projectId) === abort) aborts.delete(projectId);
  }
}

/** 写一个文件：一次或多次小步请求，直到模型写完。 */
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
    const project = useSprout.getState().projects.find((item) => item.id === projectId) as Project;
    // 本次运行里已经写好的文件，后面的文件要和它们对得上
    const files: Record<string, string> = {};
    for (let i = 0; i < index; i += 1) {
      const name = run.steps[i].target;
      if (name && project.files[name]) files[name] = project.files[name];
    }

    let lastFlush = 0;
    const result = await streamRun(
      {
        stage: 'engineer',
        request: run.userMessage,
        project: {
          title: project.title,
          files,
          previous: run.baseFiles,
          target,
          prefix: text.length > 0 ? text : undefined,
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

    tokens += result.outputTokens;
    rounds += 1;
    useSprout.getState().patchStep(projectId, run.id, index, { draft: text });
    // budget：到了预算在行边界停下，带着已有内容续写
    if (result.finish !== 'budget' || rounds >= MAX_ROUNDS_PER_FILE) break;
  }

  const cleaned = cleanModelOutput(text, target);
  if (!cleaned) {
    throw new RunApiError('empty_output', '模型没有返回内容，请重试', 200);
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
  store.commitVersion(projectId, {
    id: crypto.randomUUID(),
    n: project.versions.length + 1,
    label: run.userMessage.replace(/\s+/g, ' ').slice(0, 40),
    files: { ...project.files },
    createdAt: Date.now(),
  });
  store.remount();
}

function describeFailure(err: unknown): { code: string; message: string } {
  if (err instanceof RunApiError) return { code: err.code, message: err.message };
  return { code: 'unknown', message: '出了点意外，请重试' };
}
