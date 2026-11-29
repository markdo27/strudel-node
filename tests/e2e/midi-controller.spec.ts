import { test, expect, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('strudel-node:tour-done', '1'));
});

async function mockMidi(page: Page) {
  await page.addInitScript(() => {
    const scope = window as unknown as {
      midiRequests: number;
      midiInput: EventTarget & { id: string; name: string; state: string; close: () => Promise<void> };
      midiCloses: number;
      midiAccess: EventTarget & { inputs: Map<string, unknown> };
      sendMidi: (data: number[]) => void;
      plugMidi: (connected: boolean) => void;
    };
    scope.midiRequests = 0;
    scope.midiCloses = 0;
    scope.midiInput = Object.assign(new EventTarget(), {
      id: 'test-controller', name: 'Studio controller', state: 'connected',
      close: async () => { scope.midiCloses += 1; },
    });
    scope.midiAccess = Object.assign(new EventTarget(), { inputs: new Map([['test-controller', scope.midiInput]]) });
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async (options: { sysex: boolean }) => {
      if (options.sysex !== false) throw new Error('SysEx should not be requested');
      scope.midiRequests += 1;
      return scope.midiAccess;
    } });
    scope.sendMidi = (data) => {
      const event = new Event('midimessage');
      Object.defineProperty(event, 'data', { value: new Uint8Array(data) });
      scope.midiInput.dispatchEvent(event);
    };
    scope.plugMidi = (connected) => {
      scope.midiInput.state = connected ? 'connected' : 'disconnected';
      scope.midiAccess.dispatchEvent(new Event('statechange'));
    };
  });
}

const send = (page: Page, data: number[]) => page.evaluate((bytes) => {
  (window as unknown as { sendMidi: (data: number[]) => void }).sendMidi(bytes);
}, data);

test('MIDI learn controls the chosen track, survives panel close and reload, and releases the input', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await mockMidi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'MIDI', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'MIDI controllers' });
  await expect(panel).toBeVisible();
  // Setup help is part of the dialog's focus cycle, even while the details are closed.
  const help = panel.locator('summary');
  await panel.getByRole('button', { name: 'Connect MIDI', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(help).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel.locator('details')).toHaveAttribute('open', '');
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Close MIDI controllers' })).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { midiRequests: number }).midiRequests)).toBe(0);
  await panel.getByRole('button', { name: 'Connect MIDI', exact: true }).click();
  await expect(panel.getByRole('combobox', { name: 'MIDI input' })).toHaveValue('test-controller');
  const row = page.locator('.track-row[data-track-id]').first();
  const id = await row.getAttribute('data-track-id');
  const level = row.locator('.level-input');
  await panel.getByRole('combobox', { name: 'Learn target' }).selectOption(`level:${id}`);
  await panel.getByRole('button', { name: 'LEARN', exact: true }).click();
  await send(page, [0xb0, 7, 100]);
  await expect(panel).toContainText('CC 7');
  await page.getByRole('button', { name: 'Close MIDI controllers' }).click();
  await send(page, [0xb0, 7, 0]);
  await expect(level).toHaveValue('-24');
  await send(page, [0xb0, 7, 127]);
  await expect(level).toHaveValue('6');

  await page.getByRole('button', { name: /MIDI/, exact: false }).first().click();
  await panel.getByRole('combobox', { name: 'Learn target' }).selectOption(`mute:${id}`);
  await panel.getByRole('button', { name: 'LEARN', exact: true }).click();
  await send(page, [0x90, 36, 100]);
  const mute = row.locator('.track-row-tools button').first();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await send(page, [0x90, 36, 0]);
  await send(page, [0x90, 36, 100]);
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await send(page, [0x90, 36, 100]);
  await expect(mute).toHaveAttribute('aria-pressed', 'true');

  await panel.getByRole('combobox', { name: 'Learn target' }).selectOption('param:acid-main:tone');
  await panel.getByRole('button', { name: 'LEARN', exact: true }).click();
  await send(page, [0xb0, 74, 64]);
  await send(page, [0xb0, 74, 127]);
  await expect.poll(() => page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem('strudel-node-studio:patch:v1') ?? '{}');
    return doc.nodes?.find((node: { id: string }) => node.id === 'acid-main')?.params.tone;
  })).toBe(1);

  await panel.getByRole('combobox', { name: 'Learn target' }).selectOption('stage:build');
  await panel.getByRole('button', { name: 'LEARN', exact: true }).click();
  await send(page, [0x90, 40, 100]);
  await send(page, [0x90, 40, 0]);
  await send(page, [0x90, 40, 100]);
  await expect(page.locator('.clock')).toContainText('BUILD');

  await page.evaluate(() => (window as unknown as { plugMidi: (value: boolean) => void }).plugMidi(false));
  await expect(panel).toContainText('No MIDI inputs connected');
  await send(page, [0xb0, 7, 0]);
  await expect(level).toHaveValue('6');
  await page.evaluate(() => (window as unknown as { plugMidi: (value: boolean) => void }).plugMidi(true));
  await send(page, [0xb0, 7, 0]);
  await expect(level).toHaveValue('-24');
  await panel.getByRole('button', { name: 'Disconnect MIDI', exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { midiCloses: number }).midiCloses)).toBeGreaterThan(0);
  await send(page, [0xb0, 7, 127]);
  await expect(level).toHaveValue('-24');
  await page.reload();
  await page.getByRole('button', { name: 'MIDI', exact: true }).click();
  await expect(panel).toContainText('CC 7');
  await panel.getByRole('button', { name: 'Connect MIDI', exact: true }).click();
  await send(page, [0xb0, 7, 127]);
  await expect(page.locator('.track-row[data-track-id]').first().locator('.level-input')).toHaveValue('6');
  await page.screenshot({ path: test.info().outputPath('midi-panel.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.midi-button')).toBeFocused();
  expect(errors).toEqual([]);
});

test('MIDI unavailable and permission denial keep the studio usable', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: undefined }));
  await page.goto('/');
  await page.getByRole('button', { name: 'MIDI', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'MIDI controllers' });
  await expect(panel).toContainText('Web MIDI is unavailable');
  await expect(panel.getByRole('button', { name: 'Connect MIDI', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.addInitScript(() => Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) }));
  await page.reload();
  await page.getByRole('button', { name: 'MIDI', exact: true }).click();
  await panel.getByRole('button', { name: 'Connect MIDI', exact: true }).click();
  await expect(panel).toContainText('MIDI access was denied');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tracks-grid')).toBeVisible();
});
