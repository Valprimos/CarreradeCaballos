const { test, expect } = require('@playwright/test');
const { sembrar, conAjustes, sinRedExterna, abrirPartidaRapida } = require('./ayudas');

// Pulsar fuera de un menú (cualquier diálogo) lo cierra, igual que la cruz.
test.beforeEach(async ({ page }) => { await sinRedExterna(page); });

for (const [nombre, viewport] of [['escritorio', { width: 1280, height: 720 }], ['móvil en vertical', { width: 390, height: 797 }], ['móvil en horizontal', { width: 844, height: 390 }]]) {
  test.describe(nombre, () => {
    test.use({ viewport });

    test('Ajustes se cierra al pulsar fuera, pero no al pulsar dentro', async ({ page }) => {
      await page.goto('/');
      await page.click('#btnAjustes');
      await expect(page.locator('#dAjustes')).toHaveAttribute('open', '');
      await page.locator('#dAjustes h2').first().click();                           // dentro: no se cierra
      await expect(page.locator('#dAjustes')).toHaveAttribute('open', '');
      await page.mouse.click(2, 2);                                                   // fuera: se cierra
      await expect(page.locator('#dAjustes')).not.toHaveAttribute('open', '');
    });

    test('Créditos se cierra al pulsar fuera', async ({ page }) => {
      await page.goto('/');
      await page.click('#credBtn');
      await expect(page.locator('#cred')).toHaveAttribute('open', '');
      await page.mouse.click(2, 2);
      await expect(page.locator('#cred')).not.toHaveAttribute('open', '');
    });

    test('la confirmación de salir se cancela al pulsar fuera y la partida sigue', async ({ page }) => {
      await sembrar(page, conAjustes({ auto: false }));
      await abrirPartidaRapida(page);
      if (await page.evaluate(() => !document.getElementById('giro').hidden)) await page.click('#giroOk');
      await page.click('#salir');
      await expect(page.locator('#dConf')).toHaveAttribute('open', '');
      await page.mouse.click(2, 2);
      await expect(page.locator('#dConf')).not.toHaveAttribute('open', '');
      await expect(page.locator('#deck')).toBeVisible();                              // no salió de la partida
    });
  });
}

test.describe('escritorio', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('el toque que cierra el menú no se cuela al botón que hay debajo', async ({ page }) => {
    await page.goto('/');
    await page.click('#btnAjustes');
    const c = await page.locator('#credBtn').evaluate(e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await page.mouse.click(c[0], c[1]);                                             // justo encima del botón Créditos, que está detrás del menú
    await expect(page.locator('#dAjustes')).not.toHaveAttribute('open', '');
    await page.waitForTimeout(300);
    await expect(page.locator('#cred')).not.toHaveAttribute('open', '');
  });

  test('arrastrar un deslizador y soltar fuera del menú no lo cierra', async ({ page }) => {
    await page.goto('/');
    await page.click('#btnAjustes');
    await page.locator('#ajPasosRapida').scrollIntoViewIfNeeded();
    const v = await page.locator('#ajPasosRapida').boundingBox();
    await page.mouse.move(v.x + v.width / 2, v.y + v.height / 2);
    await page.mouse.down();
    await page.mouse.move(v.x + v.width / 2 + 40, v.y + v.height / 2, { steps: 4 });
    await page.mouse.move(2, 2, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    await expect(page.locator('#dAjustes')).toHaveAttribute('open', '');
  });
});
