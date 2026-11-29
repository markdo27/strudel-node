import { test, expect, type Page } from '@playwright/test';

const TOUR_DONE_KEY = 'strudel-node:tour-done';

/** The SET menu holds New empty song, the starter sets and Show the guide. */
async function openSetMenu(page: Page) {
  await page.locator('.set-menu-btn').click();
  const menu = page.getByRole('menu', { name: 'Set menu' });
  await expect(menu).toBeVisible();
  return menu;
}

function captureErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

test('the quick tour opens on a first visit only', async ({ page }) => {
  const errors = captureErrors(page);
  await page.goto('/');
  const tour = page.getByRole('dialog', { name: 'Quick tour' });
  await expect(tour).toBeVisible();
  await expect(tour).toContainText('STEP 1 / 4');
  await tour.getByRole('button', { name: 'NEXT' }).click();
  await expect(tour).toContainText('STEP 2 / 4');
  await tour.getByRole('button', { name: 'SKIP' }).click();
  await expect(tour).not.toBeVisible();

  await page.reload();
  await expect(page.locator('.tracks-grid')).toBeVisible();
  await expect(tour).not.toBeVisible();

  const guide = page.locator('.set-menu-btn');
  await guide.focus();
  await page.keyboard.press('ArrowDown');
  const menu = page.getByRole('menu', { name: 'Set menu' });
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await menu.getByRole('menuitem', { name: 'Show the guide and tour' }).click();
  await expect(tour).toBeVisible();
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Tab');
    expect(await tour.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(tour).not.toBeVisible();
  await expect(guide).toBeFocused();
  expect(errors).toEqual([]);
});

test('box select removes many cards at once, a new empty song clears the canvas, Undo brings it back', async ({ page }) => {
  const errors = captureErrors(page);
  await page.addInitScript((key) => localStorage.setItem(key, '1'), TOUR_DONE_KEY);
  await page.goto('/');
  await page.getByRole('tab', { name: 'SOUND', exact: true }).click();
  const sounds = page.locator('.react-flow__node-sound');
  await expect(sounds.first()).toBeVisible();
  const before = await sounds.count();
  expect(before).toBeGreaterThanOrEqual(3);

  const first = await sounds.nth(0).boundingBox();
  const second = await sounds.nth(1).boundingBox();
  if (!first || !second) throw new Error('sound cards are not on screen');
  const startX = Math.min(first.x, second.x) - 20;
  const startY = Math.min(first.y, second.y) - 10;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 60, Math.max(first.y + first.height, second.y + second.height) - 20, { steps: 8 });
  await page.mouse.up();

  const bar = page.locator('.selection-bar');
  await expect(bar).toContainText('2 cards selected');
  await bar.getByRole('button', { name: 'DELETE' }).click();
  await expect(sounds).toHaveCount(before - 2);
  await expect(bar).not.toBeVisible();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(sounds).toHaveCount(before);

  // Scrolling (a trackpad swipe) moves the canvas instead of selecting.
  const viewport = page.locator('.react-flow__viewport');
  const transformBefore = await viewport.evaluate((el) => getComputedStyle(el).transform);
  await page.mouse.move(startX, startY);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => viewport.evaluate((el) => getComputedStyle(el).transform)).not.toBe(transformBefore);

  const menu = await openSetMenu(page);
  await menu.getByRole('menuitem', { name: 'New empty song' }).click();
  await expect(sounds).toHaveCount(0);
  await page.getByRole('tab', { name: 'TRACKS', exact: true }).click();
  await expect(page.locator('.track-stage')).toHaveCount(1);
  await expect(page.locator('.track-row-head')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('tab', { name: 'SOUND', exact: true }).click();
  await expect(sounds).toHaveCount(before);
  expect(errors).toEqual([]);
});
