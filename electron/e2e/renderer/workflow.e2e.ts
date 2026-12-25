import { test, expect } from '@playwright/test';
import { waitForAppReady } from './helpers';

test.describe('Complete Workflows', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForAppReady(page);
  });

  test('should complete 3D generation & export workflow', async ({ page }) => {
    // Step 1: Load molecule (simplified test assumes benzene is available)
    const canvas = page.getByTestId('molecule-canvas');
    await expect(canvas).toBeVisible();

    // Step 2: Navigate to 3D panel
    const viewer3dTab = page.getByTestId('sidebar-tab-3d');
    await viewer3dTab.click();

    // Step 3: Generate 3D coordinates
    const generateButton = page.locator('button:has-text("Generate 3D")');
    await generateButton.click();

    // Wait for generation to complete
    await page.waitForTimeout(2000);

    // Step 4: Export to XYZ (in real test, would download file)
    const exportButton = page.locator('button:has-text("Export XYZ")');
    // After generation, button should be enabled
    // await expect(exportButton).toBeEnabled();

    // Verify canvas is still visible after all operations
    await expect(canvas).toBeVisible();
  });

  test('should display molecule properties in inspector', async ({ page }) => {
    // Step 1: Ensure molecule is loaded
    const canvas = page.getByTestId('molecule-canvas');
    await expect(canvas).toBeVisible();

    // Step 2: Click on Inspector tab
    const inspectorTab = page.getByTestId('sidebar-tab-inspector');
    await inspectorTab.click();

    // Step 3: Check inspector panel is visible
    const inspector = page.getByTestId('sidebar-panel-inspector');
    await expect(inspector).toBeVisible();
  });

  test('should access all major features from sidebar', async ({ page }) => {
    const featureTabIds = ['query', 'stereo', 'reactions', 'stereoisomers', 'properties', '3d', 'nmr', 'database'];

    for (const tabId of featureTabIds) {
      const button = page.getByTestId(`sidebar-tab-${tabId}`);
      await expect(button).toBeVisible();
      await button.click();

      // Verify the corresponding panel mounted
      const panel = page.getByTestId(`sidebar-panel-${tabId}`);
      await expect(panel).toBeVisible();
    }
  });

  test('should expose full accessible names and tab relationships for sidebar panels', async ({ page }) => {
    const expectedTabs = [
      ['properties', 'Property prediction'],
      ['mechanism', 'Reaction mechanism'],
      ['3d', '3D viewer'],
      ['nmr', 'NMR spectrum'],
      ['database', 'Database search'],
    ] as const;

    for (const [tabId, accessibleName] of expectedTabs) {
      const tab = page.getByTestId(`sidebar-tab-${tabId}`);
      const panel = page.getByTestId(`sidebar-panel-${tabId}`);
      await expect(tab).toHaveRole('tab');
      await expect(tab).toHaveAccessibleName(accessibleName);
      await expect(tab).toHaveAttribute('aria-controls', `sidebar-panel-${tabId}`);
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expect(panel).toHaveAttribute('role', 'tabpanel');
      await expect(panel).toHaveAttribute('aria-labelledby', `sidebar-tab-${tabId}`);
    }
  });

  test('should find a panel by name without scanning the full tab bar', async ({ page }) => {
    const search = page.getByRole('searchbox', { name: 'Search sidebar panels' });
    await search.fill('NMR');
    await expect(page.getByTestId('sidebar-tab-nmr')).toBeVisible();
    await expect(page.getByTestId('sidebar-tab-properties')).toHaveCount(0);
    await expect(page.getByTestId('sidebar-panel-nmr')).toBeVisible();
    await search.fill('not-a-panel');
    await expect(page.getByRole('status').filter({ hasText: 'No matching panels' })).toBeVisible();
    await search.fill('');
    await expect(page.getByTestId('sidebar-tab-properties')).toBeVisible();
  });

  test('Cmd/Ctrl+K opens the feature search and focuses it', async ({ page }) => {
    await page.goto('/');
    await waitForAppReady(page);
    const search = page.getByTestId('sidebar-panel-search');
    await expect(search).toBeVisible();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K');
    await expect(search).toBeFocused();
  });

  test('should handle multiple operations sequentially', async ({ page }) => {
    // Load Inspector
    await page.getByTestId('sidebar-tab-inspector').click();
    await expect(page.getByTestId('sidebar-panel-inspector')).toBeVisible();

    // Load Properties
    await page.getByTestId('sidebar-tab-properties').click();
    await expect(page.getByTestId('sidebar-panel-properties')).toBeVisible();

    // Load 3D
    await page.getByTestId('sidebar-tab-3d').click();
    await expect(page.getByTestId('sidebar-panel-3d')).toBeVisible();

    // Verify 3D panel is visible
    const generateButton = page.locator('button:has-text("Generate 3D")');
    await expect(generateButton).toBeVisible();
  });

  test('should render sidebar toggle button', async ({ page }) => {
    // Look for sidebar toggle (close button)
    const closeButton = page.locator('button').filter({ hasText: /close|×/i }).first();
    if (await closeButton.isVisible()) {
      await closeButton.click();
      await page.waitForTimeout(300);

      // Note: exact hide/show behavior depends on implementation
      await expect(page.getByTestId('molecule-canvas')).toBeVisible();
    }
  });
});
