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

interface SproutState {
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
const saveTimers = new Map<string, number>();

/** 写 IndexedDB 前先攒 300ms，避免流式输出时每个增量都写盘。 */
function persist(project: Project): void {
  window.clearTimeout(saveTimers.get(project.id));
  saveTimers.set(
    project.id,
    window.setTimeout(() => {
      saveTimers.delete(project.id);
      void db.saveProject(project).catch((err) => console.error('[store] 保存失败', err));
    }, 300),
  );
}

const emptyRuntime = (): RuntimeLog => ({ errors: [], logs: [], readyAt: null, interactive: null });

export const useSprout = create<SproutState>((set, get) => {
  /** 只改动一个项目，并把它排进保存队列 */
  const mutate = (projectId: string, update: (project: Project) => Project) => {
    const projects = get().projects.map((project) => (project.id === projectId ? update(project) : project));
    set({ projects });
    const changed = projects.find((project) => project.id === projectId);
    if (changed) persist(changed);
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

    patchStep: (projectId, runId, index, patch) =>
      mutate(projectId, (project) => ({
        ...project,
        runs: project.runs.map((run) =>
          run.id === runId
            ? { ...run, steps: run.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)) }
            : run,
        ),
      })),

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
