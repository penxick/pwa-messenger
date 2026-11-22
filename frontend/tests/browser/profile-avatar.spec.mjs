import { expect, test } from '@playwright/test';

test('avatar file selection flows through crop, profile save, same-tab reopen and reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = { id: 1, username: 'Avatar Owner', publicId: 'avatar_owner', email: 'avatar_owner@gmail.test' };
  let persisted = { ...owner, bio: '', birthDate: null, avatarUrl: null };
  const reads = [];
  const writes = [];

  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-avatar-session');
  }, owner);
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/users/1/profile' && route.request().method() === 'GET') {
      reads.push(true);
      return route.fulfill({ json: persisted });
    }
    if (url.pathname === '/api/users/1/profile' && route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON();
      writes.push(body);
      persisted = { ...persisted, ...body };
      return route.fulfill({ json: persisted });
    }
    return route.fulfill({ json: {} });
  });

  const imageData = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 120;
    const context = canvas.getContext('2d');
    context.fillStyle = '#e83b66'; context.fillRect(0, 0, 120, 120);
    context.fillStyle = '#397be8'; context.fillRect(120, 0, 120, 120);
    return canvas.toDataURL('image/png');
  });
  await page.goto('/profile');
  await expect(page.getByPlaceholder('Введите имя')).toHaveValue(owner.username);
  await page.getByRole('button', { name: 'Изм.', exact: true }).click();
  await page.getByTitle('Изменить аватар').click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'avatar.png', mimeType: 'image/png', buffer: Buffer.from(imageData.split(',')[1], 'base64'),
  });
  const crop = page.getByRole('dialog', { name: 'Фото профиля' });
  await expect(crop).toBeVisible();
  await crop.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(page.locator('img[alt="avatar"]').first()).toHaveAttribute('src', /^data:image\/png;base64,/);
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByText('Профиль сохранён', { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].avatarUrl).toMatch(/^data:image\/png;base64,/);

  await page.getByRole('button', { name: '←' }).click();
  await expect(page.getByRole('button', { name: /Профиль/ })).toBeVisible();
  await page.getByRole('button', { name: /Профиль/ }).click();
  await expect(page.locator('img[alt="avatar"]').first()).toHaveAttribute('src', /^data:image\/png;base64,/);
  expect(reads).toHaveLength(1);

  await page.evaluate(() => localStorage.removeItem('penx_visible_cache_v2_1_profile'));
  await page.reload();
  await expect(page.locator('img[alt="avatar"]').first()).toHaveAttribute('src', /^data:image\/png;base64,/);
  expect(reads.length).toBeGreaterThanOrEqual(2);
});
