/**
 * 本地接口服务：在 Node 里用 Web 标准的 Request / Response 调用与线上相同的路由。
 * 用 `node --watch --experimental-strip-types` 运行，改完代码自动重启。
 */
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import { handleRequest, type Env } from '../server/router.ts';
import '../server/routes/index.ts';

const PORT = Number(process.env.API_PORT || 8787);
// 可以用命令行参数指定读哪个配置文件，例如 `scripts/dev-api.ts .env.mock`
const ENV_FILE = process.argv[2] ?? '.env.local';

/** 只支持 KEY=VALUE 的最小实现，够本地开发用。 */
async function loadDotenv(file: string): Promise<Env> {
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

const dotenv = await loadDotenv(ENV_FILE);
// 系统环境变量优先于 .env.local
const env: Env = { ...dotenv, ...process.env };

function toWebRequest(req: IncomingMessage): Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
  }
  const method = req.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const abort = new AbortController();
  req.on('close', () => abort.abort());
  return new Request(`http://${req.headers.host ?? `localhost:${PORT}`}${req.url ?? '/'}`, {
    method,
    headers,
    signal: abort.signal,
    ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: 'half' } : {}),
  });
}

const server = createServer(async (req, res) => {
  try {
    const response = await handleRequest({
      request: toWebRequest(req),
      env,
      clientIp: req.socket.remoteAddress,
    });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) {
      for await (const chunk of response.body as unknown as AsyncIterable<Buffer>) res.write(chunk);
    }
    res.end();
  } catch (err) {
    console.error('[api] request failed', err);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('本地接口服务出错');
  }
});

server.listen(PORT, () => {
  console.log(`[api] http://localhost:${PORT}`);
});
