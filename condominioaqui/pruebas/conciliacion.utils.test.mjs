// Pruebas de la conciliación bancaria (lógica pura, sin Firebase).
//
//   node --test pruebas/conciliacion.utils.test.mjs

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  CONFIANZA,
  conciliar,
  fechaDePago,
  leerFechaCartola,
  leerMontoCartola,
  parsearCartola,
  periodosAConsultar,
  puntajeDeTexto,
} from '../src/utils/conciliacion.js'

const cobro = (id, codigo, etiqueta, monto, periodo = '2026-11', extra = {}) => ({
  id,
  codigo_unidad: codigo,
  unidad_etiqueta: etiqueta,
  monto,
  periodo,
  estado: 'Pendiente',
  ...extra,
})

const mov = (fecha, monto, descripcion, linea = 1) => ({
  linea,
  fecha,
  monto,
  descripcion,
  clave: `${fecha}|${monto}|${descripcion}#1`,
})

describe('leerMontoCartola', () => {
  test('formatos chilenos y con signo', () => {
    assert.equal(leerMontoCartola('45000'), 45000)
    assert.equal(leerMontoCartola('$45.000'), 45000)
    assert.equal(leerMontoCartola('1.045.000'), 1045000)
    assert.equal(leerMontoCartola('45.000,00'), 45000)
    assert.equal(leerMontoCartola('45000.00'), 45000)
    assert.equal(leerMontoCartola('-45.000'), -45000)
    assert.equal(leerMontoCartola('(45.000)'), -45000)
    assert.equal(leerMontoCartola('+45.000'), 45000)
  })
  test('basura → null', () => {
    assert.equal(leerMontoCartola(''), null)
    assert.equal(leerMontoCartola('abc'), null)
    assert.equal(leerMontoCartola(undefined), null)
  })
})

describe('leerFechaCartola', () => {
  test('dd/mm/aaaa, dd-mm-aa, aaaa-mm-dd y con hora', () => {
    assert.equal(leerFechaCartola('05/11/2026'), '2026-11-05')
    assert.equal(leerFechaCartola('5-11-26'), '2026-11-05')
    assert.equal(leerFechaCartola('2026-11-05'), '2026-11-05')
    assert.equal(leerFechaCartola('05.11.2026 10:32'), '2026-11-05')
  })
  test('fechas imposibles → null', () => {
    assert.equal(leerFechaCartola('31/02/2026'), null)
    assert.equal(leerFechaCartola('hola'), null)
  })
})

describe('parsearCartola', () => {
  test('columnas Abono/Cargo, separador ; y filas de cabecera previas', () => {
    const csv = [
      'Cartola cuenta corriente;;;',
      'Fecha;Descripción;Cargo;Abono;Saldo',
      '03/11/2026;TRANSF DE JUAN PEREZ DEPTO 101;;$45.000;$1.000.000',
      '04/11/2026;PAGO PROVEEDOR;$30.000;;$970.000',
      '05/11/2026;TRANSF 202 TORRE A;;45.000;$1.015.000',
      'total;;;;',
    ].join('\n')
    const r = parsearCartola(csv)
    assert.equal(r.error, null)
    assert.equal(r.movimientos.length, 2)
    assert.equal(r.cargosIgnorados, 1)
    assert.deepEqual(
      r.movimientos.map((m) => [m.fecha, m.monto]),
      [['2026-11-03', 45000], ['2026-11-05', 45000]],
    )
  })

  test('columna única Monto con signo y separador coma', () => {
    const csv = 'fecha,glosa,monto\n2026-11-03,"Transf, depto 101",45000\n2026-11-04,Giro cajero,-20000\n'
    const r = parsearCartola(csv)
    assert.equal(r.movimientos.length, 1)
    assert.equal(r.movimientos[0].descripcion, 'Transf, depto 101')
    assert.equal(r.cargosIgnorados, 1)
  })

  test('columna Tipo (Cargo/Abono) + Monto', () => {
    const csv = 'Fecha;Detalle;Cargo/Abono;Monto\n03/11/2026;Transf;Abono;45.000\n03/11/2026;Comisión;Cargo;1.500\n'
    const r = parsearCartola(csv)
    assert.equal(r.movimientos.length, 1)
    assert.equal(r.movimientos[0].monto, 45000)
    assert.equal(r.cargosIgnorados, 1)
  })

  test('dos abonos idénticos el mismo día llevan claves distintas', () => {
    const csv = 'Fecha;Descripción;Abono\n03/11/2026;TRANSF X;45000\n03/11/2026;TRANSF X;45000\n'
    const { movimientos } = parsearCartola(csv)
    assert.equal(movimientos.length, 2)
    assert.notEqual(movimientos[0].clave, movimientos[1].clave)
  })

  test('sin columnas reconocibles → error legible', () => {
    const r = parsearCartola('a;b;c\n1;2;3')
    assert.match(r.error, /No reconocí las columnas/)
    assert.equal(r.movimientos.length, 0)
  })
})

describe('puntajeDeTexto', () => {
  const c = cobro('a', 'ABCDEFGHJKMN', 'Torre A · 101', 45000)
  test('torre + número = 2, solo número = 1, nada = 0', () => {
    assert.equal(puntajeDeTexto('TRANSF DEPTO 101 TORRE A', c), 2)
    assert.equal(puntajeDeTexto('Dpto101 Torre-A', c), 2)
    assert.equal(puntajeDeTexto('TRANSF DEPTO 101', c), 1)
    assert.equal(puntajeDeTexto('TRANSF JUAN PEREZ', c), 0)
  })
  test('el número no se confunde con otro más largo', () => {
    assert.equal(puntajeDeTexto('DEPTO 1010', c), 0)
  })
  test('el código de la unidad en la glosa es evidencia fuerte', () => {
    assert.equal(puntajeDeTexto('pago abcdefghjkmn', c), 2)
  })
})

describe('conciliar', () => {
  const cobros = [
    cobro('a101', 'AAAAAAAAAAAA', 'Torre A · 101', 45000),
    cobro('a102', 'BBBBBBBBBBBB', 'Torre A · 102', 45000),
    cobro('b101', 'CCCCCCCCCCCC', 'Torre B · 101', 52000),
  ]

  test('monto + unidad en la glosa → alta', () => {
    const { resultados } = conciliar([mov('2026-11-03', 45000, 'TRANSF DEPTO 102 TORRE A')], cobros)
    assert.equal(resultados[0].confianza, CONFIANZA.ALTA)
    assert.equal(resultados[0].cobro.id, 'a102')
  })

  test('solo monto único → media', () => {
    const { resultados } = conciliar([mov('2026-11-03', 52000, 'TRANSF JUAN')], cobros)
    assert.equal(resultados[0].confianza, CONFIANZA.MEDIA)
    assert.equal(resultados[0].cobro.id, 'b101')
  })

  test('monto repetido sin pista → ambigua, con opciones', () => {
    const { resultados } = conciliar([mov('2026-11-03', 45000, 'TRANSF JUAN')], cobros)
    assert.equal(resultados[0].confianza, CONFIANZA.AMBIGUA)
    assert.deepEqual(resultados[0].opciones.map((c) => c.id).sort(), ['a101', 'a102'])
  })

  test('glosa nombra la unidad pero el monto no calza → monto_distinto, sin marcar', () => {
    const { resultados } = conciliar([mov('2026-11-03', 20000, 'TRANSF DEPTO 102 TORRE A')], cobros)
    assert.equal(resultados[0].confianza, CONFIANZA.MONTO_DISTINTO)
    assert.equal(resultados[0].cobro.id, 'a102')
    assert.equal(resultados[0].diferencia, -25000)
  })

  test('sin relación → sin_coincidencia', () => {
    const { resultados } = conciliar([mov('2026-11-03', 1234, 'ALGO')], cobros)
    assert.equal(resultados[0].confianza, CONFIANZA.SIN_COINCIDENCIA)
  })

  test('un cobro se propone una sola vez: dos abonos iguales pagan dos meses', () => {
    const dosMeses = [
      cobro('oct', 'AAAAAAAAAAAA', 'Torre A · 101', 45000, '2026-10'),
      cobro('nov', 'AAAAAAAAAAAA', 'Torre A · 101', 45000, '2026-11'),
    ]
    const { resultados } = conciliar(
      [mov('2026-11-03', 45000, 'DEPTO 101 TORRE A', 1), mov('2026-11-04', 45000, 'DEPTO 101 TORRE A', 2)],
      dosMeses,
    )
    assert.deepEqual(resultados.map((r) => r.cobro.id), ['oct', 'nov'])
    assert.ok(resultados.every((r) => r.confianza === CONFIANZA.ALTA))
  })

  test('el cobro más antiguo se paga primero', () => {
    const dosMeses = [
      cobro('nov', 'AAAAAAAAAAAA', 'Torre A · 101', 45000, '2026-11'),
      cobro('oct', 'AAAAAAAAAAAA', 'Torre A · 101', 45000, '2026-10'),
    ]
    const { resultados } = conciliar([mov('2026-11-03', 45000, 'DEPTO 101 TORRE A')], dosMeses)
    assert.equal(resultados[0].cobro.id, 'oct')
  })

  test('repetir la cartola: el abono ya aplicado se reconoce y no paga el mes siguiente', () => {
    const estado = [
      cobro('oct', 'AAAAAAAAAAAA', 'Torre A · 101', 45000, '2026-10', { estado: 'Pagado', pagado_el: '2026-11-03' }),
      cobro('nov', 'AAAAAAAAAAAA', 'Torre A · 101', 45000, '2026-11'),
    ]
    const { resultados, resumen } = conciliar([mov('2026-11-03', 45000, 'sin pista de unidad')], estado)
    assert.equal(resultados[0].confianza, CONFIANZA.YA_REGISTRADO)
    assert.equal(resultados[0].cobro.id, 'oct')
    assert.equal(resumen[CONFIANZA.YA_REGISTRADO], 1)
  })

  test('cobros ya pagados nunca se proponen', () => {
    const pagado = [cobro('x', 'AAAAAAAAAAAA', 'Torre A · 101', 45000, '2026-11', { estado: 'Pagado', pagado_el: '2026-10-01' })]
    const { resultados } = conciliar([mov('2026-11-03', 45000, 'DEPTO 101 TORRE A')], pagado)
    assert.equal(resultados[0].confianza, CONFIANZA.SIN_COINCIDENCIA)
  })
})

describe('fechaDePago y periodosAConsultar', () => {
  test('una fecha futura se recorta a hoy', () => {
    assert.equal(fechaDePago({ fecha: '2026-12-30' }, '2026-12-26'), '2026-12-26')
    assert.equal(fechaDePago({ fecha: '2026-12-01' }, '2026-12-26'), '2026-12-01')
  })
  test('trae mes anterior, el del abono y el siguiente (cruza de año)', () => {
    assert.deepEqual(periodosAConsultar([{ fecha: '2026-01-10' }]), ['2025-12', '2026-01', '2026-02'])
  })
})
