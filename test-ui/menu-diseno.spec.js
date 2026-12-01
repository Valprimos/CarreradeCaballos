const { test, expect } = require('@playwright/test');
const { sinRedExterna } = require('./ayudas');

// Cómo se ve la pantalla de inicio en cada tamaño: el título grande, el logo separado de las cartas, sin hueco muerto abajo y Créditos arriba.
const PANTALLAS = [
  ['escritorio 1280×720', { width: 1280, height: 720 }, { titulo: 80, carta: 150, logo: 44, boton: 40, ritmo: true, maxAbajo: 100, cabe: true }],
  ['escritorio 1280×800', { width: 1280, height: 800 }, { titulo: 90, carta: 165, logo: 46, boton: 44, ritmo: true, maxAbajo: 100, cabe: true }],
  ['escritorio 1600×1001', { width: 1600, height: 1001 }, { titulo: 110, carta: 205, logo: 58, boton: 52, ritmo: true, maxAbajo: 100, cabe: true }],
  ['escritorio 1920×1080', { width: 1920, height: 1080 }, { titulo: 120, carta: 225, logo: 64, boton: 58, ritmo: true, maxAbajo: 100, cabe: true }],
  ['iPhone en horizontal 844×390', { width: 844, height: 390 }, { titulo: 38, carta: 64, logo: 34, boton: 0, ritmo: false, maxAbajo: 45, cabe: true }],
  ['iPhone pequeño en horizontal 667×375', { width: 667, height: 375 }, { titulo: 34, carta: 52, logo: 34, boton: 0, ritmo: false, maxAbajo: 45, cabe: true }],
  ['iPhone SE antiguo en horizontal 568×320', { width: 568, height: 320 }, { titulo: 26, carta: 42, logo: 30, boton: 0, ritmo: false, maxAbajo: 45, cabe: true }],
  ['iPhone en vertical 390×797', { width: 390, height: 797 }, { titulo: 40, carta: 0, logo: 34, boton: 0, ritmo: false, maxAbajo: 45, cabe: false }]
];

for (const [nombre, viewport, esperado] of PANTALLAS) {
  test.describe(nombre, () => {
    test.use({ viewport });
    test.beforeEach(async ({ page }) => { await sinRedExterna(page); await page.goto('/'); await expect(page.locator('#vMenu')).toBeVisible();
      // espera a que termine la animación de entrada del menú (desplaza los elementos unos píxeles y cuenta como desbordamiento mientras dura)
      await page.evaluate(() => Promise.all(document.getElementById('vMenu').getAnimations({ subtree: true }).filter(a => isFinite(a.effect.getComputedTiming().endTime)).map(a => a.finished.catch(() => 0))));
    });

    test('título grande, logo separado de las cartas y sin hueco muerto abajo', async ({ page }) => {
      const d = await page.evaluate(() => {
        const r = s => document.querySelector(s).getBoundingClientRect();
        const cartas = [...document.querySelectorAll('#vMenu .fan .fc')].map(c => c.getBoundingClientRect().top);
        return { titulo: parseFloat(getComputedStyle(document.querySelector('#vMenu h1')).fontSize), huecoLogoCartas: Math.min(...cartas) - r('#marca').bottom,
                 huecoAbajo: innerHeight - r('#vMenu .modos').bottom, alto: document.documentElement.scrollHeight - innerHeight,
                 cortados: [...document.querySelectorAll('#vMenu .modo .desc')].filter(e => getComputedStyle(e).display !== 'none' && e.scrollHeight > e.clientHeight + 1).length,
                 carta: document.querySelector('#vMenu .fan .fc').offsetWidth, logo: r('.top .logo').height,
                 huecoHeroModos: r('#vMenu .modos').top - r('#vMenu .hero').bottom, boton: r('.top #credBtn').height, arriba: r('#vMenu .hero').top - r('.top').bottom, medio: r('#vMenu .modos').top - r('#vMenu .hero').bottom, abanicoSobreTitulo: r('#vMenu .fan').bottom <= r('#vMenu h1').top + 6, tituloSobreModos: r('#vMenu h1').bottom <= r('#vMenu .modos').top };
      });
      expect(d.carta, 'tamaño de las cartas del abanico').toBeGreaterThanOrEqual(esperado.carta);
      expect(d.logo, 'tamaño del CC de arriba').toBeGreaterThanOrEqual(esperado.logo);
      expect(d.boton, 'Ajustes y Créditos son botones cómodos de pulsar').toBeGreaterThanOrEqual(esperado.boton);
      if (esperado.ritmo) {
        expect(Math.abs(d.arriba - d.medio), 'mismo hueco arriba y entre el título y las tarjetas').toBeLessThanOrEqual(3);
        expect(Math.abs(d.huecoAbajo - d.medio), 'y el mismo hueco abajo').toBeLessThanOrEqual(4);
        expect(d.medio, 'ningún hueco queda pegado').toBeGreaterThanOrEqual(8);
      }
      expect(d.cortados, 'ninguna descripción de modo queda cortada').toBe(0);
      expect(d.abanicoSobreTitulo, 'abanico arriba y título debajo (el formato de siempre)').toBe(true);
      expect(d.tituloSobreModos).toBe(true);
      expect(d.titulo, 'tamaño del título').toBeGreaterThanOrEqual(esperado.titulo);
      expect(d.huecoLogoCartas, 'el logo no toca las cartas').toBeGreaterThanOrEqual(10);
      if (esperado.cabe) {
        expect(d.alto, 'todo cabe sin bajar').toBeLessThanOrEqual(1);
        expect(d.huecoAbajo, 'las tarjetas llegan abajo: sin hueco muerto debajo').toBeLessThan(esperado.maxAbajo);
        expect(d.huecoHeroModos, 'y no se pegan al título').toBeGreaterThanOrEqual(8);
      }
    });

    test('al bajar hasta el final, no queda hueco debajo de las tarjetas', async ({ page }) => {
      await page.evaluate(() => window.scrollTo(0, 99999));
      const hueco = await page.evaluate(() => innerHeight - document.querySelector('#vMenu .modos').getBoundingClientRect().bottom);
      expect(hueco).toBeLessThan(esperado.maxAbajo);
    });

    test('Créditos está arriba a la derecha (un toque desde el inicio) y ya no hay pie de página', async ({ page }) => {
      expect(await page.locator('footer.foot').count()).toBe(0);
      const cred = page.locator('.top #credBtn');
      await expect(cred).toBeVisible();
      const caja = await cred.evaluate(e => { const r = e.getBoundingClientRect(), t = document.querySelector('.top').getBoundingClientRect(); return { derecha: t.right - r.right, arriba: r.top - t.top }; });
      expect(caja.derecha, 'pegado al borde derecho de la barra').toBeLessThan(4);
      expect(caja.arriba).toBeLessThan(30);
      await cred.click();
      await expect(page.locator('#cred')).toHaveAttribute('open', '');
      await page.keyboard.press('Escape');
      await expect(page.locator('#cred')).not.toHaveAttribute('open', '');
    });

    test('Créditos solo se ve en el inicio: en las demás pantallas sale «Menú principal»', async ({ page }) => {
      await page.click('.modo[data-modo="rapida"]');
      await expect(page.locator('#credBtn')).toBeHidden();
      await expect(page.locator('#btnMenu')).toBeVisible();
      await page.click('#btnMenu');
      await expect(page.locator('#credBtn')).toBeVisible();
      await expect(page.locator('#btnMenu')).toBeHidden();
    });
  });
}
