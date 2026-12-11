// bot/catalogo.json es una COPIA del catálogo de la app (el bot se despliega
// como paquete aparte y no pueden importar de src/). Si alguien cambia las categorías sin
// regenerar la copia, la IA y los avisos hablarían de un catálogo que la app ya no tiene.
//   node scripts/generar-catalogo-bot.mjs   ← regenera
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { construirCatalogo } from '../scripts/generar-catalogo-bot.mjs'

describe('catálogo del bot', () => {
  it('es idéntico al de la app', async () => {
    const copia = JSON.parse(await readFile(new URL('../bot/catalogo.json', import.meta.url), 'utf8'))
    assert.deepEqual(copia, construirCatalogo(), 'regenera con: node scripts/generar-catalogo-bot.mjs')
  })
})
