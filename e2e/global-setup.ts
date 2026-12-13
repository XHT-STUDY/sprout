import type { FullConfig } from '@playwright/test';

/**
 * 开跑之前先确认端口上没有跑着真实模型的服务。
 *
 * 这些测试断言的都是假模型给的固定应用，而且不该花真实额度。配置里为了方便，
 * 端口上已经有服务就直接复用：要是刚用 npm run dev 手测过真实模型、忘了关，
 * 测试就会悄悄拿真实模型去跑，既全盘失败，又白白烧额度。
 */
export default async function globalSetup(_config: FullConfig): Promise<void> {
  let health: { model?: string } | undefined;
  try {
    const response = await fetch('http://localhost:8787/api/health', { signal: AbortSignal.timeout(2000) });
    if (response.ok) health = (await response.json()) as { model?: string };
  } catch {
    // 端口上没有服务：Playwright 会自己把假模型的服务拉起来
  }
  if (health && !health.model?.startsWith('mock-')) {
    throw new Error(
      `localhost:8787 上跑着一个真实模型的服务（${health.model ?? '不知道是什么模型'}）。` +
        '端到端测试会复用它，从而花掉真实额度。先把它关掉，再跑 npm run test:e2e。',
    );
  }
}
