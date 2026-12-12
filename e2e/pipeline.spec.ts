import { expect, test, type Page } from '@playwright/test';

/** 预览里的应用：沙箱 iframe */
const app = (page: Page) => page.frameLocator('iframe[data-testid="preview-frame"]');

/** 等第 n 次运行结束。假模型下一次大约 10 秒，留足余量。 */
async function waitForRun(page: Page, index: number, status = 'done') {
  await expect(page.getByTestId('agent-card').nth(index)).toHaveAttribute('data-run-status', status, { timeout: 60_000 });
}

test('从一句话到一个能用的应用，再追加修改、刷新、回滚', async ({ page }) => {
  await page.goto('/');

  await test.step('第一次打开：一句说明、团队五个人、一个内置示例', async () => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('一句话，长出一个应用');
    await expect(page.getByLabel('团队里都有谁').locator('li')).toHaveCount(5);
    await expect(page.getByRole('navigation', { name: '项目列表' })).toContainText('示例');
  });

  await test.step('点一个例子，等团队做完', async () => {
    await page.getByRole('button', { name: /^番茄钟\s*25 分钟一轮/ }).click();
    await waitForRun(page, 0);
  });

  await test.step('该留下的都有：需求卡、设计板、三个文件、审查通过', async () => {
    const card = page.getByTestId('agent-card').first();
    await expect(card).toContainText('需求卡');
    await expect(card).toContainText('设计板');
    await expect(card).toContainText('写好了 3 个文件');
    await expect(card).toContainText('审查通过');
    await expect(page.getByTestId('version-select').locator('option')).toHaveCount(1);
    await expect(page).toHaveURL(/#\/p\//);
  });

  await test.step('生成的应用真的能操作', async () => {
    await expect(app(page).getByRole('timer')).toHaveText('25:00');
    await app(page).getByRole('button', { name: '开始' }).click();
    await expect(app(page).getByRole('timer')).toHaveText(/^24:5\d/);
  });

  await test.step('点选一个元素，它被填进输入框', async () => {
    await page.getByTestId('pick-toggle').click();
    await app(page).getByRole('button', { name: '暂停' }).click();
    await expect(page.getByTestId('composer-input')).toHaveValue(/<button id="pause"[^>]*>暂停<\/button>/);
    await expect(page.getByTestId('pick-toggle')).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('追加修改：领队只让工程师改两个文件', async () => {
    await page.getByTestId('composer-input').fill('把主按钮换成蓝色');
    await page.getByTestId('composer-send').click();
    await waitForRun(page, 1);
    await expect(page.getByTestId('agent-card').nth(1)).toContainText('只改 index.html、main.js');
    await expect(page.getByTestId('agent-card').nth(1)).toContainText('改了 2 个文件');
    await expect(page.getByTestId('version-select').locator('option')).toHaveCount(2);
  });

  await test.step('刷新之后项目还在', async () => {
    await page.reload();
    await expect(page.getByTestId('agent-card')).toHaveCount(2);
    await expect(page.getByTestId('version-select').locator('option')).toHaveCount(2);
  });

  await test.step('回滚到第一版', async () => {
    const select = page.getByTestId('version-select');
    await select.selectOption({ index: 0 });
    await expect(select.locator('option:checked')).toHaveText(/^v1/);
  });

  await test.step('文档页和代码页', async () => {
    await page.getByTestId('tab-docs').click();
    await expect(page.getByTestId('docs-pane')).toContainText('需求卡');
    await expect(page.getByTestId('docs-pane')).toContainText('设计板');
    await page.getByTestId('tab-code').click();
    // 代码页默认显示 index.html，切到脚本再找内容
    await page.getByTestId('code-pane').getByRole('tab', { name: 'main.js' }).click();
    await expect(page.getByTestId('code-pane')).toContainText('getElementById');
  });
});
