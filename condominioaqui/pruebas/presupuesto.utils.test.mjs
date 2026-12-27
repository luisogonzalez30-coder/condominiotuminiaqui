// Presupuesto anual contra gasto real (Ley 21.442 art. 22).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  balanceProyectado, diasParaInicio, ejecucion, estaDesviada, mesesDelPresupuesto, mesesTranscurridos,
  partidasDesdeHistoria, presupuestoEditable, validarPresupuesto,
} from '../src/utils/presupuesto.js'

const egreso = (periodo, categoria, monto) => ({ tipo: 'egreso', periodo, categoria, monto })

describe('período', () => {
  test('doce meses desde el inicio, cruzando el año', () => {
    const m = mesesDelPresupuesto('2026-07')
    assert.equal(m.length, 12)
    assert.equal(m[0], '2026-07')
    assert.equal(m[11], '2027-06')
  })
  test('meses transcurridos y días para el inicio', () => {
    assert.equal(mesesTranscurridos('2027-01', '2026-12'), 0)
    assert.equal(mesesTranscurridos('2026-01', '2026-03'), 3)
    assert.equal(mesesTranscurridos('2025-01', '2026-12'), 12)
    assert.equal(diasParaInicio('2027-01', '2026-12-02'), 30)
    assert.equal(diasParaInicio('2027-01', '2027-01-05'), -4)
  })
  test('editable en borrador u observado', () => {
    assert.equal(presupuestoEditable(null), true)
    assert.equal(presupuestoEditable({ estado: 'Observado' }), true)
    assert.equal(presupuestoEditable({ estado: 'Enviado' }), false)
    assert.equal(presupuestoEditable({ estado: 'Aprobado' }), false)
  })
})

describe('propuesta desde la historia', () => {
  test('suma los egresos de los doce meses anteriores al inicio, por categoría', () => {
    const p = partidasDesdeHistoria([
      egreso('2026-01', 'consumos', 300_000),
      egreso('2026-12', 'consumos', 350_000),
      egreso('2027-01', 'consumos', 999),
      egreso('2025-12', 'consumos', 999),
      egreso('2026-05', 'remuneraciones', 2_000_000),
      { tipo: 'ingreso', periodo: '2026-05', categoria: 'multas', monto: 5 },
    ], '2027-01')
    assert.deepEqual(p, { consumos: 650_000, remuneraciones: 2_000_000 })
  })
})

describe('ejecución', () => {
  const partidas = { consumos: 1_200_000, remuneraciones: 24_000_000 }
  const movimientos = [
    egreso('2026-01', 'consumos', 120_000),
    egreso('2026-02', 'consumos', 130_000),
    egreso('2026-03', 'consumos', 150_000),
    egreso('2026-01', 'remuneraciones', 2_000_000),
    egreso('2026-02', 'remuneraciones', 2_000_000),
    egreso('2026-03', 'remuneraciones', 2_000_000),
    egreso('2026-02', 'reparaciones', 400_000),
    egreso('2025-12', 'consumos', 9_999_999),
  ]

  test('prorratea lo presupuestado a la fecha y compara con lo real', () => {
    const e = ejecucion({ partidas, movimientos, desde: '2026-01', periodoActual: '2026-03' })
    assert.equal(e.transcurridos, 3)
    const consumos = e.filas.find((f) => f.categoria === 'consumos')
    assert.deepEqual(consumos, { categoria: 'consumos', anual: 1_200_000, aLaFecha: 300_000, real: 400_000, diferencia: 100_000, porcentaje: 133, sinPresupuesto: false })
    assert.equal(estaDesviada(consumos), true)
    const sueldos = e.filas.find((f) => f.categoria === 'remuneraciones')
    assert.equal(sueldos.porcentaje, 100)
    assert.equal(estaDesviada(sueldos), false)
    const rep = e.filas.find((f) => f.categoria === 'reparaciones')
    assert.equal(rep.sinPresupuesto, true)
    assert.equal(estaDesviada(rep), true)
    assert.equal(e.total.real, 6_800_000)
    assert.equal(e.total.aLaFecha, 6_300_000)
    assert.equal(e.porMes[1].real, 2_530_000)
    assert.equal(e.porMes[1].presupuesto, 2_100_000)
  })

  test('antes de empezar, nada a la fecha', () => {
    const e = ejecucion({ partidas, movimientos: [], desde: '2027-01', periodoActual: '2026-12' })
    assert.equal(e.transcurridos, 0)
    assert.equal(e.total.aLaFecha, 0)
    assert.equal(e.total.porcentaje, null)
  })
})

describe('balance y validación', () => {
  test('déficit = gastos − uso del fondo − ingresos (nunca negativo)', () => {
    assert.deepEqual(balanceProyectado({ partidas: { consumos: 1_000 }, ingresosProyectados: 600, usoFondo: 100 }), { gastos: 1_000, aCubrir: 900, ingresos: 600, deficit: 300 })
    assert.equal(balanceProyectado({ partidas: { consumos: 1_000 }, ingresosProyectados: 2_000 }).deficit, 0)
  })

  test('valida partidas y campos opcionales', () => {
    const { datos } = validarPresupuesto({ desde: '2027-01', partidas: { consumos: '$1.200.000', remuneraciones: '', seguros: '0' }, ingresos_proyectados: '30.000.000', recargo_pct: '2,5', nota: ' ok ' })
    assert.deepEqual(datos, { desde: '2027-01', partidas: { consumos: 1_200_000 }, ingresos_proyectados: 30_000_000, uso_fondo_proyectado: 0, recargo_pct: 2.5, nota: 'ok' })
    assert.ok(validarPresupuesto({ desde: '2027-01', partidas: {} }).error)
    assert.ok(validarPresupuesto({ desde: '2027-13', partidas: { consumos: '1' } }).error)
    assert.ok(validarPresupuesto({ desde: '2027-01', partidas: { consumos: 'mucho' } }).error)
    assert.ok(validarPresupuesto({ desde: '2027-01', partidas: { consumos: '1' }, recargo_pct: '150' }).error)
  })
})
