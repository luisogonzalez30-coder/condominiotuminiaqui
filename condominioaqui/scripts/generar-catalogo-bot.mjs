// Copia el catálogo de categorías de la app (src/utils/categorias.js, la fuente de verdad)
// a bot/catalogo.json, que es lo que lee el código del bot de WhatsApp.
//
// Existe porque bot/ se despliega como proyecto aparte (Vercel) y no puede importar de src/.
// Una segunda copia escrita a mano se desactualiza en silencio y entonces la IA o los avisos
// hablarían de categorías que la app ya no tiene. Por eso la copia se GENERA, y una prueba
// (pruebas/bot-catalogo.test.mjs) falla si alguien cambia el catálogo sin regenerarla.
//
//   node scripts/generar-catalogo-bot.mjs
import { writeFile } from 'node:fs/promises'
import { AREAS, CATEGORIAS } from '../src/utils/categorias.js'

export function construirCatalogo() {
  return {
    areas: AREAS,
    categorias: CATEGORIAS.map((c) => ({
      valor: c.valor,
      etiqueta: c.etiqueta,
      grupo: c.grupo,
      gravedad: c.gravedad,
      area: c.area,
    })),
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const destino = new URL('../bot/catalogo.json', import.meta.url)
  await writeFile(destino, `${JSON.stringify(construirCatalogo(), null, 1)}\n`)
  console.log(`Catálogo copiado: ${CATEGORIAS.length} categorías → bot/catalogo.json`)
}
