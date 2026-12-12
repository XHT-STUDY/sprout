/**
 * 极简接口路由。本地 Node 进程和线上云函数共用这一份代码：
 * 两边都只依赖 Web 标准的 Request / Response。
 */

export type Env = Record<string, string | undefined>;

export interface RequestContext {
  request: Request;
  env: Env;
  clientIp?: string;
  params?: Record<string, string>;
}

export type RequestHandler = (ctx: RequestContext) => Response | Promise<Response>;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: RequestHandler;
}

const routes: Route[] = [];

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

/** 统一的错误响应：{ error: { code, message } }，前端按 code 决定怎么提示。 */
export function error(status: number, code: string, message: string, extra: Record<string, unknown> = {}): Response {
  return json({ error: { code, message, ...extra } }, status);
}

/** path 里的 `:name` 会被捕获为 params.name。 */
export function route(method: string, path: string, handler: RequestHandler): void {
  const keys: string[] = [];
  const source = path.replace(/:[A-Za-z0-9_]+/g, (match) => {
    keys.push(match.slice(1));
    return '([^/]+)';
  });
  routes.push({ method: method.toUpperCase(), pattern: new RegExp(`^${source}/?$`), keys, handler });
}

export async function handleRequest(ctx: RequestContext): Promise<Response> {
  const url = new URL(ctx.request.url);
  const path = url.pathname.length > 1 && url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname;
  const method = ctx.request.method.toUpperCase();

  for (const entry of routes) {
    const methodMatches = entry.method === method || (entry.method === 'GET' && method === 'HEAD');
    if (!methodMatches) continue;
    const match = entry.pattern.exec(path);
    if (!match) continue;
    const params = Object.fromEntries(entry.keys.map((key, index) => [key, decodeURIComponent(match[index + 1])]));
    try {
      return await entry.handler({ ...ctx, params });
    } catch (err) {
      console.error('[api] unhandled error', err);
      return error(500, 'internal_error', '服务器开小差了，请稍后重试');
    }
  }
  return error(404, 'not_found', '接口不存在');
}
