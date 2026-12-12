import { readFile } from 'node:fs/promises';
import type { Env } from '../server/router.ts';

/** 只支持 KEY=VALUE 的最小实现，够本地开发用。 */
export async function loadDotenv(file: string): Promise<Env> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return {};
  }
  const result: Env = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

/** 读配置文件，系统环境变量优先。 */
export async function loadEnv(file: string): Promise<Env> {
  return { ...(await loadDotenv(file)), ...process.env };
}
