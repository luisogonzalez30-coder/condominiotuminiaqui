import test from 'node:test'
import assert from 'node:assert/strict'
import { describirClima, formatearTemperatura, partesDeHora, direccionCompleta } from '../src/utils/clima.js'

test('describirClima: códigos WMO conocidos', () => {
  assert.deepEqual(describirClima(0, true), { texto: 'Despejado', icono: 'sol' })
  assert.equal(describirClima(63).texto, 'Lluvia')
  assert.equal(describirClima(95).icono, 'tormenta')
  assert.equal(describirClima(45).icono, 'niebla')
})

test('describirClima: de noche el sol pasa a luna y desconocido no rompe', () => {
  assert.equal(describirClima(0, false).icono, 'luna')
  assert.equal(describirClima(2, false).icono, 'parcial-noche')
  assert.equal(describirClima(63, false).icono, 'lluvia')
  assert.deepEqual(describirClima(999), { texto: 'Sin datos', icono: 'nube' })
})

test('formatearTemperatura redondea y tolera datos inválidos', () => {
  assert.equal(formatearTemperatura(18.4), '18°')
  assert.equal(formatearTemperatura(18.6), '19°')
  assert.equal(formatearTemperatura(-3.2), '-3°')
  assert.equal(formatearTemperatura(undefined), '—')
  assert.equal(formatearTemperatura(NaN), '—')
})

test('partesDeHora usa la hora de Chile, no la del computador', () => {
  // 2026-12-26 16:41 UTC = 13:41 en Santiago (UTC−3, horario de verano).
  const p = partesDeHora(new Date('2026-12-26T16:41:07Z'), 'America/Santiago')
  assert.deepEqual(p, { hora: '13', minutos: '41', segundos: '07' })
  // Medianoche nunca sale como "24".
  assert.equal(partesDeHora(new Date('2026-12-26T03:00:00Z'), 'America/Santiago').hora, '00')
})

test('direccionCompleta une solo lo que existe', () => {
  assert.equal(direccionCompleta({ direccion: 'Av. Siempre Viva 123', comuna: 'Providencia' }), 'Av. Siempre Viva 123, Providencia')
  assert.equal(direccionCompleta({ comuna: 'Providencia' }), 'Providencia')
  assert.equal(direccionCompleta({}), '')
  assert.equal(direccionCompleta(null), '')
})
