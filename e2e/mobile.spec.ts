import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 375, height: 756 } });

const overflows = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test('手机宽度：项目列表是抽屉，页面不横向溢出', async ({ page }) => {
  await page.goto('/');
  const menu = page.getByRole('button', { name: '打开项目列表' });
  await expect(menu).toBeVisible();
  expect(await overflows(page)).toBe(false);

  // 打开抽屉，选内置示例（限定在项目列表里找，首页的例子里也有「示例」两个字）
  await menu.click();
  const drawer = page.getByRole('navigation', { name: '项目列表' });
  await drawer.getByRole('button', { name: /示例/ }).click();

  await expect(page).toHaveURL(/#\/p\/sprout-sample/);
  // 选中之后抽屉自动收起，顶栏显示项目名（内置示例现在是真实模型做出来的记账仪表盘）
  await expect(menu).toBeVisible();
  await expect(page.locator('header').first()).toContainText('记账仪表盘');
  expect(await overflows(page)).toBe(false);

  await expect(page.getByTestId('preview-frame')).toBeVisible();
  await expect(page.getByTestId('tab-docs')).toBeVisible();
});
