import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

async function registerAndLogin(page: any, name: string, password: string) {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@test.local`;
  // Use API-based registration to avoid UI rate limiting (AUTH_RATE_LIMIT=10/min)
  const regRes = await page.request.post('/api/auth/register', {
    data: { email, name, password },
  });
  if (regRes.status() !== 201 && regRes.status() !== 200) {
    const body = await regRes.json().catch(() => ({}));
    throw new Error(`Registration failed: ${regRes.status()} ${JSON.stringify(body)}`);
  }
  const loginRes = await page.request.post('/api/auth/login', {
    data: { email, password },
  });
  if (loginRes.status() !== 200) {
    throw new Error(`Login failed: ${loginRes.status()}`);
  }
  const body = await loginRes.json();
  const token = body.token || body.accessToken;
  if (!token) throw new Error('No token in login response');
  await page.context().addInitScript((t) => {
    localStorage.setItem('automate_token', t);
  }, token);
  await page.goto('/');
  await expect(page.locator('input[type="email"]')).not.toBeVisible({ timeout: 15000 });
}

test.describe.serial('Workflow Canvas', () => {
  const password = 'StrongPassword123!';

  test.beforeEach(async ({ page }) => {
    await registerAndLogin(page, 'E2E Canvas User', password);
  });

  test('should load the dashboard after login', async ({ page }) => {
    await expect(page.locator('div.app-shell').first()).toBeVisible({ timeout: 10000 });
  });

  test('should show dashboard workspace', async ({ page }) => {
    await expect(page.locator('div.workspace').first()).toBeVisible({ timeout: 10000 });
  });
});
