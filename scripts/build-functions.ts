/**
 * 把 functions/api 下的每个入口打包成零依赖的单个 JS，输出到 dist/cloud-functions/api。
 * 线上云函数不需要安装依赖，也不受平台 Node 版本和 TypeScript 编译环境的影响。
 *
 *     node --experimental-strip-types scripts/build-functions.ts
 */
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

/** 打包选项。tests/bundle.test.ts 也用它，保证测的就是要部署的那份产物。 */
export const FUNCTION_BUILD_OPTIONS = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  sourcemap: false,
  // 压掉空白和多余的语法，但保留函数名：线上日志里的调用栈还看得出是哪里出的错
  minifyWhitespace: true,
  minifySyntax: true,
} as const;

const root = path.resolve(import.meta.dirname, '..');
export const FUNCTIONS_DIR = path.join(root, 'functions', 'api');
const outDir = path.join(root, 'dist', 'cloud-functions', 'api');

export async function buildFunctions(): Promise<number> {
  await mkdir(outDir, { recursive: true });
  const entries = (await readdir(FUNCTIONS_DIR)).filter((file) => file.endsWith('.ts'));

  await build({
    entryPoints: entries.map((file) => path.join(FUNCTIONS_DIR, file)),
    outdir: outDir,
    ...FUNCTION_BUILD_OPTIONS,
    logLevel: 'info',
  });

  // 直传部署要求输出目录里带 package.json；云函数是 ESM。
  await writeFile(
    path.join(root, 'dist', 'package.json'),
    JSON.stringify({ name: 'sprout', private: true, type: 'module' }, null, 2),
  );

  console.log(`[build-functions] ${entries.length} 个云函数已打包到 dist/cloud-functions/api`);
  return entries.length;
}

// 直接运行时才打包；被测试引入时不执行
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  buildFunctions().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
