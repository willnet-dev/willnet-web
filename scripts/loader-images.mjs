// Miniaturas de la pantalla de carga (src/components/SiteLoader.astro): los proyectos web destacados, recortados
// en 5:4 (la forma exacta de la ventana) y pequeños (≈ 10–20 KB), para que no compitan con la carga de la página.
// 480 px bastan: la ventana mide como mucho 160 px de ancho (320 px reales en una pantalla retina).
// Uso: npm run loader-images. Al sumar un proyecto, agregarlo aquí y en `extras` de SiteLoader.astro.
import sharp from "sharp";
import fs from "node:fs";

// archivo = captura de originales/work; lado = desde dónde se recorta (izquierda si ahí están el logo y el titular)
const projects = [
  { slug: "acl", archivo: "acl", lado: "top" },
  { slug: "macias", archivo: "web-macias-en", lado: "left top" },
  { slug: "ago", archivo: "ago", lado: "left top" },
  { slug: "imola", archivo: "imola", lado: "top" },
  { slug: "pavlove", archivo: "pavlove", lado: "top" },
];
const dest = "public/img/loader";
fs.mkdirSync(dest, { recursive: true });
for (const { slug, archivo, lado } of projects) {
  const out = `${dest}/${slug}.webp`;
  await sharp(`originales/work/${archivo}.jpg`).resize(480, 384, { fit: "cover", position: lado }).webp({ quality: 72 }).toFile(out);
  console.log(`${out} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
}
