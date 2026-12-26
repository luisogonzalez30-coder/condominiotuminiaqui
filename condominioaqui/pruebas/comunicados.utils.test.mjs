// node --test pruebas/comunicados.utils.test.mjs   (sin emulador: lógica pura)
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { destacados, fechaComunicado, ordenarComunicados, textoParaWhatsapp, validarComunicado } from '../src/utils/comunicados.js'

const dia = 86_400_000
const AHORA = Date.UTC(2026, 11, 26, 15)
const c = (id, haceDias, extra = {}) => ({ id, creado_en: new Date(AHORA - haceDias * dia), publicado: true, importancia: 'normal', ...extra })

describe('comunicados (puros)', () => {
  test('ordena lo más nuevo primero y lo recién guardado arriba', () => {
    assert.deepEqual(ordenarComunicados([c('a', 5), c('b', 1), { id: 'nuevo', creado_en: null }]).map((x) => x.id), ['nuevo', 'b', 'a'])
  })

  test('destaca urgentes de la semana, luego el resto, sin borradores', () => {
    const lista = [c('viejo-urgente', 10, { importancia: 'urgente' }), c('normal', 1), c('urgente', 3, { importancia: 'urgente' }), c('borrador', 0, { publicado: false }), c('otro', 2)]
    assert.deepEqual(destacados(lista, AHORA).map((x) => x.id), ['urgente', 'normal', 'otro'])
  })

  test('texto para WhatsApp', () => {
    assert.equal(textoParaWhatsapp({ titulo: ' Corte de agua ', texto: 'Martes 10 a 14 h. ', importancia: 'urgente' }, 'https://edificia.web.app/demo/avisos'),
      '⚠️ *Corte de agua*\n\nMartes 10 a 14 h.\n\nTodos los avisos del edificio: https://edificia.web.app/demo/avisos')
    assert.equal(textoParaWhatsapp({ titulo: 'Asamblea', texto: 'Jueves 19 h', importancia: 'normal' }), '*Asamblea*\n\nJueves 19 h')
  })

  test('valida título y texto', () => {
    assert.ok(validarComunicado({ titulo: '', texto: 'x' }))
    assert.ok(validarComunicado({ titulo: 'x', texto: '  ' }))
    assert.ok(validarComunicado({ titulo: 'x'.repeat(121), texto: 'x' }))
    assert.equal(validarComunicado({ titulo: 'Corte', texto: 'Martes' }), null)
    assert.equal(fechaComunicado(null), 'Recién publicado')
  })
})
