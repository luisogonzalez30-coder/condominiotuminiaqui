// Pruebas del armado de peticiones a /api/notificar (lógica pura, sin red).
//   node --test pruebas/notificar.utils.test.mjs
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { armarPeticion, MAX_COBROS_POR_LLAMADA, normalizarUrlBase, partirCobros, requiereSesion, TIPOS_AVISO } from '../src/utils/notificar.js'

const BASE = 'https://condominio-bot.vercel.app'

describe('normalizarUrlBase', () => {
  test('quita barras finales y /api sobrante', () => {
    assert.equal(normalizarUrlBase(`${BASE}/`), BASE)
    assert.equal(normalizarUrlBase(`${BASE}/api/`), BASE)
    assert.equal(normalizarUrlBase('  '), '')
    assert.equal(normalizarUrlBase(undefined), '')
  })
})

describe('armarPeticion', () => {
  test('sin URL base no hay petición (la app funciona sin WhatsApp)', () => {
    assert.equal(armarPeticion({ urlBase: '', tipo: TIPOS_AVISO.REPORTE_CREADO, id: 'abc' }), null)
  })

  test('reporte_creado va sin sesión y solo lleva tipo e id — nunca teléfono ni texto', () => {
    const p = armarPeticion({ urlBase: BASE, tipo: 'reporte_creado', id: 'abc', para: '+56911111111', texto: 'hola' })
    assert.equal(p.url, `${BASE}/api/notificar`)
    assert.deepEqual(JSON.parse(p.init.body), { tipo: 'reporte_creado', id: 'abc' })
    assert.equal(p.init.headers.Authorization, undefined)
  })

  test('los avisos del personal exigen token y lo envían como Bearer', () => {
    for (const tipo of ['reporte_resuelto', 'comprobante_revisado']) {
      assert.equal(requiereSesion(tipo), true)
      assert.equal(armarPeticion({ urlBase: BASE, tipo, id: 'abc' }), null, 'sin token no se manda')
      const p = armarPeticion({ urlBase: BASE, tipo, id: 'abc', token: 'T' })
      assert.equal(p.init.headers.Authorization, 'Bearer T')
    }
    assert.equal(requiereSesion('reporte_creado'), false)
  })

  test('cobros_emitidos lleva la lista y descarta lo que no sea texto', () => {
    const p = armarPeticion({ urlBase: BASE, tipo: 'cobros_emitidos', ids: ['A_2026-12', 5, '', null, 'B_2026-12'], token: 'T' })
    assert.deepEqual(JSON.parse(p.init.body), { tipo: 'cobros_emitidos', ids: ['A_2026-12', 'B_2026-12'] })
    assert.equal(armarPeticion({ urlBase: BASE, tipo: 'cobros_emitidos', ids: [], token: 'T' }), null)
  })

  test('tipo desconocido o id inválido → null', () => {
    assert.equal(armarPeticion({ urlBase: BASE, tipo: 'otro', id: 'abc', token: 'T' }), null)
    assert.equal(armarPeticion({ urlBase: BASE, tipo: 'reporte_creado', id: 123 }), null)
    assert.equal(armarPeticion({ urlBase: BASE, tipo: 'reporte_creado' }), null)
  })
})

describe('partirCobros', () => {
  test('respeta el tope del bot y no pierde ninguno', () => {
    const ids = Array.from({ length: 120 }, (_, i) => `c${i}`)
    const grupos = partirCobros(ids)
    assert.deepEqual(grupos.map((g) => g.length), [50, 50, 20])
    assert.equal(MAX_COBROS_POR_LLAMADA, 50)
    assert.deepEqual(grupos.flat(), ids)
  })
})
