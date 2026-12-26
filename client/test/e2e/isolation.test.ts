import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

async function login(page: any, email: string, password: string) {
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign In to Workspace', exact: true }).click();
  await expect(page.locator('input[type="email"]')).not.toBeVisible({ timeout: 15000 });
}

async function getToken(page: any): Promise<string> {
  return await page.evaluate(() => localStorage.getItem('automate_token'));
}

test.describe.serial('Multi-Tenant Isolation', () => {
  const password = 'StrongPassword123!';
  const emailA = `e2e-iso-a-${Date.now()}@test.local`;
  const emailB = `e2e-iso-b-${Date.now()}@test.local`;

  test('User A cannot access User B workflows', async ({ page, request }) => {
    // Register User A via UI
    await page.goto('/');
    await page.getByRole('button', { name: 'Create Account', exact: true }).first().click();
    await page.locator('input[placeholder="Alex Johnson"]').fill('User A');
    await page.locator('input[type="email"]').fill(emailA);
    await page.locator('input[type="password"]').fill(password);
    await page.getByRole('button', { name: 'Create Account', exact: true }).last().click();
    await expect(page.locator('input[type="email"]')).not.toBeVisible({ timeout: 15000 });

    // User A creates a workflow via API
    const tokenA = await getToken(page);
    const wfRes = await request.post('http://localhost:3001/api/workflows', {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      data: {
        name: "User A's Private Workflow",
        active: true,
        nodes: [{ id: 'n1', type: 'trigger', position: { x: 0, y: 0 }, data: { kind: 'trigger:manual', label: 'Manual' } }],
        edges: [],
      },
    });
    expect(wfRes.ok()).toBe(true);
    const wfA = await wfRes.json();

    // Log out User A by clearing localStorage
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.locator('input[type="email"]')).toBeVisible({ timeout: 15000 });

    // Register User B via UI
    await page.getByRole('button', { name: 'Create Account', exact: true }).first().click();
    await page.locator('input[placeholder="Alex Johnson"]').fill('User B');
    await page.locator('input[type="email"]').fill(emailB);
    await page.locator('input[type="password"]').fill(password);
    await page.getByRole('button', { name: 'Create Account', exact: true }).last().click();
    await expect(page.locator('input[type="email"]')).not.toBeVisible({ timeout: 15000 });

    // User B tries to access User A's workflow via API - should fail
    const tokenB = await getToken(page);
    const wfBRes = await request.get(`http://localhost:3001/api/workflows/${wfA.id}`, {
      headers: {
        Authorization: `Bearer ${tokenB}`,
      },
    });
    expect(wfBRes.status()).toBe(404);

    // User B's workflow list should not contain User A's workflow
    const listRes = await request.get('http://localhost:3001/api/workflows', {
      headers: {
        Authorization: `Bearer ${tokenB}`,
      },
    });
    const workflows = await listRes.json();
    const userAWorkflow = (workflows as any[]).find((w: any) => w.id === wfA.id);
    expect(userAWorkflow).toBeUndefined();
  });
});
