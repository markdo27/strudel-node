import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('strudel-node:tour-done', '1'));
});

test('a preset preview lights its row and the same button stops it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  const drawer = page.locator('.preset-drawer');
  await drawer.getByRole('tab', { name: 'Drums' }).click();

  const row = drawer.locator('.preset-item[data-kind="sound"]').first();
  const play = row.locator('[data-action="preview"]');
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await play.click();

  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toHaveClass(/is-previewing/);
  await expect(row).toHaveAttribute('data-preview', /loading|playing/);
  await expect(play).toHaveText('■');
  await expect(drawer.locator('.preset-item.is-previewing')).toHaveCount(1);

  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await expect(row).not.toHaveClass(/is-previewing/);
  await expect(row).toHaveAttribute('data-preview', 'idle');
  expect(errors).toEqual([]);
});

test('"/" jumps to the preset search, which filters and clears with Esc', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tracks-grid')).toBeVisible();
  await page.keyboard.press('/');
  const search = page.locator('#drawer-search');
  await expect(search).toBeFocused();

  await search.fill('kick');
  await expect(page.locator('.drawer-count')).toBeVisible();
  const names = page.locator('.preset-drawer .preset-item .preset-name');
  await expect(names.first()).toContainText(/kick/i);

  await search.fill('zzzz');
  await expect(page.locator('.drawer-empty.is-search')).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(page.locator('.drawer-count')).toHaveCount(0);
});
