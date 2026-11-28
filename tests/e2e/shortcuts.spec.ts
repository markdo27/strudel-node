import { test, expect, type Page } from '@playwright/test';

function captureErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('strudel-node:tour-done', '1'));
});

const tab = (page: Page, name: 'TRACKS' | 'SOUND') => page.getByRole('tab', { name, exact: true });

test('number keys launch parts, V switches the view and ? lists every key', async ({ page }) => {
  const errors = captureErrors(page);
  await page.goto('/');
  await expect(page.locator('.tracks-grid')).toBeVisible();
  const names = await page.locator('.track-stage-name').allInnerTexts();
  expect(names.length).toBeGreaterThanOrEqual(2);
  const clock = page.locator('.clock-long');

  // 1 to 9 pick part N: its header takes the focus mark and the clock names it.
  await page.locator('body').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('2');
  await expect(page.locator('.track-stage.focus .track-stage-name')).toHaveText(names[1]);
  await expect(clock).toContainText(names[1]);
  await page.keyboard.press('1');
  await expect(page.locator('.track-stage.focus .track-stage-name')).toHaveText(names[0]);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.track-stage.focus .track-stage-name')).toHaveText(names[1]);
  // A number past the last part does nothing.
  await page.keyboard.press('9');
  await expect(page.locator('.track-stage.focus .track-stage-name')).toHaveText(names[1]);

  // V flips between TRACKS and SOUND.
  await page.keyboard.press('v');
  await expect(tab(page, 'SOUND')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.react-flow')).toBeVisible();
  await page.locator('.react-flow__pane').click({ position: { x: 10, y: 10 } });
  await page.keyboard.press('v');
  await expect(tab(page, 'TRACKS')).toHaveAttribute('aria-selected', 'true');

  // ? opens the list, Esc closes it, and keys are ignored while the list is open.
  await page.keyboard.press('Shift+Slash');
  const overlay = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(overlay).toBeVisible();
  await expect(overlay).toContainText('Ctrl + Z');
  await expect(overlay).toContainText('Delete');
  await page.keyboard.press('v');
  await expect(tab(page, 'TRACKS')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(overlay).toHaveCount(0);

  // The SET menu opens the same list.
  await page.locator('.set-menu-btn').click();
  await page.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click();
  await expect(overlay).toBeVisible();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('keys do nothing while typing a part name', async ({ page }) => {
  await page.goto('/');
  await page.locator('.track-stage-name').first().dblclick();
  const box = page.locator('.track-stage input');
  await expect(box).toBeFocused();
  await page.keyboard.type('v2');
  await expect(tab(page, 'TRACKS')).toHaveAttribute('aria-selected', 'true');
  await expect(box).toHaveValue(/v2$/);
  await page.keyboard.press('Escape');
});
