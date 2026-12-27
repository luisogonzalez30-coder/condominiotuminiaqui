import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buscarPatente, coincidePatente, esPatenteValida, formatearPatente, normalizarPatente, ordenarVisitas } from '../src/utils/patentes.js'

test('normaliza y valida patentes chilenas', () => {
  assert.equal(normalizarPatente('bc-df 12'), 'BCDF12')
  assert.equal(normalizarPatente('ab·12.34'), 'AB1234')
  for (const p of ['BCDF12', 'AB1234', 'ABC12', 'AB123']) assert.equal(esPatenteValida(p), true, p)
  for (const p of ['', 'B1', 'ABCDEFG', '1234AB', 'ABCD1', 'ÑANDÚ1']) assert.equal(esPatenteValida(p), false, p)
  assert.equal(formatearPatente('bcdf12'), 'BCDF·12')
})

test('la búsqueda acepta un trozo y no encuentra con una letra', () => {
  assert.equal(coincidePatente('BCDF12', 'df1'), true)
  assert.equal(coincidePatente('BCDF12', 'D'), false)
  const r = buscarPatente('df12', {
    patentes: [{ patente: 'BCDF12', unidad_etiqueta: 'Torre A · 402' }, { patente: 'AB1234', unidad_etiqueta: 'Torre B · 1' }],
    visitas: [{ patente: 'XXDF12', estado: 'Autorizada' }, { patente: 'XXDF12', estado: 'Cancelada' }, { patente: '', estado: 'Autorizada' }],
  })
  assert.deepEqual(r.residentes.map((p) => p.unidad_etiqueta), ['Torre A · 402'])
  assert.equal(r.visitas.length, 1)
})

test('las visitas que esperan van primero', () => {
  const o = ordenarVisitas([
    { nombre: 'C', fecha: '2026-12-27', estado: 'Cancelada' },
    { nombre: 'B', fecha: '2026-12-27', estado: 'Ingresó' },
    { nombre: 'A', fecha: '2026-12-28', estado: 'Autorizada' },
    { nombre: 'Z', fecha: '2026-12-27', estado: 'Autorizada' },
  ])
  assert.deepEqual(o.map((v) => v.nombre), ['Z', 'A', 'B', 'C'])
})
