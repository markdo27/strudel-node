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

  // A cell click switches a sound in or out of a part, and Undo puts it back.
  const cell = page.locator('.track-cell').first();
  const toggle = cell.locator('.track-cell-toggle');
  const wasOn = (await toggle.getAttribute('aria-pressed')) === 'true';
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', String(!wasOn));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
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

  // Arrow keys move along the screen tabs: TRACKS, SPLIT, SOUND.
  const splitTab = page.getByRole('tab', { name: 'SPLIT', exact: true });
  await tracksTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(splitTab).toBeFocused();
  await expect(splitTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(soundTab).toBeFocused();
  await expect(soundTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(tracksTab).toHaveAttribute('aria-selected', 'true');

  // A row name opens SOUND on that card.
  const firstRow = page.locator('.track-row-name').first();
  const name = (await firstRow.locator('.track-row-label').textContent())?.trim() ?? '';
  await firstRow.click();
  await expect(soundTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.react-flow__node-sound').first()).toBeVisible();
  await expect(page.locator('.react-flow__node', { hasText: name }).first()).toBeInViewport();

  // The part strip picks which part plays, and the TRACKS tab goes back to the grid.
  const chips = page.locator('.part-chip');
  await expect(chips.first()).toBeVisible();
  await chips.nth(1).click();
  await expect(chips.nth(1)).toHaveClass(/\bon\b/);
  await expect(page.locator('.part-strip-arrange')).toHaveCount(0);
  await tracksTab.click();
  await expect(tracksTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.track-stage.focus')).toHaveCount(1);

  // The screen survives a reload.
  await soundTab.click();
  await page.reload();
  await expect(soundTab).toHaveAttribute('aria-selected', 'true');
  expect(errors).toEqual([]);
});

test('the playhead stays inside the part that is playing', async ({ page }) => {
  const errors = captureErrors(page);
  await page.goto('/');
  await expect(page.locator('.tracks-grid')).toBeVisible();
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.getByRole('button', { name: 'STOP', exact: true })).toBeVisible();

  const playhead = page.locator('.track-playhead');
  // Launch buttons keep the stored name; headers and the clock show the display name (decisions #6).
  for (const [stage, shown] of [['MAIN', 'Main'], ['BUILD', 'Build'], ['BREAK', 'Break']]) {
    const launch = page.getByRole('button', { name: `Launch ${stage}`, exact: true });
    await launch.click();
    await expect.poll(() => page.locator('.clock').textContent(), { timeout: 20_000 }).toContain(shown);
    await expect(playhead).toBeVisible();
    const header = stageHeader(page, shown);
    await expect.poll(async () => {
      const head = await header.boundingBox();
      const box = await playhead.boundingBox();
      if (!head || !box) return false;
      return box.x >= head.x - 1 && box.x + box.width <= head.x + head.width + 1;
    }, { message: `playhead should sit inside ${stage}` }).toBe(true);
    const line = await playhead.locator('.track-playhead-line').boundingBox();
    const head = await header.boundingBox();
    if (!line || !head) throw new Error('playhead line is not on screen');
    expect(line.x).toBeGreaterThanOrEqual(head.x - 1);
    expect(line.x).toBeLessThanOrEqual(head.x + head.width + 1);
  }
  await page.getByRole('button', { name: 'STOP', exact: true }).click();
  expect(errors).toEqual([]);
});

/** The header of one part, matched by its exact shown name (Build, not Build 2). */
const stageHeader = (page: Page, stage: string) =>
  page.locator('.track-stage', { has: page.locator('.track-stage-name', { hasText: new RegExp(`^${stage}$`) }) });

test('a short 8-bar part launches from its header, even with the mouse over it', async ({ page }) => {
  const errors = captureErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('.tracks-grid')).toBeVisible();
  const header = stageHeader(page, 'Build');
  const bars = header.locator('select.track-bars');
  await expect(bars).toHaveValue('8');

  // At rest every part shows its whole name, short parts included.
  const clippedNames = await page.locator('.track-stage-name').evaluateAll((names) =>
    names.filter((name) => name.scrollWidth > name.clientWidth + 1).map((name) => name.textContent),
  );
  expect(clippedNames).toEqual([]);

  // Hovering shows the part tools; the name must stay wide enough to hit with a real mouse.
  await header.hover();
  const launch = page.getByRole('button', { name: 'Launch BUILD', exact: true });
  const box = await launch.boundingBox();
  if (!box) throw new Error('Launch BUILD is not on screen');
  expect(box.width).toBeGreaterThanOrEqual(36);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(header).toHaveClass(/\bfocus\b/);
  await expect(page.locator('.clock')).toContainText('Build');

  // The bars select next to it still opens and takes a value.
  await expect(bars).toBeVisible();
  const barsBox = await bars.boundingBox();
  expect(barsBox?.width ?? 0).toBeGreaterThanOrEqual(28);
  await bars.selectOption('16');
  await expect(bars).toHaveValue('16');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(bars).toHaveValue('8');

  // The tools sit in one small menu: open it, move the part later, then Undo.
  const order = () => page.locator('.track-stage-name').allInnerTexts();
  const before = await order();
  await header.hover();
  await header.getByRole('button', { name: 'More for BUILD: duplicate, move or remove it', exact: true }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await page.getByRole('menuitem', { name: 'Move later' }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  const moved = await order();
  expect(moved).not.toEqual(before);
  expect(moved.indexOf('Build')).toBe(before.indexOf('Build') + 1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(order).toEqual(before);
  expect(errors).toEqual([]);
});
