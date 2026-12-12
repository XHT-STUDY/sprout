import { route, json } from '../router.ts';
import { getConfig } from '../config.ts';

/** 前端启动时探测：模型配置是否就绪。只返回模型名，不返回任何密钥。 */
route('GET', '/api/health', ({ env }) => {
  const config = getConfig(env);
  return json({
    ok: true,
    model: config.model,
    backupModel: config.backupModel,
    configured: config.apiKey.length > 0,
  });
});
