/**
 * 把产品里导出的项目数据整理成内置示例要用的两部分：三个文件，和一份元信息。
 *
 *     node --experimental-strip-types scripts/export-sample.ts <导出的.json> <输出目录> [项目 id]
 *     node --experimental-strip-types scripts/make-sample.ts <输出目录> <输出目录>/meta.json
 *
 * 导出的.json 是浏览器 IndexedDB 里所有键值的快照，也可以是单个项目。
 * 不指定项目 id 时，取最近更新、且不是内置示例的那一个；用的是它第一次做完的那次运行。
 * 怎么导出见 README「更新内置示例」。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FILE_NAMES, type Project, type StepState } from '../src/lib/protocol.ts';

const [dumpPath = 'idb.json', outDir = '.smoke/sample', wantedId = ''] = process.argv.slice(2);
const dump = JSON.parse(await readFile(dumpPath, 'utf8')) as Record<string, unknown>;
const entries: unknown[] = Array.isArray(dump) ? dump : Object.values(dump);
const projects = entries.filter(
  (value): value is Project => typeof value === 'object' && value !== null && 'runs' in value && 'files' in value,
);
const project = wantedId ? projects.find((item) => item.id === wantedId) : projects.filter((item) => item.id !== 'sprout-sample').sort((a, b) => b.updatedAt - a.updatedAt)[0];
if (!project) throw new Error(`在 ${dumpPath} 里没有找到项目`);

const run = project.runs.find((item) => item.status === 'done' && item.versionId);
if (!run) throw new Error(`项目「${project.title}」没有做完过的运行`);
const version = project.versions.find((item) => item.id === run.versionId);
if (!version) throw new Error(`这一次运行没有留下版本`);
// 元信息里的时间都是相对这一次运行开始的毫秒数；缺了的当作和上一步同时结束
const start = run.startedAt;
const end = run.endedAt ?? start;

await mkdir(outDir, { recursive: true });
for (const name of FILE_NAMES) {
  const content = version.files[name] ?? '';
  if (!content.trim()) throw new Error(`版本里的 ${name} 是空的`);
  await writeFile(join(outDir, name), content);
}

const meta = {
  prompt: run.userMessage,
  title: project.title,
  outputTokens: run.outputTokens,
  createdBeforeMs: start - project.createdAt,
  lastEndMs: end - start,
  versionAfterMs: (version.createdAt ?? end) - start,
  steps: run.steps.map((step: StepState) => ({
    stage: step.stage,
    label: step.label,
    target: step.target ?? null,
    start: (step.startedAt ?? start) - start,
    end: (step.endedAt ?? end) - start,
    artifact: step.artifact ?? null,
  })),
};
await writeFile(join(outDir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
console.log(
  `已整理「${project.title}」的 ${run.steps.length} 步（${(meta.lastEndMs / 1000).toFixed(0)} 秒，输出 ${meta.outputTokens} tokens），写在 ${outDir}`,
);
