import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe.serial('Authentication', () => {
  const uniqueEmail = `e2e-${Date.now()}@test.local`;
  const password = 'StrongPassword123!';

  test('should load the login page', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toContainText('Build, trace & ship intelligent workflows');
    await expect(page.getByRole('button', { name: 'Sign In', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create Account', exact: true }).first()).toBeVisible();
  });

  test('should register a new user', async ({ page }) => {
    // Use API-based registration to avoid UI rate limiting (AUTH_RATE_LIMIT=10/min)
    const regRes = await page.request.post('/api/auth/register', {
      data: { email: uniqueEmail, name: 'E2E Test User', password },
    });
    if (regRes.status() !== 201 && regRes.status() !== 200) {
      const body = await regRes.json().catch(() => ({}));
      throw new Error(`Registration failed: ${regRes.status()} ${JSON.stringify(body)}`);
    }
    const body = await regRes.json();
    const token = body.token || body.accessToken;
    if (!token) throw new Error('No token in registration response');
    // Set token so the app authenticates on load
    await page.context().addInitScript((t) => {
      localStorage.setItem('automate_token', t);
    }, token);
    await page.goto('/');
    // Auth form should disappear after successful registration
    await expect(page.locator('input[type="email"]')).not.toBeVisible({ timeout: 15000 });
  });

  test('should reject invalid login', async ({ page }) => {
    await page.goto('/');
    await page.locator('input[type="email"]').fill('nonexistent@test.local');
    await page.locator('input[type="password"]').fill('WrongPassword123!');
    await page.getByRole('button', { name: 'Sign In to Workspace', exact: true }).click();
    await expect(page.locator('.vigna-error-banner, .exec-error')).toBeVisible();
  });

  test('should log in and persist session', async ({ page }) => {
    await page.goto('/');
    await page.locator('input[type="email"]').fill(uniqueEmail);
    await page.locator('input[type="password"]').fill(password);
    await page.getByRole('button', { name: 'Sign In to Workspace', exact: true }).click();
    // Auth form should disappear after successful login
    await expect(page.locator('input[type="email"]')).not.toBeVisible();
    // Session persists on refresh
    await page.reload();
    await expect(page.locator('input[type="email"]')).not.toBeVisible();
  });
});
