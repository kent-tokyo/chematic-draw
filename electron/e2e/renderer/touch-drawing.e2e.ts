import { expect, test } from '@playwright/test';
import { waitForAppReady } from './helpers';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('touch draws a ring and a bond between two atoms', async ({ page, context }) => {
  await page.goto('/');
  await waitForAppReady(page);
  const canvas = page.getByTestId('molecule-canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas is not visible');
  await page.getByRole('button', { name: 'Six-membered ring', exact: true }).tap();
  await page.touchscreen.tap(box.x + 100, box.y + 250);
  await expect(canvas).toHaveAttribute('aria-label', /12 atoms, 12 bonds/);
  await page.getByRole('button', { name: 'Carbon atom' }).tap();
  await page.touchscreen.tap(box.x + 160, box.y + 450);
  await page.touchscreen.tap(box.x + 210, box.y + 450);
  await expect(canvas).toHaveAttribute('aria-label', /14 atoms, 12 bonds/);
  await page.getByRole('button', { name: 'Single bond' }).tap();
  const session = await context.newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 160, y: box.y + 450 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + 210, y: box.y + 450 }] });
  // Pause at the target so Chromium ends the emulated drag without a fling
  // that can swallow the following tap.
  await page.waitForTimeout(250);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(canvas).toHaveAttribute('aria-label', /14 atoms, 13 bonds/);
  await page.getByTestId('undo-button').tap();
  await expect(canvas).toHaveAttribute('aria-label', /14 atoms, 12 bonds/);
});
