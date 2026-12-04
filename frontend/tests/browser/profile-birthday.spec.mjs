import { expect, test } from '@playwright/test';

test('future birthday is rejected before PATCH and a valid leap day still saves', async ({ page }) => {
  const owner = { id: 1, username: 'Birthday Owner', publicId: 'birthday_owner' };
  let persisted = { ...owner, bio: 'Synthetic biography', birthDate: '2000-02-29', avatarUrl: null };
  const writes = [];
  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-birthday-session');
  }, owner);
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/users/1/profile' && route.request().method() === 'GET')
      return route.fulfill({ json: persisted });
    if (url.pathname === '/api/users/1/profile' && route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON();
      writes.push(body);
      persisted = { ...persisted, ...body };
      return route.fulfill({ json: persisted });
    }
    return route.fulfill({ json: {} });
  });

  await page.goto('/profile');
  const dateInput = page.locator('input[type="date"]');
  const [today, tomorrow] = await page.evaluate(() => {
    const format = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')].join('-');
    const today = new Date();
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    return [format(today), format(tomorrow)];
  });
  await expect(dateInput).toHaveAttribute('max', today);
  await page.getByRole('button', { name: 'Изм.', exact: true }).click();
  await dateInput.fill(tomorrow);
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Дата рождения не может быть в будущем');
  expect(writes).toHaveLength(0);
  expect(persisted.birthDate).toBe('2000-02-29');

  await dateInput.fill('2024-02-29');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByText('Профиль сохранён', { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].birthDate).toBe('2024-02-29');
});
