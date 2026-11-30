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

const tab = (page: Page, name: 'TRACKS' | 'SPLIT' | 'SOUND') => page.getByRole('tab', { name, exact: true });

/** Each starter set in the open SET menu: on screen, on top, and where the mouse would hit it. */
async function visibleSetItems(page: Page): Promise<{ name: string; x: number; y: number }[]> {
  return page.evaluate(() => {
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    return items.map((item) => {
      const box = item.getBoundingClientRect();
      const inside = box.top >= 0 && box.left >= 0 && box.bottom <= window.innerHeight && box.right <= window.innerWidth;
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const hit = document.elementFromPoint(x, y);
      const onTop = hit !== null && (hit === item || item.contains(hit));
      return { name: inside && onTop ? (item.textContent ?? '').trim() : '', x, y };
    });
  });
}

test('every SET item is on screen and a real mouse click picks it', async ({ page }) => {
  const errors = captureErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('.tracks-grid')).toBeVisible();
  const setName = page.locator('.set-menu-name');
  const before = await setName.innerText();

  await page.locator('.set-menu-btn').click();
  await expect(page.getByRole('menu')).toBeVisible();
  const items = await visibleSetItems(page);
  expect(items.length).toBeGreaterThanOrEqual(3);
  for (const item of items) expect(item.name, 'set item hidden or covered').not.toBe('');

  // Keyboard focus inside the menu must not scroll the top bar.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect(await page.locator('.transport').evaluate((bar) => bar.scrollLeft)).toBe(0);

  const target = items.find((item) => !item.name.includes(before)) ?? items[items.length - 1];
  await page.mouse.click(target.x, target.y);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(setName).not.toHaveText(before);
  const loaded = await setName.innerText();
  await expect(page.locator('.toast')).toContainText(`Loaded ${loaded}. Undo to go back`);

  const bar = await page.locator('.transport').evaluate((element) => ({
    scrollTop: element.scrollTop,
    top: element.getBoundingClientRect().top,
  }));
  expect(bar).toEqual({ scrollTop: 0, top: 0 });
  expect(await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0)).toBe(0);
  expect(errors).toEqual([]);
});

test('SPLIT shows SOUND and TRACKS side by side with a divider that remembers', async ({ page }) => {
  const errors = captureErrors(page);
  await page.goto('/');
  await expect(page.locator('.tracks-grid')).toBeVisible();

  const order = await page.getByRole('tab').allInnerTexts();
  expect(order.map((label) => label.trim()).slice(0, 3)).toEqual(['TRACKS', 'SPLIT', 'SOUND']);

  await page.locator('body').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('b');
  await expect(tab(page, 'SPLIT')).toHaveAttribute('aria-selected', 'true');
  const split = page.locator('.split-view');
  await expect(split.locator('.split-pane-sound .react-flow')).toBeVisible();
  await expect(split.locator('.split-pane-tracks .tracks-grid')).toBeVisible();
  await expect(page.locator('.part-strip-arrange')).toHaveCount(0);

  const divider = page.getByRole('separator', { name: 'Resize SOUND and TRACKS' });
  await expect(divider).toHaveAttribute('aria-valuenow', '50');
  await divider.focus();
  await page.keyboard.press('ArrowRight');
  const afterKey = Number(await divider.getAttribute('aria-valuenow'));
  expect(afterKey).toBeGreaterThan(50);

  // Drag the divider to the left: the SOUND pane narrows.
  const box = await divider.boundingBox();
  if (!box) throw new Error('divider has no box');
  const rowBox = await split.boundingBox();
  if (!rowBox) throw new Error('split view has no box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(rowBox.x + rowBox.width * 0.4, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  const afterDrag = Number(await divider.getAttribute('aria-valuenow'));
  expect(afterDrag).toBeGreaterThan(36);
  expect(afterDrag).toBeLessThan(44);
  const saved = await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.includes('split'))?.[1] ?? '');
  expect(Number(saved) * 100).toBeCloseTo(afterDrag, 0);

  // It survives a reload, and double-click puts it back to half and half.
  await page.reload();
  await expect(tab(page, 'SPLIT')).toHaveAttribute('aria-selected', 'true');
  await expect(divider).toBeVisible();
  expect(Number(await divider.getAttribute('aria-valuenow'))).toBeCloseTo(afterDrag, 0);
  await divider.dblclick();
  await expect(divider).toHaveAttribute('aria-valuenow', '50');

  // The tabs and B still reach the single views.
  await tab(page, 'SOUND').click();
  await expect(split).toHaveCount(0);
  await expect(page.locator('.react-flow')).toBeVisible();
  // ARRANGE IN TRACKS is gone from SOUND: the tabs already go there.
  await expect(page.locator('.part-strip-arrange')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Fit', exact: true })).toBeVisible();
  await page.locator('.react-flow__pane').click({ position: { x: 10, y: 10 } });
  await page.keyboard.press('b');
  await expect(split).toBeVisible();
  await page.keyboard.press('b');
  await expect(tab(page, 'SOUND')).toHaveAttribute('aria-selected', 'true');
  expect(errors).toEqual([]);
});

test('the CODE panel shows, copies and links the code, and edits never touch the nodes', async ({ page, context }) => {
  const errors = captureErrors(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await expect(page.locator('.tracks-grid')).toBeVisible();
  const codeButton = page.locator('.code-toggle');
  await expect(codeButton).toHaveAttribute('aria-pressed', 'false');

  await page.locator('body').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('c');
  const panel = page.getByRole('region', { name: 'Strudel code' });
  await expect(panel).toBeVisible();
  await expect(codeButton).toHaveAttribute('aria-pressed', 'true');
  const tabs = panel.getByRole('tab');
  await expect(tabs.first()).toHaveText(/^NOW: /);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.last()).toHaveText('FULL SONG');
  await expect(panel.locator('.code-view .tok-method').first()).toBeVisible();

  await panel.getByRole('button', { name: 'COPY' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  // A whole REPL program: the samples line, the tempo, then the readable code with its comments.
  expect(copied).toMatch(/^samples\(/u);
  expect(copied).toContain('setcps(');
  expect(copied).toMatch(/^\s*\/\/ /mu);
  expect(copied).not.toContain('_nodeId');
  const href = await panel.getByRole('link', { name: 'OPEN IN STRUDEL' }).getAttribute('href');
  expect(href).toMatch(/^https:\/\/strudel\.cc\/#[A-Za-z0-9%]+$/);

  // The full song is read only.
  await tabs.last().click();
  await expect(panel.locator('.code-note')).toContainText('Read only');
  await expect(panel.getByRole('button', { name: 'EDIT' })).toHaveCount(0);

  // EDIT on a part: the note says the nodes stay as they are, and a broken run says why.
  await tabs.nth(1).click();
  await panel.getByRole('button', { name: 'EDIT' }).click();
  const editor = panel.locator('textarea');
  await expect(editor).toBeVisible();
  await expect(panel.locator('.code-note')).toContainText('They never change the nodes');
  await editor.fill('');
  await panel.getByRole('button', { name: 'RUN' }).click();
  await expect(panel.locator('.code-error')).toContainText('Write a pattern first');
  await expect(page.locator('.code-toggle')).toHaveText('CODE');

  // Shut with the CLOSE button, open again with the top-bar button.
  await panel.getByRole('button', { name: 'CLOSE' }).click();
  await expect(panel).toHaveCount(0);
  await codeButton.click();
  await expect(panel).toBeVisible();

  // It docks under every view.
  for (const view of ['SOUND', 'SPLIT', 'TRACKS'] as const) {
    await tab(page, view).click();
    await expect(panel).toBeVisible();
  }

  // The top edge resizes it with the keyboard and remembers.
  const handle = page.getByRole('separator', { name: 'Resize the code panel' });
  const start = (await panel.boundingBox())?.height ?? 0;
  await handle.focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await panel.boundingBox())?.height ?? 0).toBeGreaterThan(start);
  await handle.dblclick();
  await expect.poll(async () => Math.round((await panel.boundingBox())?.height ?? 0)).toBe(260);
  expect(errors).toEqual([]);
});

test('custom code plays in place of a part until BACK TO NODES', async ({ page }) => {
  const errors = captureErrors(page);
  await page.goto('/');
  await expect(page.locator('.tracks-grid')).toBeVisible();
  const docBefore = await page.locator('.track-cell').count();

  await page.locator('body').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('Space');
  await expect(page.locator('.play-btn')).toHaveClass(/active/);
  await page.keyboard.press('c');
  const panel = page.getByRole('region', { name: 'Strudel code' });
  await panel.getByRole('button', { name: 'EDIT' }).click();
  const editor = panel.locator('textarea');

  // Two statements are not one pattern: the error shows and the nodes keep playing.
  await editor.fill('let a = 1; a');
  await editor.press('Control+Enter');
  await expect(panel.locator('.code-error')).toBeVisible();
  await expect(panel.getByRole('status')).toHaveCount(0);

  await editor.fill('s("t909_bd*4").gain(0.4)');
  await editor.press('Control+Enter');
  await expect(panel.locator('.code-error')).toHaveCount(0);
  await expect(panel.getByRole('status')).toContainText('CUSTOM CODE PLAYING');
  await expect(page.locator('.code-toggle')).toHaveText('CODE *');
  expect(await page.locator('.track-cell').count()).toBe(docBefore);

  await panel.getByRole('button', { name: 'BACK TO NODES' }).click();
  await expect(panel.getByRole('status')).toHaveCount(0);
  await expect(page.locator('.code-toggle')).toHaveText('CODE');
  await page.keyboard.press('Space');
  expect(errors).toEqual([]);
});

/** True when every card on the canvas sits inside the given canvas box. */
async function cardsInside(page: Page, area: { x: number; y: number; width: number; height: number }): Promise<boolean> {
  const boxes = await page.locator('.react-flow__node').evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    }),
  );
  // Readable framing fills the width and starts at the top; taller sets continue below the fold.
  return (
    boxes.length > 0 &&
    boxes.every((box) => box.left >= area.x - 1 && box.right <= area.x + area.width + 1) &&
    Math.min(...boxes.map((box) => box.top)) >= area.y - 1
  );
}

/** Card text stays at about 10-11px on screen when the canvas frames itself (READABLE_FIT_ZOOM). */
const READABLE_ZOOM = 0.89;

/** True when the element is fully inside the window. */
async function isInView(target: ReturnType<Page['locator']>): Promise<boolean> {
  const box = await target.boundingBox();
  const size = target.page().viewportSize();
  return !!box && !!size && box.y >= 0 && box.y + box.height <= size.height && box.x >= 0 && box.x + box.width <= size.width;
}

/** The zoom React Flow applied to the cards, read from the viewport transform. */
async function canvasZoom(page: Page): Promise<number> {
  return page.locator('.react-flow__viewport').evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a);
}

test('SOUND frames the cards at a readable size, master a scroll away, and the credit line covers nothing', async ({ page }) => {
  const errors = captureErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await tab(page, 'SOUND').click();
  await expect(page.locator('.react-flow__node-sound').first()).toBeVisible();
  await expect.poll(() => canvasZoom(page)).toBeGreaterThanOrEqual(READABLE_ZOOM);
  const flow = page.locator('.react-flow');
  const area = await flow.boundingBox();
  if (!area) throw new Error('canvas is not on screen');
  await expect.poll(() => cardsInside(page, area)).toBe(true);
  const master = page.locator('.react-flow__node .master-card');
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  for (let step = 0; step < 4 && !(await isInView(master)); step += 1) await page.mouse.wheel(0, 300);
  await expect(master).toBeInViewport({ ratio: 0.99 });

  // Fit frames everything again after a pan; zooming out by hand still goes further.
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.mouse.wheel(0, 600);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect.poll(() => cardsInside(page, area)).toBe(true);
  const fitted = await canvasZoom(page);
  expect(fitted).toBeGreaterThanOrEqual(READABLE_ZOOM);
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.keyboard.down('Control');
  for (let step = 0; step < 6; step += 1) await page.mouse.wheel(0, 400);
  await page.keyboard.up('Control');
  await expect.poll(() => canvasZoom(page)).toBeLessThan(fitted - 0.05);

  // The Strudel credit and source link (AGPL) sit on their own line under the canvas.
  const footer = page.locator('.studio-footer');
  await expect(footer.getByRole('link', { name: 'Strudel' })).toBeVisible();
  await expect(footer.getByRole('link', { name: 'Source code' })).toBeVisible();
  await expect(footer.getByRole('link', { name: 'React Flow' })).toBeVisible();
  const line = await footer.boundingBox();
  if (!line) throw new Error('credit line is not on screen');
  expect(line.y).toBeGreaterThanOrEqual(area.y + area.height - 1);
  await expect(page.locator('.react-flow__attribution')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('SPLIT keeps sound names readable and part chips on one line', async ({ page }) => {
  const errors = captureErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await tab(page, 'SPLIT').click();
  const pane = page.locator('.split-pane-tracks');
  await expect(pane.locator('.track-row-label').first()).toBeVisible();

  // A name of up to 14 letters shows in full in the half-width TRACKS pane.
  const clipped = await pane.locator('.track-row-label').evaluateAll((labels) =>
    labels
      .filter((label) => (label.textContent ?? '').trim().length <= 14)
      .filter((label) => label.scrollWidth > label.clientWidth + 1)
      .map((label) => label.textContent),
  );
  expect(clipped).toEqual([]);

  // Every part chip in the SOUND half keeps its name on one line.
  const chips = page.locator('.split-pane-sound .part-chip');
  await expect(chips.first()).toBeVisible();
  const heights = await chips.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height));
  const first = heights[0];
  for (const height of heights) expect(Math.abs(height - first)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});
