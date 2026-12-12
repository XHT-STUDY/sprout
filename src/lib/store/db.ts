import { del, get, set } from 'idb-keyval';
import type { Project } from '../protocol.ts';

const INDEX_KEY = 'sprout:projects';
const projectKey = (id: string) => `sprout:project:${id}`;

export async function loadAllProjects(): Promise<Project[]> {
  const ids = (await get<string[]>(INDEX_KEY)) ?? [];
  const projects = (await Promise.all(ids.map((id) => get<Project>(projectKey(id))))).filter(
    (project): project is Project => Boolean(project),
  );
  return projects.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveProject(project: Project): Promise<void> {
  await set(projectKey(project.id), project);
  const ids = (await get<string[]>(INDEX_KEY)) ?? [];
  if (!ids.includes(project.id)) await set(INDEX_KEY, [project.id, ...ids]);
}

export async function deleteProject(id: string): Promise<void> {
  await del(projectKey(id));
  const ids = (await get<string[]>(INDEX_KEY)) ?? [];
  await set(INDEX_KEY, ids.filter((item) => item !== id));
}
