# Sprout

一句话想法，交给一个看得见的 AI 团队：领队拆需求、产品经理写需求、设计师出方案、工程师写代码，生成的应用在浏览器里直接运行。

> 开发中，完整文档随后补上。
>
> 本地运行：`npm install` → 复制 `.env.example` 为 `.env.local` 并填写 API Key → `npm run dev`。

## 开发命令

| 命令 | 作用 |
|---|---|
| `npm run dev` | 同时启动前端（5173）和本地接口服务（8787） |
| `npm run build` | 构建前端，并把云函数打包成零依赖的 JS |
| `npm run lint` | 类型检查（前端和服务端两套配置） |
| `npm run deploy` | 构建并直传部署到 EdgeOne |
