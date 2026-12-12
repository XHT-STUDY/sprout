// 把 functions/api 下的每个入口打包成零依赖的单个 JS，输出到 dist/cloud-functions/api。
// 线上云函数不需要安装依赖，也不受平台 Node 版本和 TypeScript 编译环境的影响。
import { readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const entriesDir = path.join(root, 'functions', 'api');
const outDir = path.join(root, 'dist', 'cloud-functions', 'api');

await mkdir(outDir, { recursive: true });
const entries = (await readdir(entriesDir)).filter((file) => file.endsWith('.ts'));

await build({
  entryPoints: entries.map((file) => path.join(entriesDir, file)),
  outdir: outDir,
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  sourcemap: false,
  logLevel: 'info',
});

// 直传部署要求输出目录里带 package.json；云函数是 ESM。
await writeFile(
  path.join(root, 'dist', 'package.json'),
  JSON.stringify({ name: 'sprout', private: true, type: 'module' }, null, 2),
);

console.log(`[build-functions] ${entries.length} 个云函数已打包到 dist/cloud-functions/api`);
