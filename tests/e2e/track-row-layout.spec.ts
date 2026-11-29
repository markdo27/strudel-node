import { test, expect } from '@playwright/test';

test('track handles stay beside compact names and faders without making a third row', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('strudel-node:tour-done', '1'));
  await page.goto('/');
  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const screen of ['TRACKS', 'SPLIT']) {
      await page.getByRole('tab', { name: screen, exact: true }).click();
      await expect(page.locator('.track-row-head').first()).toBeVisible();
      const failures = await page.locator('.track-row-head').evaluateAll((headers) => headers.flatMap((header) => {
        const box = header.getBoundingClientRect();
        const children = [...header.children].map((child) => ({ className: child.className, box: child.getBoundingClientRect() }));
        const errors: string[] = [];
        if (box.height > 50) errors.push(`row grew to ${box.height}px`);
        for (const child of children) {
          if (child.box.top < box.top - 1 || child.box.bottom > box.bottom + 1 || child.box.left < box.left - 1 || child.box.right > box.right + 1) {
            errors.push(`${child.className} exceeds its row header`);
          }
        }
        const grip = children.find((child) => child.className.includes('track-order-handle'))?.box;
        const name = children.find((child) => child.className.includes('track-row-name'))?.box;
        if (!grip || !name || grip.right > name.left + 1) errors.push('grip overlaps the name or is missing');
        const fader = children.find((child) => child.className.includes('level-fader'))?.box;
        const tools = children.find((child) => child.className.includes('track-row-tools'))?.box;
        if (fader && tools && fader.right > tools.left + 1) errors.push('fader overlaps mute/solo');
        return errors.map((error) => `${header.textContent}: ${error}`);
      }));
      expect(failures, `${screen} at ${width}px`).toEqual([]);
    }
  }
});
