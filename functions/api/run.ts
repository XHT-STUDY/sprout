import { handleRequest, type Env } from '../../server/router.ts';
import '../../server/routes/index.ts';

interface FunctionContext {
  request: Request;
  env?: Env;
  clientIp?: string;
}

// EdgeOne Makers 云函数入口：把平台的 context 交给与本地共用的路由。
// 平台靠导出的名字认入口。只写默认导出的话，打包后是 `export { onRequest as default }`，
// 名字成了 default，平台不认，这个文件就没有路由。所以还要按 onRequest 这个名字导出一次。
export function onRequest(context: FunctionContext) {
  return handleRequest({
    request: context.request,
    env: context.env ?? {},
    clientIp: context.clientIp,
  });
}

export default onRequest;
