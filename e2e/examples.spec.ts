import { expect, test, type Page } from '@playwright/test';

/** 预览里的应用：沙箱 iframe */
const app = (page: Page) => page.frameLocator('iframe[data-testid="preview-frame"]');

/** 等第一次运行结束。假模型一次大约 10 秒，留足余量。 */
async function waitForRun(page: Page) {
  await expect(page.getByTestId('agent-card').first()).toHaveAttribute('data-run-status', 'done', { timeout: 60_000 });
}

test('待办清单：生成的应用能添加、勾选，剩余数量跟着变', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^待办清单\s*添加、勾选/ }).click();
  await waitForRun(page);
  await expect(page.getByTestId('agent-card').first()).toContainText('审查通过');

  await app(page).getByLabel('新任务').fill('买牛奶');
  await app(page).getByRole('button', { name: '添加' }).click();
  await expect(app(page).getByRole('listitem').first()).toContainText('买牛奶');
  await expect(app(page).getByText('还剩 3 件没做')).toBeVisible();

  await app(page).getByRole('listitem').first().getByRole('button', { name: '标记为已完成' }).click();
  await expect(app(page).getByText('还剩 2 件没做')).toBeVisible();

  await app(page).getByRole('button', { name: '已完成', exact: true }).click();
  await expect(app(page).getByRole('listitem')).toHaveCount(2);
  await expect(app(page).getByRole('listitem').first()).toContainText('买牛奶');
});

test('贪吃蛇：按方向键就开始走，可以停下来', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^贪吃蛇\s*方向键/ }).click();
  await waitForRun(page);

  const state = app(page).locator('#snake-state');
  await expect(state).toHaveText('还没开始');
  // 键盘按键只送给有焦点的页面：先点一下预览，和真人操作一样
  await app(page).locator('#snake-board').click();
  await page.keyboard.press('ArrowRight');
  await expect(state).not.toHaveText('还没开始');
  await app(page).getByRole('button', { name: '暂停' }).click();
  // 蛇走得很快，停下之前可能已经撞到墙了；两种结局都算这一局停了下来
  await expect(state).toHaveText(/已暂停|撞到了/);
});

test('对不上现成应用的例子：得到一个介绍页，标题取自需求，并且能操作', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^记忆翻牌\s*4×4/ }).click();
  await waitForRun(page);

  await expect(app(page).getByRole('heading', { level: 1 })).toHaveText('4×4 的记忆翻牌游戏');
  const tagline = app(page).locator('#landing-tagline');
  const before = await tagline.textContent();
  await app(page).getByRole('button', { name: '换一句标语' }).click();
  await expect(tagline).not.toHaveText(before ?? '');
});

test('点左上角的名字回到首页，例子都在', async ({ page }) => {
  await page.goto('/#/p/sprout-sample');
  await expect(page.getByRole('navigation', { name: '项目列表' })).toContainText('示例');

  await page.getByRole('button', { name: '回到首页' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('一句话，长出一个应用');
  await expect(page.getByLabel('团队里都有谁').locator('li')).toHaveCount(5);
  await expect(page.getByRole('button', { name: /^贪吃蛇\s*方向键/ })).toBeVisible();
});
