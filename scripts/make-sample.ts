/**
 * 把一次真实运行的产出整理成内置示例（src/lib/sample.json）。
 *
 *     node --experimental-strip-types scripts/make-sample.ts <产出目录> <元信息.json>
 *
 * 产出目录里要有 index.html / style.css / main.js；元信息是从产品里导出的
 * 简报、需求卡、设计板、每一步的用时和审查结果（相对这一次运行开始的毫秒数）。
 * 两样都可以用 scripts/export-sample.ts 从产品里导出的项目数据直接整理出来。
 * 怎么导出见 README「更新内置示例」。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FILE_NAMES } from '../src/lib/protocol.ts';

const [sourceDir = '.smoke/01-ok', metaPath = 'sample-meta.json'] = process.argv.slice(2);
const target = join('src', 'lib', 'sample.json');

const meta = JSON.parse(await readFile(metaPath, 'utf8')) as Record<string, unknown>;
const files: Record<string, string> = {};
for (const name of FILE_NAMES) {
  const content = await readFile(join(sourceDir, name), 'utf8');
  if (!content.trim()) throw new Error(`${join(sourceDir, name)} 是空的`);
  files[name] = content;
}

// 键的顺序固定下来， diff 里只有内容变化时才看得出来
const sample = {
  prompt: meta.prompt,
  title: meta.title,
  outputTokens: meta.outputTokens,
  createdBeforeMs: meta.createdBeforeMs,
  lastEndMs: meta.lastEndMs,
  versionAfterMs: meta.versionAfterMs,
  steps: meta.steps,
  files,
};
await writeFile(target, `${JSON.stringify(sample, null, 2)}\n`);
console.log(`已写入 ${target}：${FILE_NAMES.map((name) => `${name} ${files[name].split('\n').length} 行`).join('、')}`);
