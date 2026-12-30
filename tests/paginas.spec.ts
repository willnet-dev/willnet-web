// Cada página, en escritorio y en iPhone: carga bien, tiene lo básico de SEO, no se sale por los lados (ni la página
// ni una fila o caja por dentro), no tiene errores de JavaScript y pasa la revisión de accesibilidad (contraste,
// tamaño de botones, etiquetas). Más dos revisiones de la build: sin comentarios HTML en el código público y la imagen
// del JSON-LD igual a og:image y existente.
import { test, expect, type ConsoleMessage } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { paginas, archivoDe, htmlDe } from "./utilidades";

// ── Ajustar a cada proyecto ───────────────────────────────────────────────────────────────
// Anchos donde ninguna caja puede deslizarse de lado: los del teléfono en el iPhone y el de escritorio en Chrome.
const ANCHOS_TELEFONO = [320, 390];
const ANCHOS_ESCRITORIO = [1440];
// Lo que sí se desliza de lado a propósito (carruseles, tablas anchas): se marca con data-carrusel en el HTML.
const DESLIZ_PERMITIDO = "[data-carrusel], textarea, select";
// Servicios externos cuyos avisos de consola no cuentan como error del sitio (solo los que vienen de ese origen).
// Turnstile (formulario de forms.willnet.dev) en WebKit se queja de que la página de prueba es http o devuelve un 400
// interno; en la web real (https) no pasa. Cualquier otro error, del sitio o de otro servicio, sigue contando.
const CONSOLA_IGNORADA = ["challenges.cloudflare.com"];
// Cómo se reconoce la entidad principal del JSON-LD (el negocio), cuya imagen debe ser la misma que og:image.
const ENTIDAD_PRINCIPAL = (n: Record<string, unknown>) =>
  /#(negocio|business|organizacion|organization)$/.test(String(n["@id"] ?? "")) ||
  /Organization|LocalBusiness|Business|Store|Restaurant|Contractor|Plumber|Electrician|Dentist|Attorney/.test(
    ([] as unknown[]).concat(n["@type"] ?? []).join(" "),
  );
// ──────────────────────────────────────────────────────────────────────────────────────────

const deServicioIgnorado = (m: ConsoleMessage) =>
  CONSOLA_IGNORADA.some((d) => m.location().url.includes(d) || m.text().includes(d));

/** Corre en la página: cajas visibles con desliz horizontal (overflow-x auto/scroll y contenido más ancho). */
function cajasQueSeDeslizan(permitido: string): string[] {
  const nombre = (e: Element) =>
    e.tagName.toLowerCase() + (e.id ? `#${e.id}` : "") + (e.classList.length ? "." + [...e.classList].slice(0, 2).join(".") : "");
  const lista: string[] = [];
  for (const e of document.querySelectorAll<HTMLElement>("body *")) {
    const estilo = getComputedStyle(e);
    if (estilo.overflowX !== "auto" && estilo.overflowX !== "scroll") continue;
    if (e.closest(permitido) || !e.checkVisibility()) continue;
    if (e.scrollWidth > e.clientWidth + 1) lista.push(`${nombre(e)} (${e.scrollWidth} > ${e.clientWidth} px)`);
  }
  return lista;
}

/** Todos los nodos de los JSON-LD de un HTML (aplana @graph). */
function nodosJsonLd(html: string): Record<string, unknown>[] {
  const nodos: Record<string, unknown>[] = [];
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const d of ([] as Record<string, unknown>[]).concat(JSON.parse(m[1]))) {
      nodos.push(d);
      if (Array.isArray(d["@graph"])) nodos.push(...(d["@graph"] as Record<string, unknown>[]));
    }
  }
  return nodos;
}

/** URL de una propiedad image/logo del JSON-LD: texto, lista u ImageObject. */
const urlsDeImagen = (v: unknown): string[] =>
  ([] as unknown[]).concat(v ?? []).flatMap((x) =>
    typeof x === "string" ? [x] : x && typeof x === "object" && "url" in x ? [String((x as { url: unknown }).url)] : [],
  );

for (const ruta of paginas()) {
  test.describe(`página ${ruta}`, () => {
    test("carga bien y tiene lo básico", async ({ page }) => {
      const errores: string[] = [];
      page.on("pageerror", (e) => errores.push(e.message));
      page.on("console", (m) => m.type() === "error" && !deServicioIgnorado(m) && errores.push(m.text()));

      const respuesta = await page.goto(ruta);
      expect(respuesta?.status(), "código de respuesta").toBe(200);
      await expect(page.locator("h1"), "un solo H1").toHaveCount(1);
      await expect(page, "title").toHaveTitle(/\S/);
      await expect(page.locator('meta[name="description"]'), "meta description").toHaveAttribute("content", /\S/);
      await expect(page.locator("html"), "idioma en <html lang>").toHaveAttribute("lang", /^[a-z]{2}/);

      const desborde = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(desborde, "la página se sale por los lados (scroll horizontal)").toBe(false);
      expect(errores, "errores en la consola").toEqual([]);
    });

    test("ninguna fila ni caja se desliza de lado (salvo [data-carrusel])", async ({ page }) => {
      // Una fila puede deslizarse a 320 px sin que la página entera se salga:
      // la revisión de arriba no lo ve. Esta mira cada caja con overflow-x.
      const telefono = (page.viewportSize()?.width ?? 1440) < 768;
      const alto = page.viewportSize()?.height ?? 844;
      const fallos: string[] = [];
      for (const ancho of telefono ? ANCHOS_TELEFONO : ANCHOS_ESCRITORIO) {
        await page.setViewportSize({ width: ancho, height: alto });
        await page.goto(ruta);
        for (const caja of await page.evaluate(cajasQueSeDeslizan, DESLIZ_PERMITIDO)) fallos.push(`${ancho} px: ${caja}`);
      }
      expect(fallos, `Cajas que se deslizan de lado (si es a propósito, data-carrusel):\n${fallos.join("\n")}`).toEqual([]);
    });

    test("accesibilidad sin fallos graves", async ({ page }) => {
      // Movimiento reducido: así se revisa el texto ya quieto, no a mitad de una animación
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(ruta);
      const resultado = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        // Ilustraciones decorativas (maquetas de teléfono, sellos, informes de mentira) van con aria-hidden:
        // su texto es parte del dibujo y WCAG no le pide contraste. Lo que se lee de verdad sí se revisa.
        .exclude('[aria-hidden="true"]')
        .analyze();
      const graves = resultado.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => `${v.id}: ${v.help} (${v.nodes.length}×, p. ej. ${v.nodes[0]?.target.join(" ")})`);
      expect(graves, "fallos graves de accesibilidad").toEqual([]);
    });
  });
}

// Revisiones de la build: leen los archivos de dist-pruebas/ (no dependen del navegador), una sola vez.
test.describe("build", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "basta con revisarlo una vez");

  test("sin comentarios HTML en el código público", async () => {
    // Las notas internas van en comentarios de Astro ({/* … */} o en el frontmatter), que no llegan al HTML.
    // Los <!--astro:…--> los pone Astro para sus islas (la W 3D): no son notas nuestras.
    const encontrados: string[] = [];
    for (const ruta of paginas()) {
      const html = htmlDe(ruta);
      for (const m of html.matchAll(/<!--(?!\s*\[if|astro:)[\s\S]*?(?:-->|$)/g)) {
        const linea = html.slice(0, m.index).split("\n").length;
        encontrados.push(`${archivoDe(ruta)}:${linea}  ${m[0].replace(/\s+/g, " ").slice(0, 80)}`);
      }
    }
    expect(encontrados, `Pasar estas notas a comentarios de Astro:\n${encontrados.join("\n")}`).toEqual([]);
  });

  test("og:image y las imágenes del JSON-LD existen; la del negocio es la misma que og:image", async ({ request }) => {
    const fallos: string[] = [];
    const probadas = new Map<string, number>();
    const responde = async (url: string, donde: string) => {
      const camino = new URL(url, "http://local").pathname; // la build apunta al dominio real: se pide aquí, en local
      if (!probadas.has(camino)) probadas.set(camino, (await request.get(camino)).status());
      if (probadas.get(camino) !== 200) fallos.push(`${donde}: ${camino} responde ${probadas.get(camino)}`);
    };
    for (const ruta of paginas()) {
      const html = htmlDe(ruta);
      const og =
        html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)?.[1] ??
        html.match(/<meta[^>]+content="([^"]+)"[^>]+property="og:image"/)?.[1];
      if (!og) {
        fallos.push(`${ruta}: sin og:image`);
        continue;
      }
      await responde(og, `${ruta} og:image`);
      const nodos = nodosJsonLd(html);
      for (const nodo of nodos) {
        for (const url of [...urlsDeImagen(nodo.image), ...urlsDeImagen(nodo.logo)]) await responde(url, `${ruta} JSON-LD`);
      }
      if (ruta === "/") {
        const negocio = nodos.find((n) => n.image && ENTIDAD_PRINCIPAL(n));
        if (!negocio) fallos.push("/: el JSON-LD no tiene la entidad del negocio con image (ajustar ENTIDAD_PRINCIPAL)");
        else if (!urlsDeImagen(negocio.image).includes(og))
          fallos.push(`/: la image del negocio (${urlsDeImagen(negocio.image).join(", ")}) no es la og:image (${og})`);
      }
    }
    expect(fallos, fallos.join("\n")).toEqual([]);
  });
});
