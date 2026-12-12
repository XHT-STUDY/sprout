// 集中注册所有接口。云函数入口和本地服务都从这里引入，保证两边路由一致。
import './health.ts';
import './stream-test.ts';
import './run.ts';
