import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

let sharedToken: string | null = null;

async function registerAndLogin(page: any, name: string, password: string) {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@test.local`;
  // Use API-based registration to avoid UI rate limiting (AUTH_RATE_LIMIT=10/min)
  const regRes = await page.request.post('/api/auth/register', {
    data: { email, name, password },
  });
  if (regRes.status() !== 201 && regRes.status() !== 200) {
    throw new Error(`Registration failed: ${regRes.status()}`);
  }
  // Login via API to obtain token
  const loginRes = await page.request.post('/api/auth/login', {
    data: { email, password },
  });
  if (loginRes.status() !== 200) {
    throw new Error(`Login failed: ${loginRes.status()}`);
  }
  const body = await loginRes.json();
  const token = body.token || body.accessToken;
  if (!token) throw new Error('No token in login response');
  // Set token in localStorage before navigating so the app authenticates on load
  await page.context().addInitScript((t) => {
    localStorage.setItem('automate_token', t);
  }, token);
  sharedToken = token;
  await page.goto('/');
  await expect(page.locator('input[type="email"]')).not.toBeVisible({ timeout: 15000 });
}

async function loginWithToken(page: any, token: string) {
  await page.context().addInitScript((t) => {
    localStorage.setItem('automate_token', t);
  }, token);
  await page.goto('/');
  await expect(page.locator('input[type="email"]')).not.toBeVisible({ timeout: 15000 });
}

test.describe.serial('Workflows', () => {
  const password = 'StrongPassword123!';

  test.beforeEach(async ({ page }) => {
    if (sharedToken) {
      await loginWithToken(page, sharedToken);
    } else {
      await registerAndLogin(page, 'E2E Workflow User', password);
    }
  });

  test('should load the dashboard after login', async ({ page }) => {
    await expect(page.locator('div.app-shell').first()).toBeVisible({ timeout: 10000 });
  });

  test('should list existing starter workflows', async ({ page }) => {
    await expect(page.getByRole('button', { name: /Manual Data Transform/ })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Webhook Order Receiver/ })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Scheduled Health Check/ })).toBeVisible({ timeout: 15000 });
  });
});
