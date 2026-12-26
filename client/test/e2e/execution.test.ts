import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

async function registerAndLogin(page: any, name: string, password: string) {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@test.local`;
  await page.goto('/');
  await page.getByRole('button', { name: 'Create Account', exact: true }).first().click();
  await page.locator('input[placeholder="Alex Johnson"]').fill(name);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: 'Create Account', exact: true }).last().click();
  await expect(page.locator('input[type="email"]')).not.toBeVisible({ timeout: 15000 });
}

test.describe.serial('Workflow Execution', () => {
  const password = 'StrongPassword123!';

  test.beforeEach(async ({ page }) => {
    await registerAndLogin(page, 'E2E Exec User', password);
  });

  test('should load dashboard after login', async ({ page }) => {
    await expect(page.locator('div.app-shell').first()).toBeVisible({ timeout: 10000 });
  });

  test('should be authenticated (no login form)', async ({ page }) => {
    await expect(page.locator('input[type="email"]')).not.toBeVisible({ timeout: 10000 });
  });
});
