// Utilidades compartidas por las pruebas. Las páginas salen de dist-pruebas/ (lo que se compiló),
// así una página nueva entra en las pruebas sola, sin tener que anotarla en ningún sitio.
import fs from "node:fs";
import path from "node:path";

export const CARPETA = "dist-pruebas";

/** Rutas públicas: about.html → /about, es/index.html → /es. Sin 404 ni archivos que empiecen por _ */
export function paginas(): string[] {
  if (!fs.existsSync(CARPETA)) throw new Error(`Falta ${CARPETA}/: corre las pruebas con «npm test» (compila primero).`);
  return fs
    .readdirSync(CARPETA, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".html"))
    .filter((f) => !/ 2\.html$/.test(f)) // copias de iCloud tipo «archivo 2.html»
    .filter((f) => !path.basename(f).startsWith("_") && path.basename(f) !== "404.html")
    .map((f) => "/" + f.replace(/\\/g, "/").replace(/\.html$/, "").replace(/(^|\/)index$/, ""))
    .map((r) => (r === "/" ? "/" : r.replace(/\/$/, "")))
    .sort();
}

/** Archivo de la build que sirve una ruta (/about → dist-pruebas/about.html o dist-pruebas/about/index.html). */
export function archivoDe(ruta: string): string | undefined {
  const base = path.join(CARPETA, ruta === "/" ? "index" : ruta);
  return [base + ".html", path.join(base, "index.html")].find((a) => fs.existsSync(a));
}

/** HTML compilado de una ruta, tal como se publica (vacío si no existe). */
export function htmlDe(ruta: string): string {
  const archivo = archivoDe(ruta);
  return archivo ? fs.readFileSync(archivo, "utf8") : "";
}

/** Páginas cuyo HTML contiene el texto dado (por ejemplo, las que tienen formulario). */
export function paginasCon(texto: string): string[] {
  return paginas().filter((ruta) => htmlDe(ruta).includes(texto));
}
