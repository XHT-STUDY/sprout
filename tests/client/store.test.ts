/**
 * 存到浏览器本地的项目：什么时候写、刷新之后读到什么。
 * 用假的 IndexedDB（fake-indexeddb），写进去的可以原样读回来对。
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project, RunRecord } from '../../src/lib/protocol.ts';
import * as db from '../../src/lib/store/db.ts';
import type { SproutState } from '../../src/lib/store/sprout.ts';

/** 页面上的事件。存起来，测试里手动触发。 */
const pageEvents: Record<string, () => void> = {};
const windowStub = {
  setTimeout: (handler: () => void, delay: number) => setTimeout(handler, delay),
  clearTimeout: (id: ReturnType<typeof setTimeout> | undefined) => clearTimeout(id),
  location: { hash: '' },
  addEventListener: (type: string, handler: () => void) => {
    pageEvents[type] = handler;
  },
};
const documentStub = { visibilityState: 'visible', addEventListener: (type: string, handler: () => void) => {
  pageEvents[type] = handler;
} };

let store: SproutState;
let useSprout: typeof import('../../src/lib/store/sprout.ts').useSprout;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** 读回库里的这个项目 */
const saved = async (id: string) => (await db.loadAllProjects()).find((project) => project.id === id);

/** 一个新项目，里面有一次进行中的运行、一步正在写的文件 */
function projectWithDraft() {
  const project = store.createProject('番茄钟');
  const run: RunRecord = {
    id: 'run-1',
    userMessage: '做一个番茄钟',
    status: 'running',
    steps: [{ stage: 'engineer', label: '写 index.html', status: 'running', target: 'index.html' }],
    startedAt: Date.now(),
    ranMs: 0,
    outputTokens: 0,
  };
  store.appendRun(project.id, run);
  return { project, run };
}

beforeEach(async () => {
  vi.stubGlobal('window', windowStub);
  vi.stubGlobal('document', documentStub);
  ({ useSprout } = await import('../../src/lib/store/sprout.ts'));
  store = useSprout.getState();
});

afterEach(async () => {
  vi.useRealTimers();
  // 让还挂着的保存写完，免得落到后面的测试里
  await sleep(400);
});

describe('什么时候写', () => {
  it('存版本这类改动当场就写，不用等', async () => {
    const project = store.createProject('番茄钟');
    store.commitVersion(project.id, {
      id: 'v1',
      n: 1,
      label: 'v1',
      files: { 'index.html': '<p>你好</p>' },
      createdAt: Date.now(),
    });
    expect((await saved(project.id))?.versions).toHaveLength(1);
  });

  it('流式输出的草稿攒一攒再写，不会每个增量都写一遍', async () => {
    const { project, run } = projectWithDraft();
    store.patchStep(project.id, run.id, 0, { draft: '第一段' });
    store.patchStep(project.id, run.id, 0, { draft: '第二段' });
    expect((await saved(project.id))?.runs[0].steps[0].draft).toBeUndefined();

    await sleep(350);
    expect((await saved(project.id))?.runs[0].steps[0].draft).toBe('第二段');
  });

  it('但不会一直攒着：攒够了时间一定写一次，页面突然关掉也只丢一小段', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    const { project, run } = projectWithDraft();
    for (let offset = 0; offset <= 1600; offset += 200) {
      vi.setSystemTime(start + offset);
      store.patchStep(project.id, run.id, 0, { draft: `第 ${offset} 毫秒的内容` });
    }
    // 真实时间才过了几毫秒，攒着的 300 毫秒还没到；按「攒了多久」算已经超过 1.5 秒
    await sleep(10);
    expect((await saved(project.id))?.runs[0].steps[0].draft).toBe('第 1600 毫秒的内容');
  });

  it('页面要关掉或切到后台了：攒着的立刻写出去', async () => {
    const { project, run } = projectWithDraft();
    store.patchStep(project.id, run.id, 0, { draft: '最后一段' });
    pageEvents.pagehide?.();
    expect((await saved(project.id))?.runs[0].steps[0].draft).toBe('最后一段');

    store.patchStep(project.id, run.id, 0, { draft: '切到后台之前' });
    documentStub.visibilityState = 'hidden';
    pageEvents.visibilitychange?.();
    expect((await saved(project.id))?.runs[0].steps[0].draft).toBe('切到后台之前');
  });

  it('删掉的项目不会被攒着的保存写回来', async () => {
    const { project, run } = projectWithDraft();
    store.patchStep(project.id, run.id, 0, { draft: '写到一半' });
    store.deleteProject(project.id);
    await sleep(400);
    expect(await saved(project.id)).toBeUndefined();
  });
});

describe('刷新之后', () => {
  it('上次关掉页面时还在跑的那一次，读出来算作「已停下」：草稿留着，并改回去存好', async () => {
    const startedAt = Date.now() - 60_000;
    const interrupted: Project = {
      id: 'interrupted',
      title: '番茄钟',
      createdAt: startedAt,
      updatedAt: startedAt + 8000,
      files: { 'index.html': '<p>写完了的</p>' },
      versions: [],
      schemaVersion: 1,
      runs: [
        {
          id: 'run-1',
          userMessage: '做一个番茄钟',
          status: 'running',
          startedAt,
          ranMs: 0,
          outputTokens: 1200,
          steps: [
            {
              stage: 'lead',
              label: '理解需求',
              status: 'done',
              artifact: { lead: { intent: 'create', title: '番茄钟', brief: '做一个番茄钟', steps: ['pm', 'design', 'engineer'] } },
            },
            { stage: 'engineer', label: '写 style.css', status: 'running', target: 'style.css', draft: 'body {\n  margin' },
          ],
        },
      ],
    };
    await db.saveProject(interrupted);
    windowStub.location.hash = '#/p/interrupted';
    useSprout.setState({ loaded: false });

    await store.hydrate();

    const run = useSprout.getState().projects.find((item) => item.id === 'interrupted')?.runs[0];
    expect(run?.status).toBe('stopped');
    // 停下的时间无从知道，按最后一次改动算
    expect(run?.endedAt).toBe(startedAt + 8000);
    expect(run?.steps[1]).toMatchObject({ status: 'pending', draft: 'body {\n  margin' });
    expect(run?.steps[0].status).toBe('done');
    // 库里的也改过来了
    expect((await saved('interrupted'))?.runs[0].status).toBe('stopped');
  });

  it('已经做完的运行原样读回来，不会被改动', async () => {
    const now = Date.now();
    await db.saveProject({
      id: 'finished',
      title: '待办清单',
      createdAt: now,
      updatedAt: now,
      files: {},
      versions: [],
      schemaVersion: 1,
      runs: [
        {
          id: 'run-1',
          userMessage: '做一个待办清单',
          status: 'done',
          steps: [{ stage: 'lead', label: '理解需求', status: 'done' }],
          startedAt: now,
          endedAt: now + 1000,
          ranMs: 0,
          outputTokens: 100,
        },
      ],
    });
    windowStub.location.hash = '#/p/finished';
    useSprout.setState({ loaded: false });

    await store.hydrate();

    expect(useSprout.getState().projects.find((item) => item.id === 'finished')?.runs[0]).toMatchObject({
      status: 'done',
      endedAt: now + 1000,
    });
  });
});
