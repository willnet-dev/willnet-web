// Enlaces internos y página 404. Solo en escritorio: los enlaces son los mismos en el teléfono.
import { test, expect } from "@playwright/test";
import { paginas } from "./utilidades";

test.describe("enlaces", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "basta con probarlo una vez");

  test("ningún enlace interno está roto", async ({ page, request, baseURL }) => {
    const enlaces = new Map<string, string>(); // destino → página donde aparece
    for (const ruta of paginas()) {
      await page.goto(ruta);
      const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
      for (const href of hrefs) {
        const url = new URL(href);
        if (url.origin !== new URL(baseURL!).origin) continue; // los externos no se prueban aquí
        url.hash = "";
        if (!enlaces.has(url.pathname + url.search)) enlaces.set(url.pathname + url.search, ruta);
      }
    }
    const rotos: string[] = [];
    for (const [destino, origen] of enlaces) {
      const r = await request.get(destino);
      if (r.status() >= 400) rotos.push(`${destino} (${r.status()}) — enlazado desde ${origen}`);
    }
    expect(rotos, "enlaces internos rotos").toEqual([]);
  });

  test("la 404 responde 404 y lleva de vuelta al sitio", async ({ page }) => {
    const respuesta = await page.goto("/esta-pagina-no-existe");
    expect(respuesta?.status()).toBe(404);
    await expect(page.locator('main a[href="/"], main a[href^="/"]').first(), "enlace para volver").toBeVisible();
  });
});
