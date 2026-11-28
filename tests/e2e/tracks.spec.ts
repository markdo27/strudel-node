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

test('TRACKS arranges the song, SOUND shapes it, and both stay in step', async ({ page }) => {
  const errors = captureErrors(page);
  await page.goto('/');
  const tracksTab = page.getByRole('tab', { name: 'TRACKS', exact: true });
  const soundTab = page.getByRole('tab', { name: 'SOUND', exact: true });
  await expect(tracksTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.tracks-grid')).toBeVisible();
  await expect(page.locator('.react-flow')).toHaveCount(0);

  // A cell click switches a sound in or out of a part, and UNDO puts it back.
  const cell = page.locator('.track-cell').first();
  const toggle = cell.locator('.track-cell-toggle');
  const wasOn = (await toggle.getAttribute('aria-pressed')) === 'true';
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', String(!wasOn));
  await page.getByRole('button', { name: 'UNDO', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-pressed', String(wasOn));

  // The version menu opens on a sound that has an FX version and closes with Escape.
  const more = page.locator('.track-cell-more').first();
  if (await more.count()) {
    await more.click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.getByRole('menuitemcheckbox').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitemcheckbox').nth(1)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(more).toBeFocused();
  }

  // Arrow keys move between the two screen tabs.
  await tracksTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(soundTab).toBeFocused();
  await expect(soundTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(tracksTab).toHaveAttribute('aria-selected', 'true');

  // A row name opens SOUND on that card.
  const firstRow = page.locator('.track-row-name').first();
  const name = (await firstRow.locator('.track-row-label').textContent())?.trim() ?? '';
  await firstRow.click();
  await expect(soundTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.react-flow__node-sound').first()).toBeVisible();
  await expect(page.locator('.react-flow__node', { hasText: name }).first()).toBeInViewport();

  // The part strip picks which part plays, and ARRANGE goes back to TRACKS.
  const chips = page.locator('.part-chip');
  await expect(chips.first()).toBeVisible();
  await chips.nth(1).click();
  await expect(chips.nth(1)).toHaveClass(/\bon\b/);
  await page.locator('.part-strip-arrange').click();
  await expect(tracksTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.track-stage.focus')).toHaveCount(1);

  // The screen survives a reload.
  await soundTab.click();
  await page.reload();
  await expect(soundTab).toHaveAttribute('aria-selected', 'true');
  expect(errors).toEqual([]);
});
