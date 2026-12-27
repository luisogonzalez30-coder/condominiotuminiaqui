// Copia el motor del asistente de reglamento (src/utils/reglamento.js, la fuente de verdad)
// a bot/src/reglamento-motor.js, en CommonJS, que es lo que puede cargar el bot de WhatsApp.
//
// Mismo motivo que generar-catalogo-bot.mjs: bot/ se despliega como proyecto aparte (Vercel)
// y no puede importar de src/. Si el buscador de la web y el del bot se separan, el vecino
// recibiría por WhatsApp un artículo distinto del que ve en la página para la misma pregunta.
// La copia se GENERA, y pruebas/bot-reglamento.test.mjs falla si alguien cambia el motor sin
// regenerarla.
//
//   node scripts/generar-reglamento-bot.mjs
import { readFile, writeFile } from 'node:fs/promises'

const ORIGEN = new URL('../src/utils/reglamento.js', import.meta.url)
const DESTINO = new URL('../bot/src/reglamento-motor.js', import.meta.url)

export async function construirMotor() {
  const fuente = await readFile(ORIGEN, 'utf8')
  if (/^\s*import\s/m.test(fuente)) throw new Error('src/utils/reglamento.js no puede tener imports: el bot lo copia tal cual.')
  const exportados = [...fuente.matchAll(/^export (?:function|const) ([A-Za-z0-9_]+)/gm)].map((m) => m[1])
  const cuerpo = fuente.replace(/^export (function|const) /gm, '$1 ')
  return [
    '// ARCHIVO GENERADO por scripts/generar-reglamento-bot.mjs desde src/utils/reglamento.js.',
    '// No se edita a mano: cambia el original y regenera.',
    "'use strict'",
    '',
    cuerpo.trimEnd(),
    '',
    `module.exports = { ${exportados.join(', ')} }`,
    '',
  ].join('\n')
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  await writeFile(DESTINO, await construirMotor())
  console.log('Motor del reglamento copiado → bot/src/reglamento-motor.js')
}
