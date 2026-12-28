// Cuenta mensual del comité (Ley 21.442 art. 21): sumas, validación y estados.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ESTADO_RENDICION, armarRendicion, diferenciaDesdeEnvio, egresosDesdeSolicitudes, idMovimientoDeSolicitud,
  ingresosPorGastosComunes, leerSaldo, periodoEditable, periodosParaIngresos, saldoInicialSugerido, validarMovimiento,
} from '../src/utils/finanzas.js'

const cobro = (extra) => ({ periodo: '2026-12', monto: 100_000, estado: 'Pagado', pagado_el: '2026-12-08', ...extra })

describe('ingresos por gastos comunes', () => {
  test('cuenta solo lo pagado con fecha dentro del mes, y separa el interés por mora', () => {
    const r = ingresosPorGastosComunes([
      cobro(),
      cobro({ periodo: '2026-10', monto: 103_000, interes_mora: 3_000, pagado_el: '2026-12-20' }),
      cobro({ pagado_el: '2026-11-30' }),
      cobro({ estado: 'Pendiente', pagado_el: undefined }),
      cobro({ estado: 'Comprobante enviado' }),
    ], '2026-12')
    assert.deepEqual(r, { capital: 200_000, intereses: 3_000, cantidad: 2 })
  })

  test('un interés mal guardado nunca supera el monto', () => {
    assert.deepEqual(ingresosPorGastosComunes([cobro({ monto: 1_000, interes_mora: 5_000 })], '2026-12'), { capital: 0, intereses: 1_000, cantidad: 1 })
  })

  test('los períodos a leer cubren el mes siguiente y un año atrás', () => {
    const p = periodosParaIngresos('2026-12')
    assert.equal(p[0], '2027-01')
    assert.equal(p[1], '2026-12')
    assert.equal(p.at(-1), '2025-12')
    assert.equal(p.length, 14)
  })
})

describe('armar la cuenta', () => {
  test('saldo final = inicial + ingresos − egresos', () => {
    const r = armarRendicion({
      periodo: '2026-12',
      saldoInicial: 500_000,
      cobros: [cobro(), cobro({ monto: 102_000, interes_mora: 2_000 })],
      movimientos: [
        { tipo: 'egreso', categoria: 'consumos', monto: 80_000, documento_tipo: 'boleta' },
        { tipo: 'egreso', categoria: 'consumos', monto: 20_000, documento_tipo: 'sin_documento' },
        { tipo: 'egreso', categoria: 'remuneraciones', monto: 600_000, documento_tipo: 'liquidacion' },
        { tipo: 'ingreso', categoria: 'uso_espacios', monto: 30_000, documento_tipo: 'comprobante' },
      ],
    })
    assert.deepEqual(r.ingresos, { gastos_comunes: 200_000, intereses_mora: 2_000, otros: 30_000, total: 232_000, pagos_recibidos: 2 })
    assert.equal(r.egresos_total, 700_000)
    assert.deepEqual(r.egresos_por_categoria, { consumos: 100_000, remuneraciones: 600_000 })
    assert.deepEqual(r.ingresos_por_categoria, { uso_espacios: 30_000 })
    assert.equal(r.egresos_sin_documento, 1)
    assert.equal(r.cantidad_movimientos, 4)
    assert.equal(r.saldo_final, 500_000 + 232_000 - 700_000)
  })

  test('el saldo puede quedar negativo (sobregiro) y se informa', () => {
    const r = armarRendicion({ periodo: '2026-12', saldoInicial: 0, movimientos: [{ tipo: 'egreso', categoria: 'seguros', monto: 10, documento_tipo: 'factura' }] })
    assert.equal(r.saldo_final, -10)
  })

  test('la diferencia desde el envío detecta pagos que entraron después', () => {
    const enviada = armarRendicion({ periodo: '2026-12', cobros: [cobro()] })
    const hoy = armarRendicion({ periodo: '2026-12', cobros: [cobro(), cobro({ pagado_el: '2026-12-30' })] })
    assert.equal(diferenciaDesdeEnvio(enviada, hoy), 100_000)
    assert.equal(diferenciaDesdeEnvio(enviada, enviada), 0)
  })
})

describe('estado de la cuenta', () => {
  test('se edita sin cuenta enviada u observada; enviada o aprobada no', () => {
    assert.equal(periodoEditable(null), true)
    assert.equal(periodoEditable({ estado: ESTADO_RENDICION.OBSERVADA }), true)
    assert.equal(periodoEditable({ estado: ESTADO_RENDICION.ENVIADA }), false)
    assert.equal(periodoEditable({ estado: ESTADO_RENDICION.APROBADA }), false)
  })

  test('el saldo inicial sugerido sale solo de una cuenta aprobada', () => {
    assert.equal(saldoInicialSugerido({ estado: 'Aprobada', saldo_final: 1_234 }), 1_234)
    assert.equal(saldoInicialSugerido({ estado: 'Aprobada', saldo_final: -5 }), -5)
    assert.equal(saldoInicialSugerido({ estado: 'Enviada', saldo_final: 1_234 }), null)
    assert.equal(saldoInicialSugerido(null), null)
  })

  test('leer el saldo acepta negativos y cero', () => {
    assert.equal(leerSaldo('-$150.000'), -150_000)
    assert.equal(leerSaldo('1.250.000'), 1_250_000)
    assert.equal(leerSaldo('0'), 0)
    assert.equal(leerSaldo(''), 0)
    assert.equal(leerSaldo('abc'), null)
  })
})

describe('validar un movimiento', () => {
  const base = { tipo: 'egreso', categoria: 'consumos', concepto: ' Luz ', monto: '$185.000', fecha: '2026-12-05', proveedor: 'CGE', documento_tipo: 'boleta', documento_numero: '123' }

  test('limpia y deja listo para guardar', () => {
    assert.deepEqual(validarMovimiento(base, '2026-12').datos, {
      tipo: 'egreso', categoria: 'consumos', concepto: 'Luz', proveedor: 'CGE', monto: 185_000, fecha: '2026-12-05',
      periodo: '2026-12', documento_tipo: 'boleta', documento_numero: '123',
    })
  })

  test('rechaza categoría de otro tipo, fecha fuera del mes, concepto vacío o monto malo', () => {
    assert.ok(validarMovimiento({ ...base, tipo: 'ingreso' }, '2026-12').error)
    assert.ok(validarMovimiento({ ...base, fecha: '2026-11-30' }, '2026-12').error)
    assert.ok(validarMovimiento({ ...base, concepto: '  ' }, '2026-12').error)
    assert.ok(validarMovimiento({ ...base, monto: '0' }, '2026-12').error)
    assert.ok(validarMovimiento({ ...base, fecha: '2026-02-30' }, '2026-02').error)
  })

  test('sin documento no guarda número', () => {
    assert.equal(validarMovimiento({ ...base, documento_tipo: 'sin_documento' }, '2026-12').datos.documento_numero, '')
  })
})

describe('importar gastos de reportes cerrados', () => {
  const fecha = (iso) => ({ toDate: () => new Date(iso) })
  test('toma los resueltos del mes con costo, una vez cada uno', () => {
    const lista = egresosDesdeSolicitudes([
      { id: 'a', estado: 'Resuelto', numero_ticket: '482173', direccion_texto: 'Ascensor Torre A', fecha_cierre: fecha('2026-12-10T15:00:00'), gasto_real: { costo_final: 85_000.4 } },
      { id: 'b', estado: 'Resuelto', fecha_cierre: fecha('2026-11-30T15:00:00'), gasto_real: { costo_final: 10_000 } },
      { id: 'c', estado: 'En Proceso', fecha_cierre: fecha('2026-12-10T15:00:00'), gasto_real: { costo_final: 10_000 } },
      { id: 'd', estado: 'Resuelto', fecha_cierre: fecha('2026-12-10T15:00:00'), gasto_real: { costo_final: 0 } },
      { id: 'e', estado: 'Resuelto', fecha_cierre: null, gasto_real: { costo_final: 5 } },
    ], '2026-12')
    assert.equal(lista.length, 1)
    assert.equal(lista[0].id, idMovimientoDeSolicitud('a'))
    assert.equal(lista[0].monto, 85_000)
    assert.equal(lista[0].fecha, '2026-12-10')
    assert.equal(lista[0].concepto, 'Reporte 482173 · Ascensor Torre A')
  })
})
