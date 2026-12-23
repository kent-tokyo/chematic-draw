import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('site root opens the browser viewer', async ({ page }) => {
  await page.goto('/chematic-draw/');
  await expect(page).toHaveTitle('chematic-draw');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  const viewer = page.getByTestId('browser-viewer');
  await viewer.getByLabel('SMILES', { exact: true }).fill('CCO');
  await viewer.getByRole('button', { name: 'Show structure' }).click();
  await expect(viewer.locator('.browser-viewer-preview svg')).toBeVisible();
});

test('local structure operations make no external requests', async ({ page }) => {
  const externalRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== 'http://127.0.0.1:4174') {
      externalRequests.push(url.origin);
    }
  });
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  const viewer = page.getByTestId('browser-viewer');
  await viewer.getByLabel('SMILES', { exact: true }).fill('CCO');
  await viewer.getByRole('button', { name: 'Show structure' }).click();
  await expect(viewer.getByRole('button', { name: 'MOL', exact: true })).toBeEnabled();
  const exported = page.waitForEvent('download');
  await viewer.getByRole('button', { name: 'MOL', exact: true }).click();
  const exportedPath = await (await exported).path();
  expect(exportedPath).not.toBeNull();
  await viewer.locator('input[type="file"]').setInputFiles({
    name: 'local.mol', mimeType: 'chemical/x-mdl-molfile', buffer: await readFile(exportedPath!),
  });
  await expect(viewer.getByRole('button', { name: 'Edit structure' })).toBeEnabled();
  await viewer.getByRole('button', { name: 'Edit structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  await page.waitForTimeout(500);
  expect(externalRequests).toEqual([]);
});

test('viewer shows which SDF record was selected', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  const viewer = page.getByTestId('browser-viewer');
  const first = await readFile(new URL('./fixtures/stereo/cholesterol.v2000.mol', import.meta.url), 'utf8');
  const second = await readFile(new URL('./fixtures/stereo/paclitaxel.v2000.mol', import.meta.url), 'utf8');
  page.on('dialog', (dialog) => void dialog.accept(dialog.type() === 'prompt' ? '2' : undefined));
  await viewer.locator('input[type="file"]').setInputFiles({
    name: 'two.sdf', mimeType: 'chemical/x-mdl-sdfile', buffer: Buffer.from(`${first}\n$$$$\n${second}\n$$$$\n`),
  });
  await expect(viewer.getByRole('status')).toHaveText('Showing record 2 of 2');
  await viewer.getByRole('button', { name: 'Edit structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('62a • 68b');
});

test('viewer preserves isotope data in MOL without a loss warning', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  const viewer = page.getByTestId('browser-viewer');
  await viewer.getByLabel('SMILES', { exact: true }).fill('[13CH4]');
  await viewer.getByRole('button', { name: 'Show structure' }).click();
  await expect(viewer.getByRole('button', { name: 'MOL', exact: true })).toBeEnabled();
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => { dialogs.push(dialog.message()); await dialog.dismiss(); });
  const download = page.waitForEvent('download');
  await viewer.getByRole('button', { name: 'MOL', exact: true }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe('structure.mol');
  const path = await saved.path();
  expect(path).not.toBeNull();
  expect(await readFile(path!, 'utf8')).toMatch(/M  ISO\s+1\s+1\s+13/);
  expect(dialogs).toEqual([]);
});

test('viewer converts to MOL V3000 and SDF and warns about CML losses', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  const viewer = page.getByTestId('browser-viewer');
  await viewer.getByLabel('SMILES', { exact: true }).fill('[13CH3:5][C@H](F)Cl');
  await viewer.getByRole('button', { name: 'Show structure' }).click();
  await expect(viewer.getByRole('button', { name: 'MOL V3000' })).toBeEnabled();
  for (const [button, expectedName, marker] of [
    ['MOL V3000', 'structure-v3000.mol', 'V3000'],
    ['SDF', 'structure.sdf', '$$$$'],
  ]) {
    const download = page.waitForEvent('download');
    await viewer.getByRole('button', { name: button, exact: true }).click();
    const result = await download;
    expect(result.suggestedFilename()).toBe(expectedName);
    const path = await result.path();
    expect(path).not.toBeNull();
    const text = await readFile(path!, 'utf8');
    expect(text).toContain(marker);
    await viewer.locator('input[type="file"]').setInputFiles({ name: expectedName, mimeType: 'text/plain', buffer: Buffer.from(text) });
    const smilesDownload = page.waitForEvent('download');
    page.once('dialog', (dialog) => void dialog.accept());
    await viewer.getByRole('button', { name: 'SMILES', exact: true }).click();
    const smilesPath = await (await smilesDownload).path();
    expect(smilesPath).not.toBeNull();
    expect(await readFile(smilesPath!, 'utf8')).toContain('13CH3:5');
    expect(await readFile(smilesPath!, 'utf8')).toContain('@');
  }
  const cmlDownload = page.waitForEvent('download');
  page.once('dialog', async (dialog) => {
    expect(dialog.message()).toContain('Stereochemistry is not preserved');
    expect(dialog.message()).toContain('Atom mapping numbers are not preserved');
    await dialog.accept();
  });
  await viewer.getByRole('button', { name: 'CML', exact: true }).click();
  const cmlPath = await (await cmlDownload).path();
  expect(cmlPath).not.toBeNull();
  expect(await readFile(cmlPath!, 'utf8')).toContain('<molecule');
});

test('SMILES export warns before losing a generic query label', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  const viewer = page.getByTestId('browser-viewer');
  const cdxml = await readFile(new URL('../src/__tests__/fixtures/chemdraw-cdxml/qatom_MH.cdxml', import.meta.url));
  page.once('dialog', (dialog) => void dialog.accept());
  await viewer.locator('input[type="file"]').setInputFiles({ name: 'query.cdxml', mimeType: 'application/xml', buffer: cdxml });
  await expect(viewer.getByRole('button', { name: 'SMILES', exact: true })).toBeEnabled();
  let warning = '';
  page.once('dialog', async (dialog) => { warning = dialog.message(); await dialog.dismiss(); });
  await viewer.getByRole('button', { name: 'SMILES', exact: true }).click();
  expect(warning).toContain('generic query labels are lost');
  page.once('dialog', (dialog) => void dialog.accept());
  const download = page.waitForEvent('download');
  await viewer.getByRole('button', { name: 'SMILES', exact: true }).click();
  const path = await (await download).path();
  expect(path).not.toBeNull();
  expect(await readFile(path!, 'utf8')).toContain('[*]');
});

test('viewer warns before importing CDXML document content', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  const viewer = page.getByTestId('browser-viewer');
  await viewer.getByLabel('SMILES', { exact: true }).fill('CCO');
  await viewer.getByRole('button', { name: 'Show structure' }).click();
  const preview = viewer.locator('.browser-viewer-preview svg');
  await expect(preview).toBeVisible();
  const original = await preview.evaluate((svg) => svg.outerHTML);
  const cdxml = await readFile(new URL('../src/__tests__/fixtures/chemdraw-cdxml/qatom_MH.cdxml', import.meta.url));
  const file = { name: 'query.cdxml', mimeType: 'application/xml', buffer: cdxml };
  // The file is read asynchronously: wait for the first dialog before arming the second.
  const warned = page.waitForEvent('dialog').then(async (dialog) => {
    const message = dialog.message();
    await dialog.dismiss();
    return message;
  });
  await viewer.locator('input[type="file"]').setInputFiles(file);
  expect(await warned).toContain('layout settings are not preserved');
  await expect(preview).toHaveJSProperty('outerHTML', original);
  page.once('dialog', (dialog) => void dialog.accept());
  await viewer.locator('input[type="file"]').setInputFiles(file);
  await expect.poll(() => preview.evaluate((svg) => svg.outerHTML)).not.toBe(original);
});

test('viewer opens MOL and transfers the structure to the editor', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./');
  const viewer = page.getByTestId('browser-viewer');
  await expect(viewer).toBeVisible();
  await viewer.getByRole('button', { name: '日本語' }).click();
  await expect(viewer.getByRole('heading', { name: '構造式を表示・変換' })).toBeVisible();
  await viewer.getByRole('button', { name: 'English' }).click();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await viewer.getByLabel('SMILES', { exact: true }).fill('C[C@H](CCCC(C)C)[C@H]1CC[C@@H]2[C@@]1(CC[C@H]3[C@H]2CC=C4[C@@]3(CC[C@@H](C4)O)C)C');
  await viewer.getByRole('button', { name: 'Show structure' }).click();
  await expect(viewer.getByRole('button', { name: 'Edit structure' })).toBeEnabled();
  const referencePromise = page.waitForEvent('download');
  await viewer.getByRole('button', { name: 'SMILES', exact: true }).click();
  const referencePath = await (await referencePromise).path();
  expect(referencePath).not.toBeNull();
  const referenceSmiles = await readFile(referencePath!, 'utf8');
  const mol = await readFile(new URL('./fixtures/stereo/cholesterol.v2000.mol', import.meta.url));
  await viewer.locator('input[type="file"]').setInputFiles({ name: 'cholesterol.mol', mimeType: 'chemical/x-mdl-molfile', buffer: mol });
  await expect(viewer.getByRole('button', { name: 'Edit structure' })).toBeEnabled();
  await expect(viewer.locator('.browser-viewer-preview svg')).toBeVisible();
  const viewerDownloadPromise = page.waitForEvent('download');
  await viewer.getByRole('button', { name: 'MOL', exact: true }).click();
  const viewerPath = await (await viewerDownloadPromise).path();
  expect(viewerPath).not.toBeNull();
  const viewerMol = await readFile(viewerPath!, 'utf8');
  const stereoPromise = page.waitForEvent('download');
  await viewer.getByRole('button', { name: 'SMILES', exact: true }).click();
  const stereoPath = await (await stereoPromise).path();
  expect(stereoPath).not.toBeNull();
  expect(await readFile(stereoPath!, 'utf8')).toBe(referenceSmiles);
  const coordinates = (text: string) => text.split(/\r?\n/).slice(4, 32).map((line) => [Number(line.slice(0, 10)), Number(line.slice(10, 20))]);
  expect(coordinates(viewerMol)).toEqual(coordinates(mol.toString('utf8')));
  await viewer.getByRole('button', { name: 'Edit structure' }).click();
  await expect(viewer).toBeHidden();
  await expect(page.getByTestId('toolbar-summary')).toContainText('28a • 31b');
  const editorDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-export-mol').click();
  const editorPath = await (await editorDownloadPromise).path();
  expect(editorPath).not.toBeNull();
  expect(await readFile(editorPath!, 'utf8')).toBe(viewerMol);
});

test('opens SMILES and round-trips MOL in the browser', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('CCO');
  await page.getByRole('button', { name: 'Show structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  await page.getByText('Advanced query tools', { exact: true }).click();
  await page.getByPlaceholder('e.g., [#6]1:[#6]:[#6]:[#6]:[#6]:[#6]:1').fill('[#8]');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByTestId('sidebar-panel-query').getByRole('status')).toHaveText('Found 1 atoms matching');

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-export-mol').click();
  const download = await downloadPromise;
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const mol = await readFile(filePath!, 'utf8');
  expect(mol).toContain('M  END');
  await page.getByTestId('browser-new').click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('0a • 0b');
  await page.getByRole('group', { name: /Browser document actions|ブラウザ文書操作/ }).locator('input[type="file"]').setInputFiles({
    name: 'roundtrip.mol', mimeType: 'chemical/x-mdl-molfile', buffer: Buffer.from(mol),
  });
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  const canvas = page.getByTestId('molecule-canvas');
  const first = { x: 170, y: 400 };
  const second = { x: 290, y: 400 };
  await page.getByRole('button', { name: 'Carbon atom' }).click();
  await canvas.click({ position: first });
  await canvas.click({ position: second });
  await page.getByRole('button', { name: 'Double bond', exact: true }).click();
  await canvas.dragTo(canvas, { sourcePosition: first, targetPosition: second });
  await expect(page.getByTestId('toolbar-summary')).toContainText('5a • 3b');
  const editedDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-export-mol').click();
  const editedPath = await (await editedDownloadPromise).path();
  expect(editedPath).not.toBeNull();
  const editedMol = await readFile(editedPath!, 'utf8');
  const bondOrders = editedMol.split(/\r?\n/).slice(9, 12).map((line) => Number(line.slice(6, 9)));
  expect(bondOrders).toContain(2);
  await page.getByTestId('browser-new').click();
  await page.getByRole('group', { name: /Browser document actions|ブラウザ文書操作/ }).locator('input[type="file"]').setInputFiles({
    name: 'edited.mol', mimeType: 'chemical/x-mdl-molfile', buffer: Buffer.from(editedMol),
  });
  await expect(page.getByTestId('toolbar-summary')).toContainText('5a • 3b');
  const reopenedDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-export-mol').click();
  const reopenedPath = await (await reopenedDownloadPromise).path();
  expect(reopenedPath).not.toBeNull();
  expect(await readFile(reopenedPath!, 'utf8')).toBe(editedMol);
});

test('the pages work within their Content Security Policy', async ({ page }) => {
  await page.addInitScript(() => {
    const violations: string[] = [];
    (window as unknown as { cspViolations: string[] }).cspViolations = violations;
    window.addEventListener('securitypolicyviolation', (event) => violations.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
  const viewer = page.getByTestId('browser-viewer');
  await viewer.getByLabel('SMILES', { exact: true }).fill('CCO');
  await viewer.getByRole('button', { name: 'Show structure' }).click();
  await viewer.getByRole('button', { name: 'Edit structure' }).click();
  for (const format of ['svg', 'png', 'pdf']) {
    const download = page.waitForEvent('download');
    await page.getByTestId(`browser-export-${format}`).click();
    await download;
  }
  expect(await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations)).toEqual([]);
});
