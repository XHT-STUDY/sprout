import { expect, test, type Page } from '@playwright/test';

async function waitForRun(page: Page, index: number, status = 'done') {
  await expect(page.getByTestId('agent-card').nth(index)).toHaveAttribute('data-run-status', status, { timeout: 60_000 });
}

test('中途停下，再从停下的地方继续，最后仍然通过审查', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^贪吃蛇/ }).click();

  const card = page.getByTestId('agent-card').first();
  // 等工程师开始写第一个文件
  await expect(card.getByTestId('streaming-code')).toBeVisible();
  await card.getByRole('button', { name: '停止' }).click();

  await expect(card).toHaveAttribute('data-run-status', 'stopped');
  await expect(card.getByRole('button', { name: '继续生成' })).toBeVisible();

  await card.getByRole('button', { name: '继续生成' }).click();
  await waitForRun(page, 0);
  await expect(card).toContainText('审查通过');
  await expect(page.getByTestId('version-select').locator('option')).toHaveCount(1);
});

test('没配模型密钥：提前说清楚，不让人白等', async ({ page }) => {
  await page.route('**/api/health', (route) =>
    route.fulfill({ json: { ok: false, model: 'qwen', backupModel: 'glm', configured: false } }),
  );
  await page.route('**/api/run', (route) =>
    route.fulfill({ status: 503, json: { error: { code: 'not_configured', message: '站点还没有配置模型密钥' } } }),
  );

  await page.goto('/');
  await expect(page.getByTestId('model-status')).toContainText('尚未配置模型密钥');

  await page.getByTestId('composer-input').fill('做一个番茄钟');
  await page.getByTestId('composer-send').click();
  await expect(page.getByTestId('run-error')).toContainText('站点还没有配置模型密钥');
  await expect(page.getByTestId('agent-card')).toHaveAttribute('data-run-status', 'error');
});

test('被限流：告诉对方稍后再试，并且可以重试', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/run', async (route) => {
    calls += 1;
    if (calls === 1) {
      await route.fulfill({ status: 429, json: { error: { code: 'rate_limited', message: '请求太频繁了，稍等片刻再试' } } });
      return;
    }
    await route.continue();
  });

  await page.goto('/');
  await page.getByTestId('composer-input').fill('做一个待办清单');
  await page.getByTestId('composer-send').click();

  // 认识的错误码用前端自己的固定文案，不直接照搬接口返回的话
  await expect(page.getByTestId('run-error')).toContainText('稍等几秒再试');
  await page.getByTestId('agent-card').getByRole('button', { name: '重试' }).click();

  await expect(page.getByTestId('agent-card')).toHaveAttribute('data-run-status', 'done', { timeout: 60_000 });
  await expect(page.getByTestId('run-error')).toHaveCount(0);
});
