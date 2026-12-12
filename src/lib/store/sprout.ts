import { create } from 'zustand';
import type { FileName, Project, RunRecord, StepState, Version } from '../protocol.ts';
import { SAMPLE_ID, buildSampleProject, dismissSample, isSampleDismissed } from '../sample.ts';
import * as db from './db.ts';

export interface RuntimeLog {
  errors: { message: string; at: number }[];
  logs: { level: string; args: string[]; at: number }[];
  readyAt: number | null;
  interactive: number | null;
}

export type HealthInfo = { model: string; backupModel: string; configured: boolean };

export interface SproutState {
  loaded: boolean;
  loadError: string | null;
  projects: Project[];
  activeId: string | null;
  health: HealthInfo | null;
  /** 当前预览的运行日志，每次重新挂载预览时清空 */
  runtime: RuntimeLog;
  /** 改变它会强制预览重新挂载 */
  mountKey: number;
  /** 输入框里的草稿。放在这里，是为了让「点选元素」这类功能也能往输入框里填话 */
  composerDraft: string;

  activeProject: () => Project | undefined;
  hydrate: () => Promise<void>;
  setHealth: (health: HealthInfo | null) => void;
  createProject: (title: string) => Project;
  deleteProject: (id: string) => void;
  selectProject: (id: string | null) => void;
  renameProject: (id: string, title: string) => void;
  appendRun: (projectId: string, run: RunRecord) => void;
  patchRun: (projectId: string, runId: string, patch: Partial<RunRecord>) => void;
  patchStep: (projectId: string, runId: string, index: number, patch: Partial<StepState>) => void;
  /** 领队定好计划、审查追加修复时，整体替换这次运行的步骤 */
  setRunSteps: (projectId: string, runId: string, steps: StepState[]) => void;
  setArtifacts: (projectId: string, artifacts: Partial<Pick<Project, 'prd' | 'design'>>) => void;
  setFile: (projectId: string, name: FileName, content: string) => void;
  commitVersion: (projectId: string, version: Version) => void;
  restoreVersion: (projectId: string, versionId: string) => void;
  patchRuntime: (patch: Partial<RuntimeLog>) => void;
  pushRuntimeError: (message: string) => void;
  pushRuntimeLog: (level: string, args: string[]) => void;
  remount: () => void;
  setComposerDraft: (text: string) => void;
}

const MAX_LOGS = 200;
/** 流式输出的草稿每几十毫秒就变一次：攒这么久再写，免得每个增量都写一遍 */
const SAVE_DELAY_MS = 300;
/** 但不能一直攒着，页面说关就关：最多攒这么久一定写一次 */
const SAVE_MAX_WAIT_MS = 1500;

interface PendingSave {
  project: Project;
  timer: number;
  /** 从什么时候开始攒的 */
  since: number;
}
const pendingSaves = new Map<string, PendingSave>();

function write(project: Project): void {
  void db.saveProject(project).catch((err) => console.error('[store] 保存失败', err));
}

/**
 * 把项目的最新状态写进 IndexedDB。
 * 文件写完、存版本、运行结束这类改动当场就写（默认）；
 * 只有流式输出的草稿会攒一攒（'soon'），而且最多攒 SAVE_MAX_WAIT_MS。
 * 同一个项目同时最多挂着一个攒着的保存，里面永远是最新状态，所以后写的不会覆盖先写的。
 */
function persist(project: Project, mode: 'now' | 'soon' = 'now'): void {
  const { id } = project;
  const pending = pendingSaves.get(id);
  window.clearTimeout(pending?.timer);
  if (mode === 'now') {
    pendingSaves.delete(id);
    write(project);
    return;
  }
  const since = pending?.since ?? Date.now();
  // 已经攒得够久了，这一回不再等
  const wait = Math.max(0, Math.min(SAVE_DELAY_MS, SAVE_MAX_WAIT_MS - (Date.now() - since)));
  const timer = window.setTimeout(() => {
    pendingSaves.delete(id);
    write(project);
  }, wait);
  pendingSaves.set(id, { project, timer, since });
}

/** 作废攒着的保存（比如项目被删了，不能再写回去） */
function cancelSave(projectId: string): void {
  window.clearTimeout(pendingSaves.get(projectId)?.timer);
  pendingSaves.delete(projectId);
}

/** 页面要被关掉或切到后台了：攒着的改动立刻写出去，不然就丢了 */
function flushSaves(): void {
  for (const [id, { project, timer }] of pendingSaves) {
    window.clearTimeout(timer);
    pendingSaves.delete(id);
    write(project);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushSaves);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSaves();
  });
}

/**
 * 读出来还标着「运行中」的那一次，其实已经没人跑了：刷新或关掉页面时被打断了。
 * 改成「已停下」，已经写出来的草稿留着，用户可以点「继续」，也可以发新的。
 */
function settleInterrupted(project: Project): Project {
  if (!project.runs.some((run) => run.status === 'running')) return project;
  return {
    ...project,
    runs: project.runs.map((run) =>
      run.status !== 'running'
        ? run
        : {
            ...run,
            status: 'stopped',
            // 页面是什么时候关的无从知道，按最后一次改动算
            endedAt: Math.max(run.startedAt, project.updatedAt),
            steps: run.steps.map((step) => (step.status === 'running' ? { ...step, status: 'pending' } : step)),
          },
    ),
  };
}

const emptyRuntime = (): RuntimeLog => ({ errors: [], logs: [], readyAt: null, interactive: null });

export const useSprout = create<SproutState>((set, get) => {
  /** 只改动一个项目，并把它排进保存队列 */
  const mutate = (projectId: string, update: (project: Project) => Project, mode: 'now' | 'soon' = 'now') => {
    const projects = get().projects.map((project) => (project.id === projectId ? update(project) : project));
    set({ projects });
    const changed = projects.find((project) => project.id === projectId);
    if (changed) persist(changed, mode);
  };

  const patchRunIn = (project: Project, runId: string, patch: Partial<RunRecord>): Project => ({
    ...project,
    updatedAt: Date.now(),
    runs: project.runs.map((run) => (run.id === runId ? { ...run, ...patch } : run)),
  });

  return {
    loaded: false,
    loadError: null,
    projects: [],
    activeId: null,
    health: null,
    runtime: emptyRuntime(),
    mountKey: 0,
    composerDraft: '',

    activeProject: () => get().projects.find((project) => project.id === get().activeId),

    hydrate: async () => {
      if (get().loaded) return;
      try {
        let projects = await db.loadAllProjects();
        // 第一次来、还没有任何项目：先放一个做好的示例
        if (projects.length === 0 && !isSampleDismissed()) {
          const sample = buildSampleProject();
          projects = [sample];
          await db.saveProject(sample);
        }
        // 上次关掉页面时还在跑的那一次改成「已停下」，并存回去
        const settled = projects.map(settleInterrupted);
        await Promise.all(settled.filter((project, index) => project !== projects[index]).map((project) => db.saveProject(project)));
        projects = settled;
        const hashId = /#\/p\/([A-Za-z0-9-]+)/.exec(window.location.hash)?.[1];
        set({ projects, loaded: true, activeId: hashId && projects.some((p) => p.id === hashId) ? hashId : null });
      } catch (err) {
        console.error('[store] 读取失败', err);
        set({ loaded: true, loadError: '浏览器本地存储不可用，刷新后数据会丢失' });
      }
    },

    setHealth: (health) => set({ health }),

    createProject: (title) => {
      const now = Date.now();
      const project: Project = {
        id: crypto.randomUUID(),
        title: title.trim().slice(0, 24) || '新项目',
        createdAt: now,
        updatedAt: now,
        files: {},
        versions: [],
        runs: [],
        schemaVersion: 1,
      };
      set((state) => ({ projects: [project, ...state.projects], activeId: project.id, runtime: emptyRuntime() }));
      persist(project);
      return project;
    },

    deleteProject: (id) => {
      const projects = get().projects.filter((project) => project.id !== id);
      set((state) => ({ projects, activeId: state.activeId === id ? null : state.activeId }));
      if (id === SAMPLE_ID) dismissSample();
      // 攒着的保存作废，不然项目删掉之后又会被写回来
      cancelSave(id);
      void db.deleteProject(id).catch((err) => console.error('[store] 删除失败', err));
    },

    selectProject: (id) => {
      // 链接指向的项目不在这台设备上（换了一台电脑打开、或者已经删了）：回到没有选中项目的状态
      const { loaded, projects, mountKey } = get();
      const known = id && (!loaded || projects.some((project) => project.id === id)) ? id : null;
      set({ activeId: known, runtime: emptyRuntime(), mountKey: mountKey + 1 });
    },

    renameProject: (id, title) =>
      mutate(id, (project) => ({ ...project, title: title.trim().slice(0, 40) || project.title })),

    appendRun: (projectId, run) =>
      mutate(projectId, (project) => ({ ...project, updatedAt: Date.now(), runs: [...project.runs, run] })),

    patchRun: (projectId, runId, patch) => mutate(projectId, (project) => patchRunIn(project, runId, patch)),

    // 只有草稿在变（流式输出中）才攒一攒再写；状态、产物变了就当场写
    patchStep: (projectId, runId, index, patch) =>
      mutate(
        projectId,
        (project) => ({
          ...project,
          runs: project.runs.map((run) =>
            run.id === runId
              ? { ...run, steps: run.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)) }
              : run,
          ),
        }),
        Object.keys(patch).every((key) => key === 'draft') ? 'soon' : 'now',
      ),

    setRunSteps: (projectId, runId, steps) =>
      mutate(projectId, (project) => ({
        ...project,
        runs: project.runs.map((run) => (run.id === runId ? { ...run, steps } : run)),
      })),

    setArtifacts: (projectId, artifacts) =>
      mutate(projectId, (project) => ({ ...project, updatedAt: Date.now(), ...artifacts })),

    setFile: (projectId, name, content) =>
      mutate(projectId, (project) => ({ ...project, updatedAt: Date.now(), files: { ...project.files, [name]: content } })),

    commitVersion: (projectId, version) =>
      mutate(projectId, (project) => ({ ...project, updatedAt: Date.now(), versions: [...project.versions, version] })),

    restoreVersion: (projectId, versionId) =>
      mutate(projectId, (project) => {
        const version = project.versions.find((item) => item.id === versionId);
        return version ? { ...project, updatedAt: Date.now(), files: { ...version.files } } : project;
      }),

    patchRuntime: (patch) => set((state) => ({ runtime: { ...state.runtime, ...patch } })),

    pushRuntimeError: (message) =>
      set((state) => ({ runtime: { ...state.runtime, errors: [...state.runtime.errors, { message, at: Date.now() }].slice(-MAX_LOGS) } })),

    pushRuntimeLog: (level, args) =>
      set((state) => ({
        runtime: { ...state.runtime, logs: [...state.runtime.logs, { level, args, at: Date.now() }].slice(-MAX_LOGS) },
      })),

    remount: () => set((state) => ({ mountKey: state.mountKey + 1, runtime: emptyRuntime() })),

    setComposerDraft: (text) => set({ composerDraft: text.slice(0, 2000) }),
  };
});
