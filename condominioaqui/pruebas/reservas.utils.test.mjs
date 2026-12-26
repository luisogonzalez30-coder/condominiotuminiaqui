// node --test pruebas/reservas.utils.test.mjs   (sin emulador: lógica pura)
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { agruparPorFecha, fechaLarga, fechasReservables, idEspacio, leerBloques, mesesEntre, textoBloques } from '../src/utils/reservas.js'

describe('reservas (puras)', () => {
  test('idEspacio arma un id que acepta firestore.rules', () => {
    assert.equal(idEspacio('Quincho Norte'), 'quincho-norte')
    assert.equal(idEspacio('  Sala de Eventos N°2 '), 'sala-de-eventos-n-2')
    assert.equal(idEspacio('Piscina (niños)'), 'piscina-ninos')
    assert.match(idEspacio('x'.repeat(80)), /^[a-z0-9]+(-[a-z0-9]+)*$/)
    assert.ok(idEspacio('a '.repeat(40)).length <= 40)
  })

  test('leerBloques entiende varios formatos y ordena', () => {
    assert.deepEqual(leerBloques('18:00-23:00, 9:00 - 13:00').bloques, [{ inicio: '09:00', fin: '13:00' }, { inicio: '18:00', fin: '23:00' }])
    assert.deepEqual(leerBloques('10:00 a 12:00').bloques, [{ inicio: '10:00', fin: '12:00' }])
    assert.equal(textoBloques(leerBloques('9:00-13:00;14:00-18:00').bloques), '09:00-13:00, 14:00-18:00')
  })

  test('leerBloques rechaza horarios vacíos, inválidos, al revés o que se topan', () => {
    assert.ok(leerBloques('').error)
    assert.ok(leerBloques('mañana').error)
    assert.ok(leerBloques('25:00-26:00').error)
    assert.ok(leerBloques('16:00-12:00').error)
    assert.match(leerBloques('12:00-16:00, 15:00-18:00').error, /se topan/)
    assert.ok(leerBloques(Array.from({ length: 13 }, (_, i) => `${String(i + 8).padStart(2, '0')}:00-${String(i + 8).padStart(2, '0')}:30`).join(',')).error)
  })

  test('fechas y meses de la ventana', () => {
    assert.deepEqual(fechasReservables('2026-12-30', 2), ['2026-12-30', '2026-12-31', '2027-01-01'])
    assert.deepEqual(mesesEntre('2026-12-22', 5), ['2026-12'])
    assert.deepEqual(mesesEntre('2026-12-22', 30), ['2026-12', '2027-01'])
    assert.deepEqual(mesesEntre('2026-11-30', 62), ['2026-11', '2026-12', '2027-01'])
    assert.equal(fechaLarga('2026-12-24'), 'jueves 24 de diciembre')
  })

  test('agruparPorFecha deja solo confirmadas futuras, en orden', () => {
    const r = (fecha, inicio, estado = 'Confirmada') => ({ fecha, inicio, estado })
    const grupos = agruparPorFecha([r('2026-12-25', '18:00'), r('2026-12-20', '10:00'), r('2026-12-25', '12:00'), r('2026-12-24', '10:00', 'Cancelada')], '2026-12-22')
    assert.deepEqual(grupos.map((g) => [g.fecha, g.reservas.map((x) => x.inicio)]), [['2026-12-25', ['12:00', '18:00']]])
  })
})
