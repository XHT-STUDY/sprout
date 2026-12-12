import { createStore, get, promisifyRequest } from 'idb-keyval';
import type { Project } from '../protocol.ts';

const INDEX_KEY = 'sprout:projects';
const projectKey = (id: string) => `sprout:project:${id}`;
// 沿用 idb-keyval 默认的库名和表名，已有的数据不用迁移
const store = createStore('keyval-store', 'keyval');

export async function loadAllProjects(): Promise<Project[]> {
  const ids = (await get<string[]>(INDEX_KEY, store)) ?? [];
  const projects = (await Promise.all(ids.map((id) => get<Project>(projectKey(id), store)))).filter(
    (project): project is Project => Boolean(project),
  );
  return projects.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** 目录清单：所有项目的 id。 */
async function readIndex(objectStore: IDBObjectStore): Promise<string[]> {
  return ((await promisifyRequest(objectStore.get(INDEX_KEY))) as string[] | undefined) ?? [];
}

/**
 * 项目本体和目录清单在同一个事务里写：要么都在，要么都不在。
 * 页面写到一半被关掉，也不会留下目录里有、内容却没有的项目。
 */
export async function saveProject(project: Project): Promise<void> {
  await store('readwrite', async (objectStore) => {
    const ids = await readIndex(objectStore);
    objectStore.put(project, projectKey(project.id));
    if (!ids.includes(project.id)) objectStore.put([project.id, ...ids], INDEX_KEY);
  });
}

export async function deleteProject(id: string): Promise<void> {
  await store('readwrite', async (objectStore) => {
    const ids = await readIndex(objectStore);
    objectStore.delete(projectKey(id));
    objectStore.put(ids.filter((item) => item !== id), INDEX_KEY);
  });
}
