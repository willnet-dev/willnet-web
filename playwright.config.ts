// Pruebas automáticas del proyecto con Playwright.
// Se corren con `npm test`, que primero compila el sitio en dist-pruebas/ y después abre
// `astro preview` sobre esa carpeta. Así se prueba lo mismo que se publica, sin tocar dist/.
import { defineConfig, devices } from "@playwright/test";

const PUERTO = 4321; // puerto propio de las pruebas, distinto del de `npm run dev` del proyecto, para que puedan correr a la vez

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI, // en GitHub Actions falla si quedó un test.only olvidado
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: `http://localhost:${PUERTO}`,
    trace: "retain-on-failure", // si algo falla: npx playwright show-trace <archivo> lo reproduce paso a paso
    screenshot: "only-on-failure",
  },
  projects: [
    // Escritorio con el Chrome de la Mac (no hace falta descargar Chromium)
    { name: "escritorio", use: { ...devices["Desktop Chrome"], channel: "chrome" } },
    // Teléfono con el motor de Safari: encuentra fallos que Chrome no muestra (ver trampas.md)
    { name: "iphone", use: { ...devices["iPhone 15"] } },
  ],
  webServer: {
    command: `npx astro preview --port ${PUERTO} --outDir dist-pruebas --ignore-lock`,
    url: `http://localhost:${PUERTO}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
