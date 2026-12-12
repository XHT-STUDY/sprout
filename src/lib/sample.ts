import sample from './sample.json';
import type { Design, FileName, Project, Prd, RunRecord, StepArtifacts, StepState } from './protocol.ts';

/**
 * 内置示例：一次真实运行留下的全部产物——简报、需求卡、设计板、三个文件、
 * 每一步的用时和审查清单。第一次打开、还没有任何项目时放进项目列表，
 * 让人不花额度就能看到完整的一轮是什么样的。
 *
 * 数据在 sample.json，由 scripts/make-sample.ts 从一次真实运行里整理出来。
 */
export const SAMPLE_ID = 'sprout-sample';
const VERSION_ID = `${SAMPLE_ID}-v1`;
/** 用户删过示例就记住，下次不再自动放回来 */
const DISMISSED_KEY = 'sprout:sample-dismissed';

interface SampleStep {
  stage: StepState['stage'];
  label: string;
  target: string | null;
  /** 相对这一次运行开始的毫秒数 */
  start: number;
  end: number;
  artifact: StepArtifacts | null;
}

const data = sample as unknown as {
  prompt: string;
  title: string;
  outputTokens: number;
  createdBeforeMs: number;
  lastEndMs: number;
  versionAfterMs: number;
  steps: SampleStep[];
  files: Record<string, string>;
};

export function buildSampleProject(now = Date.now()): Project {
  const startedAt = now - 15 * 60 * 1000;
  const steps: StepState[] = data.steps.map((step) => ({
    stage: step.stage,
    label: step.label,
    status: 'done',
    ...(step.target ? { target: step.target as FileName } : {}),
    ...(step.artifact ? { artifact: step.artifact } : {}),
    startedAt: startedAt + step.start,
    endedAt: startedAt + step.end,
  }));
  const artifacts = steps.flatMap((step) => (step.artifact ? [step.artifact] : []));
  const prd: Prd | undefined = artifacts.map((item) => item.prd).find(Boolean);
  const design: Design | undefined = artifacts.map((item) => item.design).find(Boolean);

  const run: RunRecord = {
    id: `${SAMPLE_ID}-run`,
    userMessage: data.prompt,
    status: 'done',
    steps,
    startedAt,
    endedAt: startedAt + data.lastEndMs,
    ranMs: 0,
    outputTokens: data.outputTokens,
    versionId: VERSION_ID,
  };

  return {
    id: SAMPLE_ID,
    title: data.title,
    createdAt: startedAt - data.createdBeforeMs,
    updatedAt: startedAt + data.versionAfterMs,
    prd,
    design,
    files: { ...data.files },
    versions: [{ id: VERSION_ID, n: 1, label: data.prompt, files: { ...data.files }, createdAt: startedAt + data.versionAfterMs }],
    runs: [run],
    schemaVersion: 1,
  };
}

interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 浏览器的本地存储；脚本在 Node 里跑到这段代码时没有它，就当作不存在 */
function localStore(): KeyValueStorage | null {
  return (globalThis as { localStorage?: KeyValueStorage }).localStorage ?? null;
}

export function isSampleDismissed(): boolean {
  try {
    return localStore()?.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissSample(): void {
  try {
    localStore()?.setItem(DISMISSED_KEY, '1');
  } catch {
    // 浏览器不让写本地存储：那就下次打开时再放一次示例
  }
}
