// Fondo común de reserva (Ley 21.442 art. 39): saldo, reserva del personal y validaciones.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  acuerdosAprobados, alertasFondo, aporteSugerido, gastoComunEmitido, leerConfigFondo, leerPorcentaje,
  movimientoDelMes, saldoFondo, validarMovimientoFondo, yaRegistrado,
} from '../src/utils/fondoReserva.js'

const config = leerConfigFondo({ porcentaje_recargo: 5, porcentaje_personal: 20, saldo_inicial: 1_000_000, saldo_inicial_fecha: '2026-12-01' })
const movs = [
  { tipo: 'recargo', monto: 250_000, periodo: '2026-12', estado: 'Registrado' },
  { tipo: 'multas_intereses', monto: 50_000, periodo: '2026-12', estado: 'Registrado' },
  { tipo: 'uso', monto: 300_000, periodo: '2026-12', estado: 'Autorizado' },
  { tipo: 'uso', monto: 100_000, periodo: '2026-12', estado: 'Por autorizar' },
  { tipo: 'uso', monto: 999_000, periodo: '2026-11', estado: 'Rechazado' },
]

describe('saldo', () => {
  test('inicial + ingresos − usos autorizados; lo por autorizar aparte', () => {
    const s = saldoFondo(config, movs)
    assert.equal(s.ingresos, 300_000)
    assert.equal(s.usos, 300_000)
    assert.equal(s.porAutorizar, 100_000)
    assert.equal(s.saldo, 1_000_000)
    assert.equal(s.reservadoPersonal, 200_000)
    assert.equal(s.disponible, 700_000)
  })

  test('sin configuración parte de cero y no reserva', () => {
    const s = saldoFondo(null, [{ tipo: 'recargo', monto: 10, estado: 'Registrado' }])
    assert.equal(s.saldo, 10)
    assert.equal(s.reservadoPersonal, 0)
  })

  test('lo del mes', () => {
    assert.deepEqual(movimientoDelMes(movs, '2026-12'), { aportes: 300_000, usos: 300_000 })
    assert.deepEqual(movimientoDelMes(movs, '2026-11'), { aportes: 0, usos: 0 })
  })
})

describe('aporte sugerido', () => {
  const cobros = [
    { periodo: '2026-12', monto: 103_000, interes_mora: 3_000 },
    { periodo: '2026-12', monto: 100_000 },
    { periodo: '2026-11', monto: 100_000 },
  ]
  test('el porcentaje sobre el gasto común emitido del mes, sin el interés', () => {
    assert.equal(gastoComunEmitido(cobros, '2026-12'), 200_000)
    assert.deepEqual(aporteSugerido({ cobros, periodo: '2026-12', porcentaje: 5 }), { base: 200_000, monto: 10_000 })
  })
  test('sabe si el mes ya tiene su aporte', () => {
    assert.equal(yaRegistrado(movs, 'recargo', '2026-12'), true)
    assert.equal(yaRegistrado(movs, 'recargo', '2027-01'), false)
  })
})

describe('alertas y lectura', () => {
  test('advierte recargo bajo el 5% y falta de reserva del personal', () => {
    assert.equal(alertasFondo(config).length, 0)
    assert.equal(alertasFondo({ ...config, porcentajeRecargo: 3 }).length, 1)
    assert.equal(alertasFondo({ ...config, porcentajePersonal: 0 }).length, 1)
    assert.equal(alertasFondo(null).length, 1)
  })
  test('porcentajes con coma o punto', () => {
    assert.equal(leerPorcentaje('5,5'), 5.5)
    assert.equal(leerPorcentaje('12.5%'), 12.5)
    assert.equal(leerPorcentaje('101'), null)
    assert.equal(leerPorcentaje('abc'), null)
  })
})

describe('validar movimientos', () => {
  const saldo = saldoFondo(config, movs)
  const base = { tipo: 'uso', clase: 'extraordinario', concepto: 'Bomba', monto: '200.000', fecha: '2026-12-20' }

  test('un ingreso queda registrado', () => {
    const { datos } = validarMovimientoFondo({ tipo: 'recargo', concepto: 'Recargo', monto: '10000', fecha: '2026-12-31' })
    assert.deepEqual(datos, { tipo: 'recargo', concepto: 'Recargo', monto: 10_000, fecha: '2026-12-31', periodo: '2026-12', estado: 'Registrado' })
  })

  test('un uso extraordinario queda por autorizar y no pasa del saldo', () => {
    assert.equal(validarMovimientoFondo(base, { saldo }).datos.estado, 'Por autorizar')
    assert.ok(validarMovimientoFondo({ ...base, monto: '950.000' }, { saldo }).error)
  })

  test('mantención ordinaria exige acuerdo de asamblea y no toca la reserva del personal', () => {
    const ordinario = { ...base, clase: 'mantencion_ordinaria' }
    assert.ok(validarMovimientoFondo(ordinario, { saldo }).error)
    const acuerdo = { asambleaId: 'a1', materiaId: 'm2' }
    const ok = validarMovimientoFondo(ordinario, { saldo, asambleaAprobada: acuerdo }).datos
    assert.equal(ok.estado, 'Autorizado')
    assert.equal(ok.asamblea_id, 'a1')
    assert.ok(validarMovimientoFondo({ ...ordinario, monto: '750.000' }, { saldo, asambleaAprobada: acuerdo }).error)
  })

  test('acuerdos aprobados de asambleas cerradas', () => {
    const lista = acuerdosAprobados([
      { id: 'a1', estado: 'Cerrada', fecha: '2026-12-10', titulo: 'Extraordinaria', materias: [{ id: 'm1', texto: 'Pintura' }, { id: 'm2', texto: 'Ascensor' }], resultados: [{ materia_id: 'm1', aprobada: true }, { materia_id: 'm2', aprobada: false }] },
      { id: 'a2', estado: 'En curso', materias: [{ id: 'm1', texto: 'x' }], resultados: [{ materia_id: 'm1', aprobada: true }] },
    ])
    assert.deepEqual(lista, [{ asambleaId: 'a1', materiaId: 'm1', texto: '2026-12-10 · Extraordinaria: Pintura' }])
  })
})
