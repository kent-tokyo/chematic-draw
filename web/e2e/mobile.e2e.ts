import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('touch workflow displays, edits and saves a structure', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  const viewer = page.getByTestId('browser-viewer');
  await viewer.getByLabel('SMILES', { exact: true }).fill('CCO');
  await viewer.getByRole('button', { name: 'Show structure' }).tap();
  await expect(viewer.locator('.browser-viewer-preview svg')).toBeVisible();
  await viewer.getByRole('button', { name: 'Edit structure' }).tap();
  await expect(viewer).toBeHidden();
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  await page.getByRole('button', { name: 'Carbon atom' }).tap();
  const canvas = page.getByTestId('molecule-canvas');
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  await canvas.tap({ position: { x: bounds!.width - 40, y: bounds!.height - 80 } });
  await expect(page.getByTestId('toolbar-summary')).toContainText('4a • 2b');
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-save').tap();
  const path = await (await downloadPromise).path();
  expect(path).not.toBeNull();
  const session = JSON.parse(await readFile(path!, 'utf8'));
  expect(session.session.document.molecule.atoms).toHaveLength(4);
  await page.getByTestId('browser-new').tap();
  await expect(page.getByTestId('toolbar-summary')).toContainText('0a • 0b');
  await page.getByRole('group', { name: 'Browser document actions' }).locator('input[type="file"]').setInputFiles({
    name: 'mobile.schematic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(session)),
  });
  await expect(page.getByTestId('toolbar-summary')).toContainText('4a • 2b');
  await page.locator('.browser-export-menu summary').tap();
  const molDownload = page.waitForEvent('download');
  await page.getByTestId('browser-export-mol').tap();
  expect((await molDownload).suggestedFilename()).toBe('chematic-structure.mol');
});
