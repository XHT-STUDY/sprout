import { defineConfig } from '@playwright/test';

/**
 * 端到端测试：用真的浏览器，对着本地假模型把主要路径走一遍。
 *
 *     npm run dev:mock        # 另开一个终端先启动（已经启动也没关系，会复用）
 *     npm run test:e2e
 *
 * 不启动也行：这里配了 webServer，Playwright 会自己拉起来，跑完再关掉。
 * 端口上已经有服务时会直接复用，所以 e2e/global-setup.ts 会先确认那不是真实模型的服务。
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 120_000,
  // 假模型下一次完整生成大约 10 秒
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 860 } } }],
  webServer: {
    command: 'npm run dev:mock',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 90_000,
  },
});
