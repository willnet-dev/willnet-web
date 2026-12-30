// Formularios con el servicio de WillNet (forms.willnet.dev, con Turnstile): vacío no se envía; lleno se envía UNA vez,
// con el token de Turnstile, y muestra el éxito; si el servicio falla, no muestra éxito. Además, en cualquier formulario:
// teclado y autocompletado de cada campo, y errores junto a su campo con el foco en el primero.
// Nunca se envía nada de verdad: la petición al servicio se intercepta y Turnstile se simula (el de verdad no aprueba
// localhost con la clave de producción).
import { test, expect, type Page, type Locator } from "@playwright/test";
import { paginasCon } from "./utilidades";

// ── Ajustar a cada proyecto ───────────────────────────────────────────────────────────────
// A dónde envía el formulario: producción y el Worker local de `npm run dev` (http://localhost:8787).
const SERVICIO = ["**/forms.willnet.dev/v1/f/**", "http://localhost:8787/v1/f/**"];
const FORMULARIO = "form[data-quote-form]"; // cómo se reconoce el formulario conectado al servicio
const MARCA_HTML = "/v1/f/"; // texto que delata el formulario en el HTML compilado (elige las páginas que se prueban)
// Éxito: un selector que aparece en la misma página (lo normal con forms.willnet.dev) o una RegExp de la URL de gracias.
const EXITO: string | RegExp = '[data-status][data-state="success"]';
const TURNSTILE = true; // false si el formulario no lleva Turnstile (el servicio lo pide: solo para otros servicios)
// ──────────────────────────────────────────────────────────────────────────────────────────

/** Campos obligatorios: `required`, `aria-required` o `data-requerido` (los que valida el JavaScript propio). */
const OBLIGATORIOS = ["required", 'aria-required="true"', "data-requerido"]
  .flatMap((a) => ["input", "textarea", "select"].map((t) => `${t}[${a}]:visible`))
  .join(", ");

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept",
};

/**
 * Intercepta el servicio y Turnstile: cuenta los envíos y responde sin que salga nada de la Mac.
 * `respuesta` = lo que contesta el servicio (por defecto, «recibido»: 200 y { ok: true }).
 */
async function simularServicio(page: Page, respuesta = { status: 200, json: { ok: true } as Record<string, unknown> }) {
  const envios: string[] = [];
  if (TURNSTILE) {
    // Turnstile de mentira: entrega un token al instante en el contenedor donde la web lo dibuja
    await page.route("**/challenges.cloudflare.com/turnstile/**", (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `window.turnstile = {
          render(el, o) { const c = typeof el === "string" ? document.querySelector(el) : el;
            const i = document.createElement("input"); i.type = "hidden"; i.name = "cf-turnstile-response"; i.value = "prueba";
            c.appendChild(i); if (o && typeof o.callback === "function") setTimeout(() => o.callback("prueba")); return "w"; },
          reset() {}, remove() {}, getResponse() { return "prueba"; }, ready(f) { f(); } };
          (function () { const s = document.currentScript; const q = s ? new URL(s.src).searchParams : new URLSearchParams();
            // Modo implícito (sin render=explicit): Turnstile se dibuja solo en cada .cf-turnstile
            if (q.get("render") !== "explicit") document.querySelectorAll(".cf-turnstile").forEach((el) => window.turnstile.render(el, {}));
            const p = q.get("onload"); if (p && typeof window[p] === "function") window[p](); })();`,
      }),
    );
  }
  for (const patron of SERVICIO) {
    await page.route(patron, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      envios.push(route.request().postData() ?? "");
      await route.fulfill({ status: respuesta.status, headers: CORS, json: respuesta.json });
    });
  }
  return envios;
}

/** ¿Se ve el éxito? (selector en la página o URL de gracias) */
async function esperarExito(page: Page) {
  if (EXITO instanceof RegExp) await expect(page).toHaveURL(EXITO);
  else await expect(page.locator(EXITO).first()).toBeVisible();
}
async function sinExito(page: Page) {
  if (EXITO instanceof RegExp) await expect(page).not.toHaveURL(EXITO);
  else await expect(page.locator(`${EXITO}:visible`)).toHaveCount(0);
}

/** Espera a que Turnstile (el simulado) deje su token: la web lo carga al acercarse el formulario o al tocar un campo. */
async function esperarTurnstile(page: Page) {
  if (!TURNSTILE) return;
  const form = page.locator(FORMULARIO).first();
  await form.scrollIntoViewIfNeeded();
  if (!(await page.locator('[name="cf-turnstile-response"]').count())) await form.locator(OBLIGATORIOS).first().focus();
  await page.waitForFunction(() => document.querySelector('[name="cf-turnstile-response"]'), undefined, { timeout: 10_000 });
}

/** Pone un dato de prueba en un campo según su tipo. Devuelve false si ya tenía valor. */
async function llenar(campo: Locator): Promise<boolean> {
  const etiqueta = await campo.evaluate((e) => e.tagName.toLowerCase());
  const tipo = (await campo.getAttribute("type")) ?? "text";
  if (tipo === "checkbox" || tipo === "radio") {
    if (await campo.isChecked()) return false;
    await campo.check();
  } else if (etiqueta === "select") {
    if (await campo.inputValue()) return false;
    const valor = await campo.locator("option:not([value='']):not([disabled])").first().getAttribute("value");
    await campo.selectOption(valor ?? { index: 1 });
  } else {
    if (await campo.inputValue()) return false;
    if (tipo === "email") await campo.fill("prueba@example.com");
    else if (tipo === "tel") await campo.fill("5615550123");
    else if (tipo === "date") await campo.fill("2030-01-15");
    else if (tipo === "number") await campo.fill("1");
    else await campo.fill("Prueba automática");
  }
  return true;
}

/**
 * Llena lo obligatorio, envía y, si el formulario marca campos con aria-invalid (preguntas que
 * aparecen según lo elegido, grupos de sí/no validados por JavaScript), los llena y vuelve a enviar.
 */
async function enviarLleno(page: Page, envios: string[]) {
  const form = page.locator(FORMULARIO).first();
  for (let intento = 0; intento < 5; intento++) {
    // Varias pasadas: elegir una opción puede mostrar preguntas nuevas
    for (let pasada = 0; pasada < 4; pasada++) {
      let llenados = 0;
      for (const campo of await form.locator(OBLIGATORIOS).all()) if (await llenar(campo)) llenados++;
      if (!llenados) break;
    }
    await form.locator('[type="submit"]').click();
    await page.waitForTimeout(700);
    if (envios.length) return;
    const marcados = await form.locator('[aria-invalid="true"]:visible').all();
    if (!marcados.length) return; // no marca nada: que la prueba falle y muestre por qué
    for (const campo of marcados) await llenar(campo);
  }
}

// Pautas 5 y 6 del teléfono. Valen para cualquier formulario.
/** Lo que se espera de cada campo según su `name` (o `id`): el teclado del teléfono y el autocompletado. */
const CAMPOS = [
  { patron: /mail|correo/i, tipo: "email", auto: "email" },
  { patron: /phone|tel[eé]fono|^tel$|whatsapp|celular/i, tipo: "tel", auto: "tel" },
  { patron: /^(f-)?(name|nombre|full-?name|nombre-?completo)$/i, tipo: null, auto: "name" },
];

/** El formulario visible de la página (el primero con botón de enviar a la vista). */
const formularioVisible = (page: Page) =>
  page.locator("form").filter({ has: page.locator('[type="submit"]:visible') }).first();

for (const ruta of paginasCon("<form")) {
  test.describe(`campos del formulario de ${ruta}`, () => {
    test("cada campo abre el teclado correcto y se autocompleta", async ({ page }) => {
      await page.goto(ruta);
      const fallos = await formularioVisible(page).evaluate((form, reglas) => {
        const lista: string[] = [];
        for (const campo of form.querySelectorAll<HTMLInputElement>("input, textarea, select")) {
          if (["hidden", "checkbox", "radio", "submit"].includes(campo.type) || !campo.checkVisibility()) continue;
          const nombre = campo.name || campo.id;
          for (const r of reglas) {
            if (!new RegExp(r.patron, "i").test(nombre)) continue;
            if (r.tipo && campo.type !== r.tipo) lista.push(`«${nombre}» tiene type="${campo.type}", va type="${r.tipo}"`);
            if (!(campo.getAttribute("autocomplete") ?? "").split(/\s+/).includes(r.auto))
              lista.push(`«${nombre}» sin autocomplete="${r.auto}"`);
            break;
          }
        }
        return lista;
      }, CAMPOS.map((c) => ({ ...c, patron: c.patron.source })));
      expect(fallos, fallos.join(" · ")).toEqual([]);
    });

    test("vacío: cada error sale junto a su campo y el foco va al primero", async ({ page }) => {
      await simularServicio(page); // por si acaso: nada sale de la Mac
      await page.goto(ruta);
      const form = formularioVisible(page);
      await form.locator('[type="submit"]:visible').first().click();
      await page.waitForTimeout(500);
      const fallos = await form.evaluate((f: HTMLFormElement) => {
        const lista: string[] = [];
        const obligatorios = [...f.querySelectorAll<HTMLElement>("[required], [aria-required='true'], [data-requerido]")]
          .filter((c) => c.checkVisibility())
          // Un campo que llega ya elegido (p. ej. el servicio en la página de ese servicio) no está vacío: no se marca
          .filter((c) => !("value" in c) || !(c as HTMLInputElement).value || c.tagName === "FIELDSET");
        if (!obligatorios.length) return lista;
        if (f.noValidate) {
          // Valida con JavaScript: los mensajes los pone la web, no el navegador
          for (const c of obligatorios) {
            const nombre = c.getAttribute("name") || c.id;
            if (c.getAttribute("aria-invalid") !== "true") { lista.push(`«${nombre}» no queda con aria-invalid="true"`); continue; }
            const mensajes = (c.getAttribute("aria-describedby") ?? "").split(/\s+/)
              .map((id) => document.getElementById(id))
              .filter((e) => e && e.checkVisibility() && e.textContent!.trim());
            if (!mensajes.length) lista.push(`«${nombre}» no enlaza (aria-describedby) un mensaje visible`);
          }
        }
        const foco = document.activeElement as HTMLElement | null;
        const enError = foco && (foco.getAttribute("aria-invalid") === "true" || foco.matches(":invalid") || foco.matches('[role="alert"]'));
        if (!enError) lista.push(`el foco quedó en «${foco?.getAttribute("name") || foco?.id || foco?.tagName.toLowerCase()}», no en el primer campo con error`);
        return lista;
      });
      expect(fallos, fallos.join(" · ")).toEqual([]);
    });
  });
}

for (const ruta of paginasCon(MARCA_HTML)) {
  test.describe(`formulario de ${ruta}`, () => {
    test("vacío no se envía", async ({ page }) => {
      const envios = await simularServicio(page);
      await page.goto(ruta);
      await page.locator(FORMULARIO).first().locator('[type="submit"]').click();
      await page.waitForTimeout(500);
      expect(envios, "no debe enviarse vacío").toHaveLength(0);
      await sinExito(page);
    });

    test("lleno se envía una vez, con el token de Turnstile, y muestra el éxito", async ({ page }) => {
      const envios = await simularServicio(page);
      await page.goto(ruta);
      await esperarTurnstile(page);
      await enviarLleno(page, envios);
      await esperarExito(page);
      expect(envios, "se envió una sola vez").toHaveLength(1);
      if (TURNSTILE) expect(envios[0], "el envío lleva cf-turnstile-response (sin él, el servicio lo rechaza)").toContain("cf-turnstile-response");
      expect(envios[0], "la casilla trampa (botcheck) va vacía").not.toMatch(/"botcheck"\s*:\s*"[^"]+"|botcheck=[^&]+/);
    });

    test("si el servicio falla, no muestra el éxito", async ({ page }) => {
      const envios = await simularServicio(page, { status: 500, json: { ok: false } });
      await page.goto(ruta);
      await esperarTurnstile(page);
      await enviarLleno(page, envios);
      expect(envios, "se intentó enviar").toHaveLength(1);
      await sinExito(page);
    });
  });
}
