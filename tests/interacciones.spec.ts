// Pruebas de clic del kit base.
// Cada prueba hace clic y MIRA EL EFECTO: que el menú abra y cierre, que la página suba, que el tema
// se guarde, que el idioma cambie. No basta con que el botón exista: un botón de
// subir pasó 34 pruebas y no subía, porque apuntaba a un #id del header pegado arriba.
// También: el desplegable del menú de escritorio aguanta un recorrido del mouse en diagonal
// y se cierra al salir, y cada botón flotante sale solo en los anchos de KIT.flotantes.
import { test, expect, type Page } from "@playwright/test";
import { paginas } from "./utilidades";

// ── Ajustar a cada proyecto ───────────────────────────────────────────────────────────────
// Selectores del kit base. Si la web no lleva una pieza, poner null y anotar el motivo en el
// prompt maestro: la prueba sale como «omitida» con ese motivo en vez de fallar.
const KIT = {
  menu: "button[aria-controls][aria-expanded]", // botón del menú del teléfono (aria-controls = id del menú)
  tema: "[data-theme-toggle]" as string | null, // botón claro/oscuro; null si la web tiene un solo tema
  idioma: "header a[hreflang]" as string | null, // enlace al otro idioma; null si la web es de un idioma
  subir: "[data-back-top]", // botón «volver arriba»
  // Pantalla de carga de la primera visita (patrones.md); si la web no lleva, el selector no encuentra nada y no espera.
  carga: "[data-site-loader], .carga",
  // Botón que abre un desplegable en el menú de escritorio (aria-controls = id del panel); null si el menú no tiene.
  desplegable: null as string | null, // el menú de willnet.dev son enlaces directos, sin desplegable
  desplegableCierraAlSalir: true, // el panel se cierra al sacar el mouse (false si solo cierra con clic o Escape)
  // Botones flotantes y en qué anchos deben verse (px, ambos incluidos), con la página ya bajada.
  // Kit de WillNet: WhatsApp flotante abajo a la izquierda + «volver arriba»; nunca una barra fija abajo.
  // Si un canal flotante solo va en el teléfono, p. ej. { …, hasta: 1099 }. Cada flotante lleva data-flotante="<nombre>".
  flotantes: [
    { nombre: "WhatsApp", selector: "[data-wa-fab] a", desde: 0, hasta: Infinity },
    { nombre: "volver arriba", selector: "[data-back-top]", desde: 0, hasta: Infinity },
  ] as { nombre: string; selector: string; desde: number; hasta: number }[],
  anchosFlotantes: [320, 390, 768, 1100, 1440], // anchos donde se mira la tabla de arriba
};
const PAGINA = "/"; // página donde se prueba el kit (normalmente la de inicio)
// Canales que deben salir una sola vez a la vista (regla «una salida por canal»).
const CANALES: Record<string, string> = {
  WhatsApp: 'a[href*="wa.me"], a[href*="api.whatsapp.com"]',
  Instagram: 'a[href*="instagram.com"]',
  TikTok: 'a[href*="tiktok.com"]',
  YouTube: 'a[href*="youtube.com"]',
  Facebook: 'a[href*="facebook.com"]',
};
// Contenedores donde repetir un canal está bien (menú del teléfono, visor de videos…).
const REPETIDO_PERMITIDO = "[data-permitir-repetido], dialog, [aria-hidden='true']";
// Tamaño mínimo de lo que se toca en el teléfono (pauta 4 de diseno-sin-plantilla.md §6).
// Un elemento más chico a propósito se marca con data-permitir-pequeno y el motivo en el prompt maestro.
const MINIMO_TOQUE = 44;
// ──────────────────────────────────────────────────────────────────────────────────────────

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

/**
 * Abre una página y espera a que se quite la pantalla de carga: mientras está, tapa todo y las pruebas
 * medirían la pantalla de carga en vez de la web (willnet.dev, 2026-12-30). Si no se quita sola, falla.
 */
async function abrirPagina(page: Page, ruta: string) {
  await page.goto(ruta);
  await expect(page.locator(KIT.carga).filter({ visible: true }), "La pantalla de carga no se quitó sola")
    .toHaveCount(0, { timeout: 15_000 });
}

/**
 * Corre en la página. ¿Algo fijo o pegado (header, WhatsApp, «volver arriba») tapa el elemento?
 * Sin id mira el foco del teclado (su centro); con id mira el destino de un ancla (su primer título,
 * cerca del borde de arriba). Devuelve qué lo tapa, o null.
 */
function tapado(id: string | null): string | null {
  const nombre = (n: Element) =>
    n.tagName.toLowerCase() + (n.id ? `#${n.id}` : n.classList[0] ? `.${n.classList[0]}` : "");
  const destino = id ? document.getElementById(id) : document.activeElement;
  if (!destino || destino === document.body) return null;
  const el = id ? (destino.querySelector("h1, h2, h3, h4") ?? destino) : destino;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null; // oculto a la vista (enlace «saltar al contenido» sin foco)
  const x = Math.min(Math.max(r.left + Math.min(r.width / 2, 40), 1), innerWidth - 1);
  const y = id ? r.top + Math.min(8, r.height / 2) : r.top + r.height / 2;
  if (y < 0 || y > innerHeight) return null; // fuera de la pantalla: no es un tapado
  const encima = document.elementFromPoint(x, y);
  if (!encima || el.contains(encima) || encima.contains(el)) return null;
  for (let n: Element | null = encima; n; n = n.parentElement) {
    const posicion = getComputedStyle(n).position;
    if ((posicion === "fixed" || posicion === "sticky") && !n.contains(el)) return `${nombre(el)} tapado por ${nombre(n)}`;
  }
  return null;
}

/** Corre en la página: lo que se toca y mide menos de `minimo` px de ancho o de alto. */
function toquesChicos(minimo: number): string[] {
  const selector = [
    "a[href]", "button", "select", "textarea", "summary", '[role="button"]',
    'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])',
    'label:has(> input[type="checkbox"])', 'label:has(> input[type="radio"])', // la casilla se toca por su etiqueta
  ].join(", ");
  const chicos = new Set<string>();
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    if (el.closest('[aria-hidden="true"], [inert], [data-permitir-pequeno]')) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) continue; // oculto a la vista a propósito
    // Un enlace dentro de un texto no cuenta (la pauta WCAG lo exime)
    if (el.tagName === "A" && getComputedStyle(el).display === "inline" && el.closest("p, dd, td, blockquote, figcaption")) continue;
    if (r.width < minimo - 0.5 || r.height < minimo - 0.5) {
      const texto = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
      chicos.add(`«${texto}» ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
  }
  return [...chicos];
}

/**
 * Lo que guarda el tema en <html> (data-tema, data-theme, class="dark", color-scheme). Solo mira nombres de
 * tema: otras clases que entran y salen solas (`wa-seen`, `lenis`) no son un cambio de tema.
 */
async function huellaTema(page: Page) {
  return page.evaluate(() => {
    const h = document.documentElement;
    const deTema = /tema|theme|modo|mode|scheme|dark|light|oscuro|claro/i;
    return JSON.stringify({
      datos: Object.entries(h.dataset).filter(([nombre]) => deTema.test(nombre)).sort(),
      clases: [...h.classList].filter((c) => deTema.test(c)).sort(),
      esquema: h.style.colorScheme,
    });
  });
}

test.describe("Kit base: cada botón hace lo que promete", () => {
  test.beforeEach(async ({ page }) => {
    await abrirPagina(page, PAGINA);
  });

  test("el menú del teléfono abre, Escape lo cierra y devuelve el foco", async ({ page }) => {
    test.skip(!esTelefono(page), "El menú del teléfono se prueba en el iPhone");
    const boton = page.locator(KIT.menu).first();
    await expect(boton, "No se encontró el botón del menú (ajustar KIT.menu)").toBeVisible();
    const id = await boton.getAttribute("aria-controls");
    const menu = page.locator(`#${id}`);
    await boton.click();
    await expect(boton).toHaveAttribute("aria-expanded", "true");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(boton).toHaveAttribute("aria-expanded", "false");
    await expect(boton).toBeFocused();
  });

  test("tocar un enlace del menú lo cierra", async ({ page }) => {
    test.skip(!esTelefono(page), "El menú del teléfono se prueba en el iPhone");
    const boton = page.locator(KIT.menu).first();
    const menu = page.locator(`#${await boton.getAttribute("aria-controls")}`);
    await boton.click();
    const ancla = menu.locator('a[href^="#"]').first();
    if (await ancla.count()) {
      // Web de una página: el enlace lleva a una sección y el menú se cierra en la misma página
      await ancla.click();
      await expect(menu).toBeHidden();
    } else {
      // Web de varias páginas: se toca el primer enlace interno y se mira que lleve a su
      // página con el menú ya cerrado (oculto o con visibility: hidden mientras termina de deslizarse)
      const enlace = menu.locator('a[href^="/"]:visible').first();
      const destino = new URL((await enlace.getAttribute("href"))!, page.url()).pathname;
      await enlace.click();
      await expect.poll(() => new URL(page.url()).pathname, { message: `El enlace no llevó a ${destino}` }).toBe(destino);
      const aLaVista = () =>
        menu.evaluate((m) => {
          const r = m.getBoundingClientRect();
          return m.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && r.width > 0 && r.height > 0
            && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;
        });
      await expect.poll(aLaVista, { message: "El menú sigue a la vista en la página nueva" }).toBe(false);
    }
  });

  test("el tema cambia y se recuerda al recargar", async ({ page }) => {
    test.skip(KIT.tema === null, "La web tiene un solo tema (motivo en el prompt maestro)");
    if (esTelefono(page)) {
      // En el teléfono el botón de tema puede vivir dentro del menú
      const boton = page.locator(KIT.tema!).first();
      if (!(await boton.isVisible())) await page.locator(KIT.menu).first().click();
    }
    const antes = await huellaTema(page);
    await page.locator(`${KIT.tema}:visible`).first().click();
    const despues = await huellaTema(page);
    expect(despues, "El botón de tema no cambió nada en <html>").not.toBe(antes);
    await page.reload();
    expect(await huellaTema(page), "El tema elegido no se recordó al recargar").toBe(despues);
  });

  test("el selector de idioma cambia el idioma de la página", async ({ page }) => {
    test.skip(KIT.idioma === null, "La web es de un solo idioma");
    const enlace = page.locator(`${KIT.idioma}:visible`).first();
    if (!(await enlace.isVisible()) && esTelefono(page)) await page.locator(KIT.menu).first().click();
    const destino = await page.locator(`${KIT.idioma}:visible`).first().getAttribute("hreflang");
    await page.locator(`${KIT.idioma}:visible`).first().click();
    await expect(page.locator("html")).toHaveAttribute("lang", new RegExp(`^${destino}`));
  });

  test("«volver arriba» aparece al bajar y sube de verdad", async ({ page }) => {
    const boton = page.locator(KIT.subir).first();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(boton, "«Volver arriba» no aparece al bajar").toBeVisible();
    await boton.click();
    await expect
      .poll(() => page.evaluate(() => window.scrollY), { message: "La página no subió", timeout: 5000 })
      .toBeLessThan(10);
  });

  test("una salida por canal: cada red o WhatsApp sale una sola vez a la vista", async ({ page }) => {
    const repetidos: string[] = [];
    for (const [canal, selector] of Object.entries(CANALES)) {
      const visibles = await page.locator(selector).evaluateAll(
        (enlaces, permitido) =>
          enlaces.filter((a) => {
            const r = a.getBoundingClientRect();
            const estilo = getComputedStyle(a);
            const seVe = r.width > 0 && r.height > 0 && estilo.visibility !== "hidden" && estilo.display !== "none";
            return seVe && !a.closest(permitido);
          }).length,
        REPETIDO_PERMITIDO,
      );
      if (visibles > 1) repetidos.push(`${canal}: ${visibles} veces`);
    }
    expect(repetidos, `Canales repetidos (marcar con data-permitir-repetido si es a propósito): ${repetidos.join(", ")}`).toEqual([]);
  });
});

// Pautas técnicas del teléfono: también miran el efecto.
test.describe("Pautas del teléfono: nada tapado y todo se puede tocar", () => {
  test("las anclas dejan su título a la vista, no debajo del header", async ({ page }) => {
    await abrirPagina(page, PAGINA);
    const ids = await page.locator('a[href^="#"]').evaluateAll((enlaces) => [
      ...new Set(enlaces.map((a) => a.getAttribute("href")!.slice(1)).filter((id) => id && document.getElementById(id))),
    ]);
    test.skip(!ids.length, "La página no tiene enlaces a secciones");
    const tapados: string[] = [];
    for (const id of ids.slice(0, 12)) {
      await page.evaluate((i) => document.getElementById(i)!.scrollIntoView({ block: "start", behavior: "instant" }), id);
      await page.waitForTimeout(150); // deja que el scroll suave o un header que se esconde terminen
      const problema = await page.evaluate(tapado, id);
      if (problema) tapados.push(`#${id}: ${problema}`);
    }
    expect(tapados, `Falta scroll-margin-top (o scroll-padding-top) igual al alto del header: ${tapados.join(" · ")}`).toEqual([]);
  });

  test("el foco del teclado nunca queda tapado por el header ni por lo flotante", async ({ page }) => {
    test.skip(esTelefono(page), "Se prueba con el teclado de escritorio (Safari del iPhone no recorre enlaces con Tab)");
    await abrirPagina(page, PAGINA);
    const tapados = new Set<string>();
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press("Tab");
      await page.waitForTimeout(40);
      const problema = await page.evaluate(tapado, null);
      if (problema) tapados.add(problema);
    }
    expect([...tapados], `Foco tapado (WCAG 2.2 «foco no tapado»): ${[...tapados].join(" · ")}`).toEqual([]);
  });

  test(`en el teléfono, lo que se toca mide al menos ${MINIMO_TOQUE} × ${MINIMO_TOQUE} px`, async ({ page }) => {
    test.skip(!esTelefono(page), "El tamaño táctil se mide en el iPhone");
    const chicos: string[] = [];
    for (const ruta of paginas()) {
      await abrirPagina(page, ruta);
      for (const t of await page.evaluate(toquesChicos, MINIMO_TOQUE)) chicos.push(`${ruta} ${t}`);
    }
    expect(chicos, `Agrandar el área táctil con padding o ::before (o data-permitir-pequeno con motivo):\n${chicos.join("\n")}`).toEqual([]);
  });
});

// Menú de escritorio y flotantes: también miran el efecto, con el mouse y en cada ancho.
test.describe("Menú de escritorio y flotantes", () => {
  /** Botón del desplegable visible en escritorio (o null si no hay) y su panel. */
  async function desplegable(page: Page) {
    if (KIT.desplegable === null) return null;
    const boton = page.locator(KIT.desplegable).filter({ visible: true }).first();
    if (!(await boton.count())) return null;
    return { boton, panel: page.locator(`#${await boton.getAttribute("aria-controls")}`) };
  }

  /** Abre el panel pasando el mouse por el botón; si solo abre con clic, hace clic. Devuelve si abrió con el mouse. */
  async function abrir(page: Page, boton: ReturnType<Page["locator"]>, panel: ReturnType<Page["locator"]>) {
    const b = (await boton.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    const conMouse = await expect(panel).toBeVisible({ timeout: 1000 }).then(() => true, () => false);
    if (!conMouse) await boton.click();
    await expect(panel, "El panel del desplegable no abre ni con el mouse ni con clic").toBeVisible();
    return conMouse;
  }

  test("el desplegable sigue abierto al bajar en diagonal hasta un enlace, y deja entrar", async ({ page }) => {
    test.skip(esTelefono(page), "El desplegable es del menú de escritorio");
    test.skip(KIT.desplegable === null, "El menú de escritorio no tiene desplegable (motivo en el prompt maestro)");
    await abrirPagina(page, PAGINA);
    const d = await desplegable(page);
    test.skip(!d, "Sin desplegable visible en escritorio: si la web tiene uno, ajustar KIT.desplegable");
    const { boton, panel } = d!;
    if (await abrir(page, boton, panel)) {
      // Un clic con el panel ya abierto por el mouse no debe cerrarlo: el mouse llega antes que el clic
      await page.mouse.down();
      await page.mouse.up();
      await expect(panel, "El clic cerró el panel que el mouse había abierto").toBeVisible();
    }
    // El enlace más lejano del botón: el recorrido en diagonal cruza el hueco entre el botón y el panel
    const b = (await boton.boundingBox())!;
    const enlaces = panel.locator("a[href]");
    let destino = enlaces.first();
    let mayor = -1;
    for (const enlace of await enlaces.all()) {
      const caja = await enlace.boundingBox();
      if (!caja) continue;
      const distancia = Math.abs(caja.x + caja.width / 2 - (b.x + b.width / 2)) + (caja.y - b.y);
      if (distancia > mayor) [mayor, destino] = [distancia, enlace];
    }
    const href = (await destino.getAttribute("href"))!;
    const caja = (await destino.boundingBox())!;
    await page.mouse.move(caja.x + Math.min(10, caja.width / 2), caja.y + caja.height / 2, { steps: 25 });
    await expect(panel, "El panel se cerró en el camino del mouse hacia el enlace").toBeVisible();
    await page.mouse.down();
    await page.mouse.up();
    const ruta = new URL(href, page.url()).pathname;
    await expect.poll(() => new URL(page.url()).pathname, { message: `El clic no llevó a ${ruta}` }).toBe(ruta);
  });

  test("el desplegable se cierra al sacar el mouse", async ({ page }) => {
    test.skip(esTelefono(page), "El desplegable es del menú de escritorio");
    test.skip(KIT.desplegable === null || !KIT.desplegableCierraAlSalir, "Sin desplegable o cierra solo con clic/Escape");
    await abrirPagina(page, PAGINA);
    const d = await desplegable(page);
    test.skip(!d, "Sin desplegable visible en escritorio: si la web tiene uno, ajustar KIT.desplegable");
    const { boton, panel } = d!;
    test.skip(!(await abrir(page, boton, panel)), "Abre con clic, no con el mouse: no tiene por qué cerrarse al salir");
    // Un punto fuera del botón y del panel: abajo a la derecha del panel, dentro de la pantalla
    const p = (await panel.boundingBox())!;
    const { width, height } = page.viewportSize()!;
    await page.mouse.move(Math.min(p.x + p.width + 60, width - 5), Math.min(p.y + p.height + 60, height - 5), { steps: 5 });
    await expect(panel, "El panel no se cerró al sacar el mouse").toBeHidden();
  });

  test("los botones flotantes salen solo en los anchos de KIT.flotantes", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Se mira ancho por ancho una vez, en Chrome");
    const fallos: string[] = [];
    for (const ancho of KIT.anchosFlotantes) {
      await page.setViewportSize({ width: ancho, height: 844 });
      await abrirPagina(page, PAGINA);
      await page.mouse.wheel(0, 1600); // con la rueda, para que el scroll fluido (Lenis) también se entere
      await page.waitForTimeout(1000);
      for (const f of KIT.flotantes) {
        const elementos = page.locator(f.selector);
        if (!(await elementos.count())) {
          fallos.push(`${ancho} px: «${f.nombre}» no existe en la página (${f.selector}: ajustar KIT.flotantes)`);
          continue;
        }
        const seVe = await elementos.evaluateAll((els) =>
          els.some((e) => {
            const r = e.getBoundingClientRect();
            return e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && r.width > 0 && r.height > 0
              && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
          }),
        );
        const debe = ancho >= f.desde && ancho <= f.hasta;
        if (seVe !== debe) fallos.push(`${ancho} px: «${f.nombre}» ${seVe ? "se ve y no debería" : "no se ve y debería"}`);
      }
    }
    expect(fallos, fallos.join("\n")).toEqual([]);
  });
});
