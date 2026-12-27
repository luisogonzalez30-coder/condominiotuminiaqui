// bot/src/reglamento-motor.js es una COPIA del motor del asistente de reglamento de la app.
// Si alguien cambia el buscador sin regenerarla, WhatsApp y la web citarían artículos distintos.
//   node scripts/generar-reglamento-bot.mjs   ← regenera
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { construirMotor } from '../scripts/generar-reglamento-bot.mjs'
import * as original from '../src/utils/reglamento.js'
import { REGLAMENTO_DEMO } from '../src/data/reglamentoDemo.js'

const require = createRequire(import.meta.url)
const copia = require('../bot/src/reglamento-motor.js')

describe('motor del reglamento del bot', () => {
  it('es idéntico al de la app', async () => {
    const enDisco = await readFile(new URL('../bot/src/reglamento-motor.js', import.meta.url), 'utf8')
    assert.equal(enDisco, await construirMotor(), 'regenera con: node scripts/generar-reglamento-bot.mjs')
  })

  it('exporta lo mismo y responde igual a las mismas preguntas', () => {
    assert.deepEqual(Object.keys(copia).sort(), Object.keys(original).sort())
    const { articulos } = original.partirArticulos(REGLAMENTO_DEMO)
    const a = original.construirIndice(articulos)
    const b = copia.construirIndice(copia.partirArticulos(REGLAMENTO_DEMO).articulos)
    for (const q of ['¿puedo tener perro?', 'a qué hora hay que hacer silencio', 'multa por no pagar', 'quincho']) {
      const claves = (r) => r.resultados.map((x) => x.articulo.clave)
      assert.deepEqual(claves(copia.buscar(b, q)), claves(original.buscar(a, q)), q)
    }
  })
})
