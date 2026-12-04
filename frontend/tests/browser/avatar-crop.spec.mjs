import { test, expect } from '@playwright/test';
for (const mobile of [false, true]) {
  test(`avatar crop apply/cancel and controls ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1000, height: 800 });
    await page.goto('/');
    await page.evaluate(async () => {
      const { default: React } = await import('/node_modules/.vite/deps/react.js');
      const { default: { createRoot } } = await import('/node_modules/.vite/deps/react-dom_client.js');
      const { default: Crop } = await import('/src/components/AvatarCropDialog.jsx');
      const fixture = document.createElement('canvas'); fixture.width = 600; fixture.height = 300;
      const ctx = fixture.getContext('2d'); ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 300, 300); ctx.fillStyle = 'blue'; ctx.fillRect(300, 0, 300, 300);
      const host = document.createElement('div'); document.body.replaceChildren(host);
      window.cropResults = [];
      createRoot(host).render(React.createElement(Crop, { source: fixture.toDataURL(), palette: { panelBg: '#081a38', text: 'white', border: '#13294d' }, onApply: value => window.cropResults.push(value), onCancel: () => window.cropResults.push('cancel') }));
    });
    const dialog = page.getByRole('dialog'); await expect(dialog).toBeVisible();
    await expect(page.getByRole('button', { name: 'Применить', exact: true })).toBeEnabled();
    const before = await page.locator('canvas').evaluate(c => c.toDataURL());
    await page.getByRole('slider').fill('2');
    const preview = page.locator('canvas');
    await preview.dispatchEvent('pointerdown', { pointerId: 1, pointerType: mobile ? 'touch' : 'mouse', clientX: 100, clientY: 100 });
    await preview.dispatchEvent('pointermove', { pointerId: 1, pointerType: mobile ? 'touch' : 'mouse', clientX: 160, clientY: 100 });
    await preview.dispatchEvent('pointerup', { pointerId: 1 });
    await page.locator('canvas').focus(); await page.keyboard.press('ArrowRight');
    await page.getByRole('button', { name: 'Повернуть на 90°' }).click();
    expect(await page.locator('canvas').evaluate(c => c.toDataURL())).not.toBe(before);
    await page.screenshot({ path: 'test-results/avatar-crop-' + (mobile ? 'mobile' : 'desktop') + '.png' });
    await page.getByRole('button', { name: 'Применить', exact: true }).click();
    expect(await page.evaluate(() => window.cropResults[0])).toMatch(/^data:image\/png;base64,/);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.cropResults.at(-1))).toBe('cancel');
    await expect(dialog).toHaveJSProperty('open', true);
  });
}
