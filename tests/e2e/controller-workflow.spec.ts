import { test, expect, type Page } from '@playwright/test';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { STORAGE_KEY } from '../../src/store/persistence';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('strudel-node:tour-done', '1'));
});

async function rowNames(page: Page) {
  return page.locator('.track-row-label').allTextContents();
}

test('track order can be dragged, undone, redone and restored after reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.track-row[data-track-id]').first()).toBeVisible();
  const before = await rowNames(page);
  expect(before.length).toBeGreaterThan(2);
  const rows = page.locator('.track-row[data-track-id]');
  await rows.first().locator('[draggable="true"]').dragTo(rows.nth(2));
  await expect.poll(() => rowNames(page)).not.toEqual(before);
  const after = await rowNames(page);
  expect([...after].sort()).toEqual([...before].sort());
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => rowNames(page)).toEqual(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(() => rowNames(page)).toEqual(after);
  await expect.poll(() => page.evaluate((key) => {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    return Array.isArray(saved.trackOrder) ? saved.trackOrder.length : 0;
  }, STORAGE_KEY)).toBe(after.length);
  await page.reload();
  await expect.poll(() => rowNames(page)).toEqual(after);
});

test('per-track PCM meters respond to gain, mute and stop during real audio', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const doc = STARTER_RIGS[0].build();
  doc.meta.autoSidechain = false;
  doc.transport.activeStageId = 'main';
  doc.transport.playMode = 'loop';
  doc.stageOrder = ['main'];
  doc.nodes = doc.nodes.filter((node) => node.kind === 'master' || node.id === 'main' || node.id === 'bass-main');
  const bass = doc.nodes.find((node) => node.id === 'bass-main');
  if (!bass || bass.kind !== 'sound') throw new Error('bass fixture missing');
  bass.level = 0;
  doc.edges = [
    { id: 'bass-main-stage', source: bass.id, target: 'main' },
    ...doc.edges.filter((edge) => edge.source === 'main'),
  ];
  await page.addInitScript(({ key, patch }) => localStorage.setItem(key, JSON.stringify(patch)), { key: STORAGE_KEY, patch: doc });
  await page.goto('/');
  const row = page.locator('.track-row[data-track-id]').first();
  const meter = row.locator('.level-meter-bar');
  const level = row.locator('.level-input');
  const readMeter = () => meter.evaluate((el) => Number((el as HTMLElement).style.getPropertyValue('--meter')));
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect.poll(readMeter, { timeout: 20_000 }).toBeGreaterThan(0.2);
  await level.focus();
  await level.press('Home');
  await expect(level).toHaveValue('-24');
  await expect.poll(readMeter).toBeLessThan(0.5);
  await level.press('End');
  await expect(level).toHaveValue('6');
  await expect.poll(readMeter).toBeGreaterThan(0.5);
  await row.locator('.track-row-tools button').first().click();
  await expect.poll(readMeter).toBe(0);
  await row.locator('.track-row-tools button').first().click();
  await expect.poll(readMeter).toBeGreaterThan(0.5);
  await page.getByRole('button', { name: 'STOP', exact: true }).click();
  await expect.poll(readMeter).toBe(0);
  expect(errors).toEqual([]);
});

test('SPLIT keeps the row grip, name, fader and tools inside the same compact header', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'SPLIT', exact: true }).click();
  const header = page.locator('.track-row[data-track-id] .track-row-head').first();
  await expect(header).toBeVisible();
  const bounds = await header.boundingBox();
  if (!bounds) throw new Error('compact track header is missing');
  for (const selector of ['.track-order-handle', '.track-row-name', '.level-fader', '.track-row-tools']) {
    const box = await header.locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} is missing`);
    expect(box.y).toBeGreaterThanOrEqual(bounds.y);
    expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height + 1);
  }
  const grip = header.locator('.track-order-handle');
  const before = await rowNames(page);
  await grip.focus();
  await grip.press('ArrowDown');
  const expected = [...before];
  [expected[0], expected[1]] = [expected[1], expected[0]];
  await expect.poll(() => rowNames(page)).toEqual(expected);
  await expect(page.locator('.track-row[data-track-id]').nth(1).locator('.track-order-handle')).toBeFocused();
  await page.screenshot({ path: test.info().outputPath('split-track-order.png'), fullPage: true });
});
