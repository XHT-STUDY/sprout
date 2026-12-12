import { handleRequest, type Env } from '../../server/router.ts';
import '../../server/routes/index.ts';

interface FunctionContext {
  request: Request;
  env?: Env;
  clientIp?: string;
}

// EdgeOne Makers 云函数入口：把平台的 context 交给与本地共用的路由。
export default function onRequest(context: FunctionContext) {
  return handleRequest({
    request: context.request,
    env: context.env ?? {},
    clientIp: context.clientIp,
  });
}
