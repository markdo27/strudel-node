import fs from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import { gunzipSync, strFromU8, unzipSync } from 'fflate';
import type { PatchDocument } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { STORAGE_KEY, encodePatchToHash } from '../../src/store/persistence';

function shortPatch(): PatchDocument {
  const doc = STARTER_RIGS[0].build();
  doc.meta.name = 'Đêm & <Techno> "909"';
  doc.stageOrder = ['main'];
  doc.nodes = doc.nodes.filter((node) => node.kind !== 'stage' || node.id === 'main');
  const main = doc.nodes.find((node) => node.kind === 'stage');
  if (main?.kind === 'stage') main.bars = 4;
  const ids = new Set(doc.nodes.map((node) => node.id));
  doc.edges = doc.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target));
  return doc;
}

async function seedPatch(page: Page, doc: PatchDocument): Promise<void> {
  await page.addInitScript(({ key, patch }) => localStorage.setItem(key, JSON.stringify(patch)), {
    key: STORAGE_KEY,
    patch: doc,
  });
}

function captureErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

// The first-run tour opens by itself; these flows assume a returning user.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('strudel-node:tour-done', '1'));
});

async function openScreen(page: Page, name: 'TRACKS' | 'SOUND') {
  await page.getByRole('tab', { name, exact: true }).click();
  await expect(page.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true');
}

/** The SET menu holds New empty song, the starter sets and Show the guide. */
async function openSetMenu(page: Page) {
  await page.locator('.set-menu-btn').click();
  const menu = page.getByRole('menu', { name: 'Set menu' });
  await expect(menu).toBeVisible();
  return menu;
}

async function openExport(page: Page) {
  await page.getByRole('button', { name: 'EXPORT', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Save, share and export' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('real live audio, deep controls, stage jumps and keyboard transport', async ({ page }) => {
  const errors = captureErrors(page);
  await page.addInitScript(() => {
    const scope = window as Window & { __studioAnalysers?: AnalyserNode[] };
    scope.__studioAnalysers = [];
    const createAnalyser = AudioContext.prototype.createAnalyser;
    AudioContext.prototype.createAnalyser = function () {
      const analyser = createAnalyser.call(this);
      scope.__studioAnalysers!.push(analyser);
      return analyser;
    };
  });
  await page.goto('/');
  const setMenu = await openSetMenu(page);
  await expect(setMenu.getByRole('menuitemradio', { checked: true })).toHaveText('Berlin Warehouse');
  await page.keyboard.press('Escape');
  await expect(setMenu).toHaveCount(0);
  await expect(page.locator('textarea')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('.orbit(');

  const key = page.getByRole('combobox', { name: 'Root note' });
  await key.focus();
  await key.press('ArrowDown');
  await expect(key).toBeFocused();

  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.getByRole('button', { name: 'STOP', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    // prepareAudioGraph creates the master analyser before the per-orbit analysers.
    const master = (window as Window & { __studioAnalysers?: AnalyserNode[] }).__studioAnalysers?.[0];
    if (!master) return 0;
    const samples = new Float32Array(master.fftSize);
    master.getFloatTimeDomainData(samples);
    return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
  }), { message: 'real master output should contain audio', timeout: 20_000 }).toBeGreaterThan(0.001);

  await openScreen(page, 'SOUND');
  const acid = page.locator('.react-flow__node[data-id="acid-main"]');
  await acid.getByRole('button', { name: 'Show every control' }).click();
  await expect(acid).toContainText('More controls');
  await acid.getByRole('button', { name: 'Vary: try a fresh take on this sound' }).click();
  await page.getByRole('button', { name: 'SONG', exact: true }).click();
  await openScreen(page, 'TRACKS');
  // Launch buttons keep the stored name; the clock shows the display name (decisions #6).
  for (const [stage, shown] of [['BUILD', 'Build'], ['MAIN', 'Main'], ['BREAK', 'Break']]) {
    const launch = page.getByRole('button', { name: `Launch ${stage}`, exact: true });
    await launch.focus();
    await launch.press('Enter');
    await expect.poll(() => page.locator('.clock').textContent()).toContain(shown);
  }
  await expect(page.getByRole('button', { name: 'SONG', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'LOOP', exact: true }).click();
  await expect(page.getByRole('button', { name: 'LOOP', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'STOP', exact: true }).click();
  await openScreen(page, 'SOUND');
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'STOP', exact: true })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'PLAY', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('empty canvas coaching, preset add, history and autosave', async ({ page }) => {
  const errors = captureErrors(page);
  await page.goto('/');
  const setMenu = await openSetMenu(page);
  await setMenu.getByRole('menuitemradio', { name: 'Empty Guided Canvas' }).click();
  // An empty canvas coaches the first sound. The one guide lives in the footer status line on
  // every view, SOUND included (decisions #3); the SOUND header keeps only part chips, ? and Fit.
  await openScreen(page, 'SOUND');
  await expect(page.locator('.sound-card')).toHaveCount(0);
  const guide = page.getByRole('status', { name: 'Smart guide' });
  await expect(guide).toHaveCount(1);
  await expect(page.locator('.status-line').getByRole('status', { name: 'Smart guide' })).toContainText(/kick/i);
  await page.locator('[data-action="guide-add"]').click();
  await expect(page.locator('.sound-card')).toHaveCount(1);
  await page.getByRole('tab', { name: 'Drums', exact: true }).click();
  await page.locator('[data-preset-id="hat-berlin-offbeat"] [data-action="add"]').click();
  await expect(page.locator('.sound-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.sound-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.sound-card')).toHaveCount(2);
  await expect.poll(() => page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw).nodes.filter((node: { kind: string }) => node.kind === 'sound').length : 0;
  }, STORAGE_KEY)).toBe(2);
  await page.reload();
  await expect(page.locator('.sound-card')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('share links restore the patch and invalid files preserve current work', async ({ page }) => {
  const doc = shortPatch();
  const encoded = encodePatchToHash(doc);
  if (!encoded.ok) throw new Error(encoded.reason);
  await page.goto(`/${encoded.hash}`);
  const setMenu = await openSetMenu(page);
  await expect(setMenu.getByRole('menuitemradio', { checked: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.track-stage')).toHaveCount(1);
  const dialog = await openExport(page);
  await dialog.getByLabel('Set file to open').setInputFiles({
    name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"schemaVersion":99}'),
  });
  await expect(dialog).toContainText(/not a Strudel Node set|could not be read/);
  await expect(page.locator('.track-stage')).toHaveCount(1);
  const malformed = structuredClone(doc);
  (malformed.nodes[0] as unknown as { params: unknown }).params = {};
  await dialog.getByLabel('Set file to open').setInputFiles({
    name: 'bad-controls.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(malformed)),
  });
  await expect(dialog.getByRole('alert')).toContainText('not a Strudel Node set');
  await expect(page.locator('.track-row-head')).toHaveCount(doc.nodes.filter((n) => n.kind === 'sound').length);
  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save as file', exact: true }).click();
  const download = await downloadPromise;
  const filepath = await download.path();
  expect(filepath).toBeTruthy();
  const saved = JSON.parse(await fs.readFile(filepath!, 'utf8')) as PatchDocument;
  expect(saved.meta.name).toBe(doc.meta.name);
  expect(saved.stageOrder).toEqual(['main']);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'EXPORT', exact: true })).toBeFocused();
});

test('real Ableton ZIP contains non-silent stems, MIDI, locators and valid ALS XML', async ({ page }) => {
  const errors = captureErrors(page);
  await page.addInitScript(() => {
    const scope = window as Window & { __studioAnalysers?: AnalyserNode[] };
    scope.__studioAnalysers = [];
    const createAnalyser = AudioContext.prototype.createAnalyser;
    AudioContext.prototype.createAnalyser = function () {
      const analyser = createAnalyser.call(this);
      scope.__studioAnalysers!.push(analyser);
      return analyser;
    };
  });
  await seedPatch(page, shortPatch());
  await page.goto('/');
  // Play live first to populate superdough's live AudioContext node pool before exporting.
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.getByRole('button', { name: 'STOP', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const master = (window as Window & { __studioAnalysers?: AnalyserNode[] }).__studioAnalysers?.[0];
    if (!master) return 0;
    const samples = new Float32Array(master.fftSize);
    master.getFloatTimeDomainData(samples);
    return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
  }), { message: 'live playback before export should produce audio', timeout: 20_000 }).toBeGreaterThan(0.001);

  const dialog = await openExport(page);
  await expect(dialog.getByLabel('Bake sidechain ducking into stems')).toBeChecked();
  await expect(dialog.getByLabel('Include Master Mix (-14 LUFS)')).toBeChecked();
  const downloaded = Promise.race([
    page.waitForEvent('download', { timeout: 80_000 }),
    dialog.getByRole('alert').waitFor().then(async () => { throw new Error(await dialog.getByRole('alert').innerText()); }),
  ]);
  await dialog.getByRole('button', { name: 'Export Ableton Live 12 Project (.zip)', exact: true }).click();
  const download = await downloaded;
  await download.saveAs(test.info().outputPath('ableton-project.zip'));
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  const filepath = await download.path();
  const entries = unzipSync(await fs.readFile(filepath!));
  const names = Object.keys(entries);
  const alsName = names.find((name) => name.endsWith('.als'));
  expect(alsName).toBeTruthy();
  const xml = strFromU8(gunzipSync(entries[alsName!]));
  expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true);
  expect(xml).toContain('MinorVersion="12.0_12049"');
  expect(xml).toContain('MAIN');
  expect(xml).not.toMatch(/G:\\|C:\\Users|NaN|undefined/);
  const xmlError = await page.evaluate((text) => new DOMParser().parseFromString(text, 'text/xml')
    .querySelector('parsererror')?.textContent ?? null, xml);
  expect(xmlError).toBeNull();
  const stems = names.filter((name) => /Samples\/.*\.wav$/.test(name));
  expect(stems.length).toBeGreaterThanOrEqual(4);
  for (const stem of stems) {
    const wav = entries[stem];
    expect(strFromU8(wav.subarray(0, 4))).toBe('RIFF');
    expect(wav.byteLength).toBeGreaterThan(44_100);
    expect(wav.subarray(44).some((byte) => byte !== 0)).toBe(true);
  }
  const midi = names.filter((name) => /MIDI\/.*\.mid$/.test(name));
  expect(midi.length).toBeGreaterThan(0);
  for (const name of midi) expect(strFromU8(entries[name].subarray(0, 4))).toBe('MThd');

  // Resume live playback after offline export to verify the live AudioContext recovers cleanly.
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.getByRole('button', { name: 'STOP', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const master = (window as Window & { __studioAnalysers?: AnalyserNode[] }).__studioAnalysers?.[0];
    if (!master) return 0;
    const samples = new Float32Array(master.fftSize);
    master.getFloatTimeDomainData(samples);
    return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
  }), { message: 'live playback after export should resume audio cleanly', timeout: 20_000 }).toBeGreaterThan(0.001);
  await page.getByRole('button', { name: 'STOP', exact: true }).click();
  expect(errors).toEqual([]);
});

test('offline rendering crosses eight-bar slices without silence at the join', async ({ page }) => {
  const doc = shortPatch();
  doc.meta.bpm = 240;
  doc.meta.name = 'Slice continuity';
  doc.stageOrder = ['main', 'second', 'third'];
  const stage = doc.nodes.find((node) => node.kind === 'stage')!;
  if (stage.kind !== 'stage') throw new Error('Missing stage');
  doc.nodes = [doc.nodes[0], stage, { ...stage, id: 'second', label: 'SECOND' }, { ...stage, id: 'third', label: 'THIRD' }, doc.nodes.find((node) => node.kind === 'master')!];
  doc.edges = doc.stageOrder.map((target, index) => ({ id: `slice-${index}`, source: doc.nodes[0].id, target }));
  await seedPatch(page, doc);
  await page.goto('/');
  const dialog = await openExport(page);
  await dialog.getByLabel('Include Master Mix (-14 LUFS)').uncheck();
  const downloaded = Promise.race([
    page.waitForEvent('download', { timeout: 80_000 }),
    dialog.getByRole('alert').waitFor().then(async () => { throw new Error(await dialog.getByRole('alert').innerText()); }),
  ]);
  await dialog.getByRole('button', { name: 'Export Ableton Live 12 Project (.zip)', exact: true }).click();
  const download = await downloaded;
  const entries = unzipSync(await fs.readFile((await download.path())!));
  const wav = entries[Object.keys(entries).find((name) => name.endsWith('.wav'))!];
  const frames = (wav.length - 44) / 4;
  expect(frames).toBe(12 * 44_100);
  const pcm = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  // The first kick of bar 9 is after the suspend/resume boundary.
  const samplesAfterJoin = Array.from({ length: 4410 }, (_, i) => Math.abs(pcm.getInt16(44 + (8 * 44_100 + i) * 4, true)));
  expect(Math.max(...samplesAfterJoin)).toBeGreaterThan(50);
});

test('narrow viewport notice contains keyboard focus and can be dismissed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const notice = page.getByRole('dialog', { name: 'Desktop recommended' });
  await expect(notice).toBeVisible();
  const proceed = notice.getByRole('button', { name: 'Continue anyway' });
  await expect(proceed).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(proceed).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(proceed).toBeFocused();
  await proceed.click();
  await expect(notice).not.toBeVisible();
});
