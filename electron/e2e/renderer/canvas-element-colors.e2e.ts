import { test, expect } from '@playwright/test';
import { waitForAppReady } from './helpers';

// Regression test: every atom label used to be drawn in one colour (first
// black on white discs, which also read poorly on the dark canvas), so only
// the glyph distinguished C from N from O. Heteroatom labels are now drawn
// in a theme-aware element colour directly on the canvas background.
test.describe('Canvas element colors', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForAppReady(page);
  });

  test('an Oxygen label is drawn in its element color, not plain white or black', async ({ page }) => {
    const canvas = page.getByTestId('molecule-canvas');
    const box = await canvas.boundingBox();
    if (!box) throw new Error('canvas not visible');
    const posN = { x: Math.round(box.width * 0.3), y: Math.round(box.height * 0.5) };
    // Placing a second, unrelated atom elsewhere first: the atom-tool's
    // own most-recently-placed atom stays visually highlighted (orange,
    // the selected-state override) rather than its element color, which
    // this test isn't about — sampling this second atom avoids that
    // entirely instead of fighting it via an explicit deselect.
    const posO = { x: Math.round(box.width * 0.7), y: Math.round(box.height * 0.5) };

    await canvas.focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.getByRole('button', { name: 'Nitrogen atom', exact: true }).click();
    await canvas.click({ position: posN });
    await page.getByRole('button', { name: 'Oxygen atom', exact: true }).click();
    await canvas.click({ position: posO });
    await expect(canvas).toHaveAttribute('aria-label', /2 atoms, 0 bonds/);

    // Scan the label's whole glyph box: the "O" outline is a thin ring, so
    // a fixed handful of points can miss it.
    const pixels = await page.evaluate(({ x, y }) => {
      const el = document.querySelector('[data-testid="molecule-canvas"]') as HTMLCanvasElement;
      const ctx = el.getContext('2d')!;
      const ratio = el.width / el.getBoundingClientRect().width;
      const { data } = ctx.getImageData(Math.round((x - 9) * ratio), Math.round((y - 9) * ratio), Math.round(18 * ratio), Math.round(18 * ratio));
      const out: Array<{ r: number; g: number; b: number }> = [];
      for (let i = 0; i < data.length; i += 4) out.push({ r: data[i], g: data[i + 1], b: data[i + 2] });
      return out;
    }, posO);

    // Oxygen's dark-theme label colour is #ff8a80: require glyph pixels
    // where red clearly dominates green and blue.
    const hasRedDominantPixel = pixels.some(
      (p) => p.r > p.g + 30 && p.r > p.b + 30
    );
    expect(hasRedDominantPixel).toBe(true);
  });
});
