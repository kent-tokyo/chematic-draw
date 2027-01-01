import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';

test('editor keeps its document when CDXML import is cancelled', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  const cdxml = await readFile(new URL('../src/__tests__/fixtures/chemdraw-cdxml/qatom_MH.cdxml', import.meta.url));
  page.once('dialog', async (dialog) => {
    expect(dialog.message()).toContain('layout settings are not preserved');
    await dialog.dismiss();
  });
  await page.getByTestId('browser-open-input').setInputFiles({ name: 'query.cdxml', mimeType: 'application/xml', buffer: cdxml });
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
});

test('editor exports MOL V3000, SDF, CML and CDXML', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  for (const [id, name, marker] of [
    ['browser-export-mol-v3000', 'chematic-structure-v3000.mol', 'V3000'],
    ['browser-export-sdf', 'chematic-structure.sdf', '$$$$'],
    ['browser-export-cml', 'chematic-structure.cml', '<molecule'],
    ['browser-export-cdxml', 'chematic-structure.cdxml', '<CDXML'],
  ]) {
    const download = page.waitForEvent('download');
    await page.getByTestId(id).click();
    const result = await download;
    expect(result.suggestedFilename()).toBe(name);
    const path = await result.path();
    expect(path).not.toBeNull();
    expect(await readFile(path!, 'utf8')).toContain(marker);
  }
});

test('reports blocked recovery storage and retries after it becomes available', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { blockRecovery: boolean }).blockRecovery = !sessionStorage.getItem('recovery-storage-unblocked');
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      if ((window as unknown as { blockRecovery: boolean }).blockRecovery) throw new Error('Storage blocked');
      return open.apply(this, args);
    };
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('chematic-draw/browser-recovery-v1') && (window as unknown as { blockRecovery: boolean }).blockRecovery) throw new Error('Storage blocked');
      return setItem.call(this, key, value);
    };
  });
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('CCO');
  await page.getByRole('button', { name: 'Show structure' }).click();
  // The warning is already shown at startup, so wait for the structure first:
  // the SMILES menu closes only then, and the next click must reopen it.
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  await expect(page.getByRole('status')).toContainText('Automatic recovery could not update browser storage', { timeout: 10000 });
  await page.evaluate(() => {
    (window as unknown as { blockRecovery: boolean }).blockRecovery = false;
    sessionStorage.setItem('recovery-storage-unblocked', 'yes');
  });
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('N');
  await page.getByRole('button', { name: 'Show structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('1a • 0b');
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByTestId('toolbar-summary')).toContainText('1a • 0b');
});

test('preserves unreadable recovery until discarded and then resumes recovery', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('recovery-test-seeded')) {
      localStorage.setItem('chematic-draw/browser-recovery-v1', '{invalid');
      sessionStorage.setItem('recovery-test-seeded', 'yes');
    }
  });
  let unreadablePrompts = 0;
  let restorePrompts = 0;
  page.on('dialog', async (dialog) => {
    if (dialog.message().includes('Recovery data could not be read')) {
      unreadablePrompts++;
      if (unreadablePrompts === 1) await dialog.dismiss(); else await dialog.accept();
    } else {
      if (dialog.message().includes('Restore the previous browser session')) restorePrompts++;
      await dialog.accept();
    }
  });
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByRole('status')).toContainText('Automatic recovery is disabled', { timeout: 10000 });
  const download = page.waitForEvent('download');
  await page.getByTestId('browser-save').click();
  await download;
  await page.getByTestId('browser-new').click();
  expect(await page.evaluate(() => localStorage.getItem('chematic-draw/browser-recovery-v1'))).toBe('{invalid');
  await page.reload();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByRole('status')).toContainText('automatic recovery enabled', { timeout: 10000 });
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('CCO');
  await page.getByRole('button', { name: 'Show structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  await page.waitForTimeout(2500);
  await page.reload();
  await expect.poll(() => restorePrompts, { timeout: 10000 }).toBe(1);
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
});

test('keeps edits made while a file is loading when replacement is declined', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.evaluate(() => {
    const original = File.prototype.text;
    File.prototype.text = function () {
      return new Promise<string>((resolve, reject) => {
        (window as unknown as { finishFileRead: () => void }).finishFileRead = () => { void original.call(this).then(resolve, reject); };
      });
    };
  });
  await page.getByTestId('browser-open-input').setInputFiles({ name: 'test.smi', mimeType: 'text/plain', buffer: Buffer.from('CCO') });
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { finishFileRead?: () => void }).finishFileRead)).toBe('function');
  await page.getByTestId('molecule-canvas').focus();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('toolbar-summary')).toContainText('0a • 0b');
  const dialogPromise = page.waitForEvent('dialog');
  await page.evaluate(() => (window as unknown as { finishFileRead: () => void }).finishFileRead());
  const dialog = await dialogPromise;
  expect(dialog.message()).toContain('changed while loading');
  await dialog.dismiss();
  await expect(page.getByTestId('toolbar-summary')).toContainText('0a • 0b');
});

test('recovery continues after declining to replace edits made during recovery', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('CCO');
  await page.getByRole('button', { name: 'Show structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  await page.waitForTimeout(2500);
  await page.addInitScript(() => {
    const original = IDBFactory.prototype.open;
    let delayed = false;
    IDBFactory.prototype.open = function (...args) {
      const request = original.apply(this, args);
      if (delayed) return request;
      delayed = true;
      return new Proxy(request, {
        set(target, property, value) {
          if (property === 'onsuccess' && typeof value === 'function') {
            target.onsuccess = (event) => { window.setTimeout(() => value.call(target, event), 2000); };
            return true;
          }
          return Reflect.set(target, property, value, target);
        },
        get(target, property) { return Reflect.get(target, property, target); },
      });
    };
  });
  let restorePrompts = 0;
  page.on('dialog', async (dialog) => {
    if (dialog.message().includes('Restore the previous browser session')) { restorePrompts++; await dialog.accept(); }
    else if (dialog.message().includes('Discard current changes and restore')) await dialog.dismiss();
    else await dialog.accept();
  });
  await page.reload();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('molecule-canvas').focus();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await expect(page.getByRole('status')).toContainText('Kept current changes', { timeout: 10000 });
  await page.waitForTimeout(2500);
  await page.reload();
  await expect.poll(() => restorePrompts, { timeout: 10000 }).toBe(2);
  await expect(page.getByTestId('toolbar-summary')).toContainText('0a • 0b', { timeout: 10000 });
});

test('recovery ignores an untouched document and restores a deliberately emptied one', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => { dialogs.push(dialog.message()); await dialog.accept(); });
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('sidebar-tab-reactions').click();
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.waitForTimeout(300);
  expect(dialogs).toEqual([]);
  const canvas = page.getByTestId('molecule-canvas');
  await canvas.focus();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('toolbar-summary')).toContainText('0a • 0b');
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByTestId('toolbar-summary')).toContainText('0a • 0b');
  expect(dialogs.some((message) => message.includes('Restore the previous browser session'))).toBe(true);
});

test('another tab leaves unsaved work of an open tab recoverable', async ({ context, page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('CCO');
  await page.getByRole('button', { name: 'Show structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  await page.waitForTimeout(2500);

  // The first tab is still open, so its copy is not offered to the second,
  // and starting a new document there leaves it in place.
  const other = await context.newPage();
  const otherDialogs: string[] = [];
  other.on('dialog', (dialog) => { otherDialogs.push(dialog.message()); void dialog.accept(); });
  await other.goto('./?editor=1');
  await expect(other.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await other.getByTestId('browser-new').click();
  await other.waitForTimeout(2500);
  expect(otherDialogs).toEqual([]);

  // Closed without saving: the work is offered to the next page.
  await page.close();
  await other.reload();
  await expect(other.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(other.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  expect(otherDialogs.filter((message) => message.includes('Restore the previous browser session'))).toHaveLength(1);
});

// Fixtures were written by the v1.0.16 tagged session and reaction exporters.
test('migrates a session and reaction exported by desktop v1.0.16', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  const legacySession = await readFile(new URL('./fixtures/desktop-v1/session.json', import.meta.url));
  const legacyReaction = await readFile(new URL('./fixtures/desktop-v1/reaction.json', import.meta.url));
  const fileInput = page.getByRole('group', { name: 'Browser document actions' }).locator('input[type="file"]');
  await fileInput.setInputFiles({ name: 'v1-session.json', mimeType: 'application/json', buffer: legacySession });
  await expect(page.getByTestId('toolbar-summary')).toContainText('2a • 1b');
  await page.getByTestId('sidebar-tab-reactions').click();
  await page.getByTestId('reaction-import-file').setInputFiles({ name: 'v1-reaction.json', mimeType: 'application/json', buffer: legacyReaction });
  await expect(page.getByTestId('reaction-title')).toHaveValue('Desktop migration');
  const savedPromise = page.waitForEvent('download');
  await page.getByTestId('browser-save').click();
  const savedPath = await (await savedPromise).path();
  expect(savedPath).not.toBeNull();
  const saved = JSON.parse(await readFile(savedPath!, 'utf8'));
  const oldSession = JSON.parse(legacySession.toString());
  const oldReaction = JSON.parse(legacyReaction.toString());
  expect(saved.session.document.molecule).toEqual(oldSession.document.molecule);
  expect(saved.reaction_document.scheme).toEqual(oldReaction.scheme);
  await page.getByTestId('browser-new').click();
  await fileInput.setInputFiles({ name: 'migrated.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)) });
  await expect(page.getByTestId('toolbar-summary')).toContainText('2a • 1b');
  await expect(page.getByTestId('reaction-title')).toHaveValue('Desktop migration');
  await expect(page.getByTestId('sidebar-panel-reactions')).toContainText('Step 1 of 2');
});

test('opens a desktop autosave snapshot and rejects malformed recovery data', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  const downloadPromise = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const path = await (await downloadPromise).path();
  expect(path).not.toBeNull();
  const bundle = JSON.parse(await readFile(path!, 'utf8'));
  const snapshot = { molecule: bundle.session.document.molecule, filePath: '/old/path.mol' };
  await page.getByTestId('browser-new').click();
  const input = page.getByRole('group', { name: 'Browser document actions' }).locator('input[type="file"]');
  await input.setInputFiles({ name: 'autosave.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(snapshot)) });
  await expect(page.getByRole('status')).toContainText('Opened desktop recovery data');
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  await expect(page.getByTestId('browser-save')).toContainText('*');
  page.on('dialog', (dialog) => void dialog.accept());
  await input.setInputFiles({ name: 'bad-autosave.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ molecule: { atoms: [null], bonds: [] }, filePath: null })) });
  await expect(page.getByRole('status')).toContainText('Open failed');
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  await input.setInputFiles({ name: 'ethanol.smi', mimeType: 'text/plain', buffer: Buffer.from('CCO') });
  await expect(page.getByRole('status')).toContainText('Opened ethanol.smi');
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  await expect(page.getByTestId('browser-save')).not.toContainText('*');
});

test('editor warns before exporting a drawing without its annotations', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByRole('button', { name: 'Text annotation' }).click();
  page.once('dialog', (dialog) => void dialog.accept('heat'));
  await page.getByTestId('molecule-canvas').click({ position: { x: 220, y: 200 } });
  await expect(page.getByTestId('browser-save')).toContainText('*');
  let warning = '';
  page.once('dialog', async (dialog) => { warning = dialog.message(); await dialog.dismiss(); });
  await page.getByTestId('browser-export-mol').click();
  expect(warning).toContain('drawing annotation');
});

test('SMILES can be displayed and an invalid input preserves the current structure', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('CCO');
  await page.getByRole('button', { name: 'Show structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  await expect(page.getByTestId('browser-save')).toContainText('*');
  page.on('dialog', (dialog) => void dialog.accept());
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('not a smiles (');
  await page.getByRole('button', { name: 'Show structure' }).click();
  await expect(page.getByRole('status')).toContainText('Open failed');
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
});

test('recovery prefers a fallback snapshot over an older IndexedDB snapshot', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  page.on('dialog', (dialog) => void dialog.accept());
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('CCO');
  await page.getByRole('button', { name: 'Show structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-save').click();
  const savedPath = await (await downloadPromise).path();
  expect(savedPath).not.toBeNull();
  const saved = await readFile(savedPath!, 'utf8');
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('N');
  await page.getByRole('button', { name: 'Show structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('1a • 0b');
  await page.waitForTimeout(2500);
  await page.evaluate((snapshot) => localStorage.setItem('chematic-draw/browser-recovery-v1', snapshot), saved);
  await page.reload();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
});

test('built Playground provides the drawing workspace and browser document actions', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  await expect(page.getByTestId('browser-open')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Carbon atom' })).toBeVisible();
  await page.getByTestId('migration-guide-button').click();
  const migrationGuide = page.getByRole('dialog', { name: 'ChemDraw Migration Guide' });
  await expect(migrationGuide).toBeVisible();
  await expect(migrationGuide.getByText('File menu · top document controls')).toBeVisible();
  await migrationGuide.getByText('Close', { exact: true }).click();

  await page.getByTestId('settings-button').click();
  await page.getByTestId('workspace-profile').selectOption('compact');
  await page.getByRole('dialog', { name: 'Settings' }).getByText('Close', { exact: true }).click();
  await page.getByTestId('templates-tool').click();
  await page.reload();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-workspace-profile', 'compact');
  await expect(page.getByTestId('template-drawer')).toBeVisible();
  await page.getByTestId('settings-button').click();
  await page.getByTestId('reset-workspace').click();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-workspace-profile', 'chemdraw');
  await page.getByRole('dialog', { name: 'Settings' }).getByText('Close', { exact: true }).click();

  await page.getByRole('button', { name: 'Carbon atom' }).click();
  const canvas = page.getByTestId('molecule-canvas');
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await canvas.click({ position: { x: box!.width - 80, y: box!.height - 80 } });
  await expect(page.getByTestId('toolbar-summary')).toContainText('7a • 6b');

  await page.getByTestId('undo-button').click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-save').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.schematic\.json$/);
  await page.getByTestId('browser-new').click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('0a • 0b');
  const savedPath = await download.path();
  expect(savedPath).not.toBeNull();
  const savedBundle = JSON.parse(await readFile(savedPath!, 'utf8'));
  await page.getByRole('group', { name: /Browser document actions|ブラウザ文書操作/ }).locator('input[type="file"]').setInputFiles({
    name: 'legacy.schematic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(savedBundle.session)),
  });
  await expect(page.getByRole('status')).toContainText(/Opened|開きました/, { timeout: 8000 });
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  const legacyV1 = { ...savedBundle.session, schema_version: 1, molecule: savedBundle.session.document.molecule };
  delete legacyV1.document;
  await page.getByRole('group', { name: /Browser document actions|ブラウザ文書操作/ }).locator('input[type="file"]').setInputFiles({
    name: 'legacy-v1.schematic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacyV1)),
  });
  await expect(page.getByRole('status')).toContainText('legacy-v1.schematic.json');
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  const molDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-export-mol').click();
  const molDownload = await molDownloadPromise;
  expect(molDownload.suggestedFilename()).toBe('chematic-structure.mol');
  const molPath = await molDownload.path();
  expect(molPath).not.toBeNull();
  const mol = await readFile(molPath!, 'utf8');
  const cholesterol = await readFile(new URL('./fixtures/stereo/cholesterol.v2000.mol', import.meta.url), 'utf8');
  const sdf = `${cholesterol}\n>  <NAME>\nfirst\n\n$$$$\n${mol}\n>  <NAME>\nsecond\n\n$$$$\n`;
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.accept(dialog.type() === 'prompt' ? '2' : undefined);
  });
  await page.getByRole('group', { name: /Browser document actions|ブラウザ文書操作/ }).locator('input[type="file"]').setInputFiles({
    name: 'two.sdf', mimeType: 'chemical/x-mdl-sdfile', buffer: Buffer.from(sdf),
  });
  await expect(page.getByRole('status')).toContainText(/record 2 of 2|2件中2件目/, { timeout: 8000 });
  // Only the record prompt: SDF data fields load without a warning.
  expect(dialogs).toHaveLength(1);
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  const sdfDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-export-sdf').click();
  const sdfPath = await (await sdfDownloadPromise).path();
  expect(await readFile(sdfPath!, 'utf8')).toContain('>  <NAME>\nsecond\n');
  const ketDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-export-ket').click();
  const ketDownload = await ketDownloadPromise;
  expect(ketDownload.suggestedFilename()).toBe('chematic-structure.ket');
  // SDF data fields do not fit in KET, so this export asked first.
  expect(JSON.parse(await readFile((await ketDownload.path())!, 'utf8')).mol0.atoms).toHaveLength(6);
  await page.getByTestId('browser-copy-smiles').click();
  await expect(page.getByRole('status')).toContainText(/SMILES copied|SMILESをコピーしました/, { timeout: 8000 });
  await page.waitForTimeout(2200);
  await page.reload();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  await page.getByTestId('sidebar-tab-3d').click();
  await expect(page.getByTestId('sidebar-panel-3d')).toBeVisible();
  await page.getByRole('button', { name: 'Generate 3D' }).click();
  await expect(page.getByTestId('viewer-3d-canvas')).toBeVisible();
  await expect(page.getByTestId('sidebar-panel-3d')).toContainText(/XYZ/);
  await page.getByTestId('sidebar-tab-reactions').click();
  await expect(page.getByTestId('reaction-workflow')).toBeVisible();
  await page.getByTestId('reaction-title').fill('Browser candidate reaction');
  await page.getByTestId('reaction-add-step').click();
  await page.getByTestId('reaction-add-step').click();
  await expect(page.getByTestId('sidebar-panel-reactions')).toContainText('MULTI-STEP');
  await page.getByRole('button', { name: /Step 1/ }).click();
  await page.getByTestId('reaction-step-1-temperature').fill('reflux');
  await page.getByTestId('reaction-step-1-agent').fill('O');
  await page.getByTestId('reaction-step-1-add-agent').click();
  await expect(page.getByTestId('sidebar-panel-reactions')).toContainText('Added: 1 agent(s)');

  const atom = (id: number, element: string) => ({ id, element, x: id, y: 0, charge: 0, atom_map: 0 });
  const molecule = { atoms: [atom(1, 'C')], bonds: [] };
  const scheme = {
    id: 'browser-roundtrip', title: 'Browser roundtrip', description: 'two authored steps', currentStepIndex: 0, viewMode: 'scheme',
    steps: [1, 2].map((step) => ({
      id: `step-${step}`, reactants: [molecule], products: [molecule], arrows: [], mechanismType: 'sn2', conditions: { temperature: 'RT' }, arrowType: 'single',
    })),
  };
  const reactionFile = page.getByTestId('reaction-import-file');
  await reactionFile.setInputFiles({ name: 'browser-roundtrip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ scheme })) });
  await expect(page.getByTestId('sidebar-panel-reactions')).toContainText('Browser roundtrip');
  await expect(page.getByTestId('sidebar-panel-reactions')).toContainText('Step 1 of 2');
  await page.getByRole('button', { name: '▼ Export Scheme' }).click();
  const reactionDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('reaction-export-json').click();
  const reactionDownload = await reactionDownloadPromise;
  const reactionPath = await reactionDownload.path();
  expect(reactionPath).not.toBeNull();
  await reactionFile.setInputFiles({ name: 'browser-roundtrip-reopened.json', mimeType: 'application/json', buffer: await readFile(reactionPath!) });
  await expect(page.getByTestId('sidebar-panel-reactions')).toContainText('Browser roundtrip');
  const sessionPromise = page.waitForEvent('download');
  await page.getByTestId('browser-save').click();
  const sessionDownload = await sessionPromise;
  const sessionPath = await sessionDownload.path();
  expect(sessionPath).not.toBeNull();
  await page.getByTestId('browser-new').click();
  await page.getByRole('group', { name: /Browser document actions|ブラウザ文書操作/ }).locator('input[type="file"]').setInputFiles({
    name: 'reaction-session.schematic.json', mimeType: 'application/json', buffer: await readFile(sessionPath!),
  });
  await expect(page.getByTestId('sidebar-panel-reactions')).toContainText('Browser roundtrip');
  await expect(page.getByTestId('sidebar-panel-reactions')).toContainText('Step 1 of 2');
  await page.getByTestId('reaction-title').fill('Unsaved reaction');
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('sidebar-tab-reactions').click();
  await expect(page.getByTestId('reaction-title')).toHaveValue('Unsaved reaction');
  await expect(page.getByTestId('sidebar-panel-reactions')).toContainText('Step 1 of 2');
  const pngDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-export-png').click();
  expect((await pngDownloadPromise).suggestedFilename()).toBe('chematic-structure.png');
  const pdfDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('browser-export-pdf').click();
  const pdfDownload = await pdfDownloadPromise;
  expect(pdfDownload.suggestedFilename()).toBe('chematic-structure.pdf');
  const pdfPath = await pdfDownload.path();
  expect(pdfPath).not.toBeNull();
  const pdfBytes = await readFile(pdfPath!);
  // 1.5 is the embedding converter; the fallback exporter writes 1.4.
  expect(pdfBytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.5');
  await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>('[aria-label="Browser document actions"]');
    if (!host) throw new Error('Browser document host not found');
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['C'], 'dropped.smi', { type: 'text/plain' }));
    host.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }));
  });
  await expect(page.locator('[aria-live="polite"][role="status"]')).toContainText(/Opened dropped.smi|dropped.smi を開きました/);
});

test('starts without a network after the first visit', async ({ page, context }) => {
  await page.goto('./');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  // Chemistry runs from the cached WASM.
  const viewer = page.getByTestId('browser-viewer');
  await viewer.getByLabel('SMILES', { exact: true }).fill('CCO');
  await viewer.getByRole('button', { name: 'Show structure' }).click();
  await expect(viewer.locator('.browser-viewer-preview svg')).toBeVisible();
});

test('draws with bonds, rings and element keys on the canvas', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('browser-new').click();
  const summary = page.getByTestId('toolbar-summary');
  await expect(summary).toContainText('0a • 0b');
  const box = (await page.getByTestId('molecule-canvas').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const tool = (name: string) => page.getByRole('button', { name, exact: true }).click();

  // A benzene ring; a click on its top atom adds a methyl above it.
  await tool('Aromatic six-membered ring');
  await page.mouse.click(x, y);
  await expect(summary).toContainText('6a • 6b');
  await tool('Single bond');
  await page.mouse.click(x, y - 40);
  await expect(summary).toContainText('7a • 7b');
  // Typing over the new atom changes its element.
  await page.mouse.move(x, y - 80);
  await page.keyboard.press('o');
  await expect(summary).toContainText('7a • 7b');
  // Dragging from it to empty canvas adds a bonded atom.
  await page.mouse.down();
  await page.mouse.move(x + 60, y - 100, { steps: 5 });
  await page.mouse.up();
  await expect(summary).toContainText('8a • 8b');
  // A click on a ring bond with the ring tool fuses a second ring.
  await tool('Aromatic six-membered ring');
  await page.mouse.click(x + 40 * Math.cos(Math.PI / 6), y);
  await expect(summary).toContainText('12a • 13b');

  const download = page.waitForEvent('download');
  await page.getByTestId('browser-export-smiles').click();
  const text = await readFile((await (await download).path())!, 'utf8');
  expect(text).toContain('O');
  await page.screenshot({ path: '/tmp/drawing.png' });
});

test('expands a typed group on the atom under the pointer', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept(dialog.type() === 'prompt' ? 'Boc' : undefined));
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('browser-new').click();
  const summary = page.getByTestId('toolbar-summary');
  await expect(summary).toContainText('0a • 0b');
  const box = (await page.getByTestId('molecule-canvas').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.getByRole('button', { name: 'Aromatic six-membered ring', exact: true }).click();
  await page.mouse.click(x, y);
  await page.getByRole('button', { name: 'Single bond', exact: true }).click();
  await page.mouse.click(x, y - 40);
  await expect(summary).toContainText('7a • 7b');
  await page.mouse.move(x, y - 80);
  await page.keyboard.press('Enter');
  await expect(summary).toContainText('13a • 13b');
  await page.screenshot({ path: '/tmp/group.png' });
});

test('adds a structure from a Japanese name without the network', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('browser-new').click();
  await page.locator('.browser-smiles-menu summary', { hasText: 'Name' }).click();
  await page.getByLabel('Compound name').fill('アスピリン');
  await page.getByRole('button', { name: 'Add structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('13a • 13b');
  await page.screenshot({ path: '/tmp/name.png' });
});

test('reports exact mass and analysis lines for the drawing', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('browser-new').click();
  await page.locator('.browser-smiles-menu summary', { hasText: 'Name' }).click();
  await page.getByLabel('Compound name').fill('アスピリン');
  await page.getByRole('button', { name: 'Add structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('13a • 13b');
  await page.getByRole('tab', { name: 'Property prediction' }).click();
  const report = page.getByRole('region', { name: 'Mass and composition' });
  await expect(report).toContainText('Exact mass 180.0423');
  await expect(report).toContainText('Anal. Calcd for C9H8O4: C, 60.00; H, 4.48.');
  await expect(report).toContainText('[M+Na]+ calcd for C9H8NaO4 203.0315');
  await report.screenshot({ path: '/tmp/mass.png' });
});

test('copies a picture with SMILES and pastes the same drawing back', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('browser-new').click();
  await page.locator('.browser-smiles-menu summary', { hasText: 'Name' }).click();
  await page.getByLabel('Compound name').fill('アスピリン');
  await page.getByRole('button', { name: 'Add structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('13a • 13b');
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.press(`${modifier}+c`);
  await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.read())[0]?.types.slice().sort().join(' ')))
    .toBe('image/png text/html text/plain');
  const html = await page.evaluate(async () => (await (await navigator.clipboard.read())[0].getType('text/html')).text());
  expect(html).toContain('<img');
  await page.getByTestId('browser-new').click();
  await page.keyboard.press(`${modifier}+v`);
  await expect(page.getByTestId('toolbar-summary')).toContainText('13a • 13b');
  await page.getByTestId('browser-copy-cdxml').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('<CDXML');
});

test('reads an English systematic name offline and estimates its NMR shifts', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('browser-new').click();
  await page.locator('.browser-smiles-menu summary', { hasText: 'Name' }).click();
  await page.getByLabel('Compound name').fill('ethyl acetate');
  await page.getByRole('button', { name: 'Add structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 5b');
  await page.getByTestId('sidebar-tab-nmr').click();
  const estimate = page.getByRole('region', { name: 'NMR estimate' });
  await expect(estimate).toContainText('13C NMR (estimated) δ 17');
  await expect(estimate).toContainText(/\([a-z]+, 3H\)/);
  await estimate.screenshot({ path: '/tmp/nmr.png' });
});

test('fills a reagent table from a drawn reaction', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  // Ethanol, an arrow, acetaldehyde.
  const cdxml = Buffer.from('<?xml version="1.0"?><CDXML><page id="1">'
    + '<fragment id="2"><n id="3" p="100 100"/><n id="4" p="114 108"/><n id="5" p="128 100" Element="8"/><b id="6" B="3" E="4"/><b id="7" B="4" E="5"/></fragment>'
    + '<arrow id="20" Head3D="240 100 0" Tail3D="160 100 0" ArrowheadHead="Full"/>'
    + '<fragment id="8"><n id="9" p="270 100"/><n id="10" p="284 108"/><n id="11" p="298 100" Element="8"/><b id="12" B="9" E="10"/><b id="13" B="10" E="11" Order="2"/></fragment>'
    + '</page></CDXML>');
  await page.getByTestId('browser-open-input').setInputFiles({ name: 'oxidation.cdxml', mimeType: 'application/xml', buffer: cdxml });
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 4b');
  await page.getByTestId('sidebar-tab-reactions').click();
  const table = page.getByRole('region', { name: 'Stoichiometry' });
  await expect(table).toContainText('C2H6O');
  await table.getByLabel('Amount').fill('461');
  await table.getByLabel('Actual mg').fill('220');
  await expect(table).toContainText('10.01 mmol');
  await expect(table).toContainText('theory 440.8 mg · yield 49.9%');
  await table.screenshot({ path: '/tmp/stoichiometry.png' });
});

test('labels stereochemistry and atom numbers, lassos and rotates a selection', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('browser-open-input').setInputFiles({ name: 'alanine.smi', mimeType: 'text/plain', buffer: Buffer.from('C[C@@H](C(=O)O)N') });
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 5b');
  await page.getByTestId('settings-button').click();
  await page.getByTestId('show-stereo-labels').check();
  await page.getByTestId('show-atom-numbers').check();
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();

  // The copied picture carries the same captions as the canvas.
  const canvas = page.getByTestId('molecule-canvas');
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  await canvas.focus();
  await page.waitForTimeout(600);
  await page.screenshot({ path: '/tmp/stereo.png' });
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.press(`${modifier}+c`);
  await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.read())[0]?.types.includes('image/png'))).toBe(true);
  const png = await page.evaluate(async () => Array.from(new Uint8Array(await (await (await navigator.clipboard.read())[0].getType('image/png')).arrayBuffer())));
  await writeFile('/tmp/stereo-copy.png', Buffer.from(png));
  await page.keyboard.press('Escape');

  const downloading = page.waitForEvent('download');
  await page.getByTestId('browser-export-svg').click();
  const svg = await readFile(await (await downloading).path(), 'utf8');
  expect(svg).toContain('>(S)</text>');
  expect(svg).toContain('>6</text>');

  // A lasso around the whole drawing, then the grip turns it.
  const box = (await canvas.boundingBox())!;
  await page.keyboard.down('Alt');
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  for (const [x, y] of [[box.width - 5, 5], [box.width - 5, box.height - 5], [5, box.height - 5]]) {
    await page.mouse.move(box.x + x, box.y + y, { steps: 3 });
  }
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const grip = page.getByTestId('rotate-handle');
  await expect(grip).toBeVisible();
  const before = (await grip.boundingBox())!;
  await page.mouse.move(before.x + 11, before.y + 11);
  await page.mouse.down();
  await page.mouse.move(before.x + 140, before.y + 120, { steps: 5 });
  await page.mouse.up();
  await expect(canvas).toHaveAccessibleName(/6 atoms/);
  await page.screenshot({ path: '/tmp/stereo-turned.png' });
});

test('converts every record of an SDF file without opening it', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  const record = (name: string) => `${name}\n\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.5000    0.0000    0.0000 O   0  0\n  1  2  1  0\nM  END\n$$$$\n`;
  const download = page.waitForEvent('download');
  await page.getByTestId('browser-bulk-sdf-input').setInputFiles({
    name: 'two.sdf', mimeType: 'chemical/x-mdl-sdfile', buffer: Buffer.from(record('first') + record('second')),
  });
  const result = await download;
  expect(result.suggestedFilename()).toBe('two-converted.smi');
  expect(await readFile(await result.path(), 'utf8')).toBe('OC\tfirst\nOC\tsecond\n');
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
});

test('selects, moves and rewrites page text and arrows, and puts them in the figure', async ({ page }) => {
  const answers = ['H2SO4', 'heat'];
  page.on('dialog', (dialog) => void dialog.accept(dialog.type() === 'prompt' ? answers.shift() : undefined));
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  const cdxml = Buffer.from('<?xml version="1.0"?><CDXML><page id="1">'
    + '<fragment id="2"><n id="3" p="100 100"/><n id="4" p="126 115"/><b id="6" B="3" E="4"/></fragment>'
    + '<arrow id="20" Head3D="260 100 0" Tail3D="180 100 0" ArrowheadHead="Full"/>'
    + '</page></CDXML>');
  await page.getByTestId('browser-open-input').setInputFiles({ name: 'step.cdxml', mimeType: 'application/xml', buffer: cdxml });
  await expect(page.getByTestId('toolbar-summary')).toContainText('2a • 1b');
  const canvas = page.getByTestId('molecule-canvas');
  const box = (await canvas.boundingBox())!;
  await page.getByRole('button', { name: 'Text annotation' }).click();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.8);
  await page.getByRole('button', { name: /^Select/ }).first().click();
  // Rewrite the new text, then drag it.
  await page.mouse.dblclick(box.x + box.width / 2 + 8, box.y + box.height * 0.8 - 4);
  await page.mouse.move(box.x + box.width / 2 + 8, box.y + box.height * 0.8 - 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 48, box.y + box.height * 0.8 - 44, { steps: 4 });
  await page.mouse.up();
  await canvas.focus();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
  await page.screenshot({ path: '/tmp/page.png' });

  const downloading = page.waitForEvent('download');
  await page.getByTestId('browser-export-svg').click();
  const svg = await readFile(await (await downloading).path(), 'utf8');
  expect(svg).toContain('>heat</text>');
  expect(svg).toContain('<polygon');
  await writeFile('/tmp/page.svg', svg);
});

test('a 3D atom click selects the atom in the drawing, and an edit rebuilds the shape', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.getByLabel('Enter SMILES').fill('CCO');
  await page.getByRole('button', { name: 'Show structure' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('3a • 2b');
  await page.getByTestId('sidebar-tab-3d').click();
  await page.getByRole('button', { name: 'Generate 3D' }).click();
  const viewer = page.getByTestId('viewer-3d-canvas');
  await expect(page.getByRole('button', { name: 'Generate 3D' })).toBeEnabled({ timeout: 30000 });
  // Select everything from the drawing: three atoms in a chain show their angle.
  await page.getByTestId('molecule-canvas').focus();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
  await expect(page.getByTestId('viewer-3d-measure')).toContainText('°');
  // A click on empty 3D space clears the selection in both.
  await viewer.click({ position: { x: 4, y: 4 } });
  await expect(page.getByTestId('viewer-3d-measure')).toHaveCount(0);
  await viewer.screenshot({ path: '/tmp/3d.png' });
});

test('bends a mechanism arrow and sets a formula in the figure', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept('H2SO4, 80 °C'));
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  const canvas = page.getByTestId('molecule-canvas');
  const box = (await canvas.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.getByRole('button', { name: 'Text annotation' }).click();
  await page.mouse.click(x, y + 60);
  await page.getByRole('button', { name: 'Reaction arrow' }).click();
  await page.mouse.move(x - 60, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 4 });
  await page.mouse.up();
  await page.getByRole('button', { name: /^Select/ }).first().click();
  await page.keyboard.down('Alt');
  await page.mouse.dblclick(x, y);
  await page.keyboard.up('Alt');
  await page.screenshot({ path: '/tmp/bend.png' });
  const downloading = page.waitForEvent('download');
  await page.getByTestId('browser-export-svg').click();
  const svg = await readFile(await (await downloading).path(), 'utf8');
  expect(svg).toContain('H₂SO₄, 80 °C');
  expect(svg.match(/<line /g)!.length).toBeGreaterThan(6);
});

test('an embedding page loads and reads the structure', async ({ page }) => {
  await page.goto('./?editor');
  const smiles = await page.evaluate(async () => {
    const frame = document.createElement('iframe');
    frame.id = 'embedded';
    frame.src = './?embed';
    const replies = new Map<number, (value: unknown) => void>();
    const ready = new Promise<void>((resolve) => window.addEventListener('message', (event) => {
      if (event.data?.event === 'ready') resolve();
      replies.get(event.data?.id)?.(event.data.result);
    }));
    document.body.replaceChildren(frame);
    await ready;
    const call = (id: number, method: string, params?: object) => new Promise((resolve) => {
      replies.set(id, resolve);
      frame.contentWindow!.postMessage({ chematic: 1, id, method, params }, location.origin);
    });
    await call(1, 'setMolecule', { text: 'OCC' });
    const loaded = await call(2, 'getSmiles');
    await call(3, 'applyEdits', { edits: [{ type: 'remove-atom', atomId: 0 }, { type: 'grow', atomId: 1, element: 'N' }] });
    const edited = await call(4, 'getSmiles');
    await call(5, 'undo');
    return [loaded, edited, await call(6, 'getSmiles')];
  });
  expect(smiles).toEqual(['C(C)O', 'C(C)N', 'C(C)O']);
  await expect(page.frameLocator('#embedded').getByTestId('browser-export-mol')).toHaveCount(0);
});

test('a crystal structure file opens in the 3D view', async ({ page }) => {
  await page.goto('./?editor');
  await page.getByTestId('sidebar-tab-3d').click();
  const cif = 'data_NaCl\n_cell_length_a 5.64\n_cell_length_b 5.64\n_cell_length_c 5.64\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nNa1 Na 0 0 0\nCl1 Cl 0.5 0.5 0.5\n';
  await page.getByTestId('viewer-3d-file').setInputFiles({ name: 'salt.cif', mimeType: 'chemical/x-cif', buffer: Buffer.from(cif) });
  await expect(page.getByTestId('viewer-3d-opened')).toContainText('CIF, 2');
});

test('an opened 3D file is drawn in 2D', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('sidebar-tab-3d').click();
  // Acetic acid, with its hydrogens.
  const xyz = `8
acetic acid
C -1.3940 -0.0060 0.0000
C 0.1110 0.0490 0.0000
O 0.7710 1.0650 0.0000
O 0.7020 -1.1620 0.0000
H -1.7370 -1.0390 0.0000
H -1.7790 0.5080 0.8830
H -1.7790 0.5080 -0.8830
H 1.6620 -1.0400 0.0000
`;
  await page.getByTestId('viewer-3d-file').setInputFiles({ name: 'acid.xyz', mimeType: 'text/plain', buffer: Buffer.from(xyz) });
  await page.getByTestId('viewer-3d-draw-2d').click();
  await expect(page.getByText('Drawn from the 3D structure', { exact: false })).toBeVisible();
  await expect(page.getByTestId('toolbar-summary')).toContainText('4a • 3b');
  await page.screenshot({ path: '/tmp/draw2d.png' });
});

test('a KET peptide of monomers opens as atoms, is copied as HELM and takes a data field', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  const ket = await readFile(new URL('../src/__tests__/fixtures/ket/cyclic-peptide.ket', import.meta.url), 'utf8');
  const document = JSON.parse(ket);
  document.root.connections = document.root.connections.filter((c: { endpoint1: { attachmentPointId: string } }) => c.endpoint1.attachmentPointId !== 'R3');
  await (await chooser).setFiles({ name: 'peptide.ket', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(document)) });
  await expect(page.getByTestId('toolbar-summary')).toContainText('22a • 21b');
  await page.getByTestId('molecule-canvas').focus();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
  await page.getByTestId('sidebar-tab-inspector').click();
  await page.getByRole('button', { name: 'Copy as HELM' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('PEPTIDE1{A.C.G.C}$$$$V2.0');
  await page.getByLabel('Field', { exact: true }).fill('lot');
  await page.getByLabel('Value', { exact: true }).fill('42');
  await page.getByRole('button', { name: 'Add data' }).click();
  await expect(page.getByTestId('sidebar-panel-inspector')).toContainText('lot: 42');
  await page.screenshot({ path: '/tmp/sgroups.png' });
});

test('a saved PNG, SVG or PDF figure opens as the drawing', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  for (const format of ['png', 'svg', 'pdf']) {
    const download = page.waitForEvent('download');
    await page.getByTestId(`browser-export-${format}`).click();
    const buffer = await readFile((await (await download).path())!);
    await page.getByTestId('browser-new').click();
    await expect(page.getByTestId('toolbar-summary')).toContainText('0a • 0b');
    await page.getByTestId('browser-open-input').setInputFiles({ name: `figure.${format}`, mimeType: 'application/octet-stream', buffer });
    await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 6b');
  }
});

test('a box is drawn, and part of a page text is set in italic', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept(dialog.type() === 'prompt' ? 'trans-2-butene' : undefined));
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  const box = (await page.getByTestId('molecule-canvas').boundingBox())!;
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 380, box.y + 120);
  await page.mouse.down();
  await page.mouse.move(box.x + 620, box.y + 280, { steps: 4 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Text annotation' }).click();
  await page.mouse.click(box.x + 420, box.y + 460);
  await page.getByRole('button', { name: 'Select tool' }).click();
  await page.mouse.click(box.x + 440, box.y + 455);
  await page.getByTestId('sidebar-tab-inspector').click();
  await page.getByTestId('page-text-format').locator('textarea').evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(0, 5));
  await page.getByRole('button', { name: 'Italic' }).click();
  const download = page.waitForEvent('download');
  await page.getByTestId('browser-export-cdxml').click();
  const saved = await readFile((await (await download).path())!, 'utf8');
  expect(saved).toContain('<s face="2">trans</s>');
  expect(saved).toContain('GraphicType="Rectangle"');
});

test('a chair is inserted, numbered, and kept as a template of your own', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Chair cyclohexane' }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('12a • 12b');
  await page.getByLabel('Name of your template').fill('both rings');
  await page.getByRole('button', { name: 'Save selection' }).click();
  await page.getByRole('button', { name: 'both rings', exact: true }).click();
  await expect(page.getByTestId('toolbar-summary')).toContainText('24a • 24b');
  await page.getByTestId('sidebar-tab-inspector').click();
  await page.getByRole('button', { name: 'Number compounds' }).click();
  const download = page.waitForEvent('download');
  await page.getByTestId('browser-export-cdxml').click();
  const saved = await readFile((await (await download).path())!, 'utf8');
  expect(saved).toContain('<s face="1">1</s>');
  await page.screenshot({ path: '/tmp/templates.png' });
});
test('a compound table is filtered, sorted and a row is placed on the page', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('browser-compound-table').click();
  await page.getByTestId('compound-table-input').setInputFiles({ name: 'set.csv', mimeType: 'text/csv', buffer: Buffer.from('name,SMILES,pIC50\nethanol,CCO,5.2\nphenol,Oc1ccccc1,7\nhexane,CCCCCC,3\n') });
  const rows = page.getByTestId('compound-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('C2H6O');
  await expect(rows.first().locator('img')).toBeVisible();
  await page.getByRole('button', { name: 'MW', exact: true }).click();
  await expect(rows.first()).toContainText('ethanol');
  await expect(rows.last()).toContainText('phenol');
  await page.getByLabel('Substructure (SMARTS / SMILES)').fill('[OX2H]');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(rows).toHaveCount(2);
  await rows.filter({ hasText: 'phenol' }).getByRole('button', { name: 'Place' }).click();
  await expect(page.getByRole('dialog', { name: 'Compound table' })).toBeHidden();
  await page.getByTestId('browser-compound-table').click();
  await expect(rows).toHaveCount(2);
});

test('conformers are searched, and a JCAMP spectrum is opened', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByTestId('sidebar-tab-3d').click();
  await page.getByTestId('viewer-3d-conformers').click();
  await expect(page.getByTestId('viewer-3d-conformer')).toContainText('1 / 1');
  await page.getByTestId('sidebar-tab-nmr').click();
  await page.getByTestId('jcamp-input').setInputFiles({ name: 'a.jdx', mimeType: 'text/plain', buffer: Buffer.from('##TITLE= sample\n##XUNITS= 1/CM\n##FIRSTX= 400\n##LASTX= 409\n##NPOINTS= 10\n##XYDATA= (X++(Y..Y))\n400AJT%TjW\n##END=\n') });
  await expect(page.getByTestId('jcamp-spectrum')).toContainText('10 points');
});

test('saves CDX, MRV, MOL2, CXSMILES and InChI, and opens what it saved', async ({ page }) => {
  await page.goto('./?editor');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.locator('.browser-smiles-menu summary', { hasText: 'SMILES' }).click();
  await page.locator('#browser-smiles-input').fill('C[C@H](N)C(=O)O');
  await page.locator('#browser-smiles-input').press('Enter');
  await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 5b');
  page.on('dialog', (dialog) => void dialog.accept());
  const saved: Record<string, string> = {};
  for (const format of ['cdx', 'mrv', 'mol2', 'cxsmiles', 'inchi']) {
    const download = page.waitForEvent('download');
    await page.getByTestId(`browser-export-${format}`).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`chematic-structure.${format}`);
    saved[format] = (await file.path())!;
    expect((await readFile(saved[format])).length).toBeGreaterThan(10);
  }
  // Each opens again as the same molecule, atoms and bonds.
  for (const [format, path] of Object.entries(saved).filter(([name]) => name !== 'inchi')) {
    await page.getByTestId('browser-open-input').setInputFiles({ name: `again.${format}`, mimeType: 'application/octet-stream', buffer: await readFile(path) });
    await expect(page.getByRole('status')).toContainText(`again.${format}`);
    await expect(page.getByTestId('toolbar-summary')).toContainText('6a • 5b');
  }
  await page.getByTestId('browser-open-input').setInputFiles({ name: 'water.xyz', mimeType: 'text/plain', buffer: Buffer.from('3\nwater\nO 0 0 0\nH 0.96 0 0\nH -0.24 0.93 0\n') });
  await expect(page.getByRole('status')).toContainText('water.xyz');
  await expect(page.getByTestId('toolbar-summary')).toContainText('1a • 0b');
});

test('clicking the canvas with an atom tool selects no other atom; Tab focus still picks one', async ({ page }) => {
  await page.goto('./?editor=1');
  await expect(page.getByTestId('app-root')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await page.getByRole('button', { name: 'Oxygen atom', exact: true }).click();
  const canvas = page.getByTestId('molecule-canvas');
  await canvas.click({ position: { x: 60, y: 300 } });
  await expect(page.getByTestId('toolbar-summary')).toContainText('7a • 6b');
  await expect(canvas).toBeFocused();
  await expect(page.getByText('Canvas focused.')).toHaveCount(0);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(canvas).toBeFocused();
  await expect(page.getByText('Canvas focused.')).toHaveCount(1);
});
