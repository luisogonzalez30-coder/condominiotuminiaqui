// Pruebas de la lógica pura de gastos comunes y del código de unidad.
//
//   node --test pruebas/gastos-comunes.utils.test.mjs
//
// No necesitan emulador: son funciones sin Firebase. Las de reglas viven en
// gastos-comunes.test.mjs.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  ALFABETO_CODIGO,
  LARGO_CODIGO,
  esCodigoValido,
  formatearCodigo,
  generarCodigo,
  normalizarCodigo,
} from '../src/utils/codigoUnidad.js'
import {
  ESTADO_VISIBLE,
  esFechaISOValida,
  armarCsv,
  enlaceDeCuenta,
  esPeriodoValido,
  estadoPagoEnLinea,
  estadoVisible,
  etiquetaPeriodo,
  formatearFechaISO,
  hoyISO,
  idCobro,
  leerMonto,
  parsearMontosCsv,
  periodoDe,
  periodosVentana,
  resumenCobros,
  sumarMeses,
  vencimientoPorDefecto,
} from '../src/utils/gastosComunes.js'

describe('Código de unidad', () => {
  test('tiene 12 símbolos y todos del alfabeto sin ambiguos', () => {
    for (let i = 0; i < 200; i++) {
      const codigo = generarCodigo()
      assert.equal(codigo.length, LARGO_CODIGO)
      assert.ok(esCodigoValido(codigo), codigo)
      assert.ok([...codigo].every((c) => ALFABETO_CODIGO.includes(c)))
    }
  })

  test('el alfabeto no contiene los caracteres que se confunden', () => {
    for (const confuso of ['0', 'O', '1', 'I', 'L']) assert.ok(!ALFABETO_CODIGO.includes(confuso), confuso)
    assert.equal(ALFABETO_CODIGO.length, 31)
  })

  test('no se repite en 5.000 generaciones (es aleatorio de verdad)', () => {
    const vistos = new Set(Array.from({ length: 5000 }, () => generarCodigo()))
    assert.equal(vistos.size, 5000)
  })

  test('descarta los bytes que sesgarían la distribución', () => {
    // Un byte 248..255 se descarta; sin eso `byte % 31` favorecería a los 8
    // primeros símbolos. Con una fuente que solo entrega bytes malos y luego
    // buenos, el resultado tiene que usar únicamente los buenos.
    let vuelta = 0
    const fuente = (n) => {
      vuelta++
      return vuelta === 1 ? new Uint8Array(n).fill(255) : new Uint8Array(n).fill(30)
    }
    const codigo = generarCodigo(fuente)
    assert.equal(codigo, ALFABETO_CODIGO[30].repeat(LARGO_CODIGO))
  })

  test('cada símbolo sale con una frecuencia parecida (sin sesgo de módulo)', () => {
    const conteo = Object.fromEntries([...ALFABETO_CODIGO].map((c) => [c, 0]))
    for (let i = 0; i < 4000; i++) for (const c of generarCodigo()) conteo[c]++
    const valores = Object.values(conteo)
    const esperado = (4000 * LARGO_CODIGO) / ALFABETO_CODIGO.length // ≈ 1548
    for (const v of valores) assert.ok(Math.abs(v - esperado) < esperado * 0.2, `${v} lejos de ${esperado}`)
  })

  test('normaliza lo que el residente escribe', () => {
    assert.equal(normalizarCodigo(' k7m2-xq9p 4r3t '), 'K7M2XQ9P4R3T')
    assert.equal(normalizarCodigo('K7M2.XQ9P/4R3T'), 'K7M2XQ9P4R3T')
    assert.equal(normalizarCodigo(null), '')
  })

  test('lo formatea en grupos de cuatro', () => {
    assert.equal(formatearCodigo('K7M2XQ9P4R3T'), 'K7M2-XQ9P-4R3T')
    assert.equal(formatearCodigo('k7m2-xq9p-4r3t'), 'K7M2-XQ9P-4R3T')
  })

  test('rechaza códigos con caracteres ambiguos, cortos o largos', () => {
    assert.ok(!esCodigoValido('K7M2XQ9P4R3O')) // O
    assert.ok(!esCodigoValido('K7M2XQ9P4R30')) // 0
    assert.ok(!esCodigoValido('K7M2XQ9P4R3')) // 11
    assert.ok(!esCodigoValido('K7M2XQ9P4R3TT')) // 13
    assert.ok(!esCodigoValido('k7m2xq9p4r3t')) // minúsculas: hay que normalizar antes
    assert.ok(!esCodigoValido(undefined))
  })
})

describe('Períodos y fechas', () => {
  test('valida períodos y fechas, incluidas las que no existen', () => {
    assert.ok(esPeriodoValido('2026-11'))
    assert.ok(!esPeriodoValido('2026-13'))
    assert.ok(!esPeriodoValido('2026-1'))
    assert.ok(!esPeriodoValido('26-11'))
    assert.ok(esFechaISOValida('2026-11-10'))
    assert.ok(esFechaISOValida('2028-02-29')) // bisiesto
    assert.ok(!esFechaISOValida('2026-02-29'))
    assert.ok(!esFechaISOValida('2026-04-31'))
    assert.ok(!esFechaISOValida('2026-11-00'))
  })

  test('suma y resta meses cruzando el año', () => {
    assert.equal(sumarMeses('2026-11', 1), '2026-12')
    assert.equal(sumarMeses('2026-12', 1), '2027-01')
    assert.equal(sumarMeses('2026-01', -1), '2025-12')
    assert.equal(sumarMeses('2026-03', -14), '2025-01')
  })

  test('"hoy" es la fecha local, no la UTC', () => {
    // 23:30 del 30 de noviembre en hora local: toISOString() (UTC) ya diría diciembre.
    const noche = new Date(2026, 10, 30, 23, 30)
    assert.equal(hoyISO(noche), '2026-11-30')
    assert.equal(periodoDe(noche), '2026-11')
  })

  test('la ventana del residente va del mes siguiente hacia atrás, y se puede retroceder', () => {
    const hoy = new Date(2026, 10, 15) // noviembre 2026
    const v = periodosVentana(hoy, 12)
    assert.equal(v[0], '2026-12') // el mes que viene: se emite antes de que empiece
    assert.equal(v[1], '2026-11')
    assert.equal(v[11], '2026-01')
    assert.equal(v.length, 12)
    const anterior = periodosVentana(hoy, 12, 1)
    assert.equal(anterior[0], '2025-12')
    assert.equal(anterior[11], '2025-01')
  })

  test('etiqueta y formatea', () => {
    assert.equal(etiquetaPeriodo('2026-11'), 'Noviembre 2026')
    assert.equal(etiquetaPeriodo('2027-01'), 'Enero 2027')
    assert.equal(formatearFechaISO('2026-11-10'), '10-11-2026')
    assert.equal(formatearFechaISO('basura'), 'basura')
  })

  test('el vencimiento por defecto existe en todos los meses', () => {
    assert.equal(vencimientoPorDefecto('2026-02', 31), '2026-02-28')
    assert.equal(vencimientoPorDefecto('2026-11'), '2026-11-10')
  })
})

describe('Montos', () => {
  test('lee los formatos que llegan de Excel y de las personas', () => {
    assert.equal(leerMonto('45000'), 45000)
    assert.equal(leerMonto('$45.000'), 45000)
    assert.equal(leerMonto('$ 45.000'), 45000)
    assert.equal(leerMonto('45,000'), 45000)
    assert.equal(leerMonto(45000), 45000)
  })

  test('rechaza lo que no es un monto de verdad', () => {
    for (const malo of ['', 'abc', '0', '-5000', '45.5x', '1e6', null, undefined, 45000.5, 0, 100_000_001]) {
      assert.equal(leerMonto(malo), null, String(malo))
    }
  })
})

describe('Estado y resumen', () => {
  const hoy = '2026-11-15'
  const cobro = (extra) => ({ monto: 50000, estado: 'Pendiente', vencimiento: '2026-11-10', ...extra })

  test('un cobro pendiente pasa a vencido solo por la fecha, sin tocar lo guardado', () => {
    assert.equal(estadoVisible(cobro({ vencimiento: '2026-11-20' }), hoy), ESTADO_VISIBLE.POR_PAGAR)
    assert.equal(estadoVisible(cobro({ vencimiento: '2026-11-15' }), hoy), ESTADO_VISIBLE.POR_PAGAR) // vence hoy: aún no
    assert.equal(estadoVisible(cobro({ vencimiento: '2026-11-14' }), hoy), ESTADO_VISIBLE.VENCIDO)
  })

  test('pagado y en revisión no se marcan vencidos aunque pase la fecha', () => {
    assert.equal(estadoVisible(cobro({ estado: 'Pagado' }), hoy), ESTADO_VISIBLE.PAGADO)
    assert.equal(estadoVisible(cobro({ estado: 'Comprobante enviado' }), hoy), ESTADO_VISIBLE.EN_REVISION)
  })

  test('el resumen separa lo cobrado, lo vencido y lo que espera confirmación', () => {
    const r = resumenCobros(
      [
        cobro({ estado: 'Pagado' }),
        cobro({ estado: 'Pagado' }),
        cobro({ vencimiento: '2026-11-01' }), // vencido
        cobro({ vencimiento: '2026-11-30' }), // por pagar
        cobro({ estado: 'Comprobante enviado' }),
      ],
      hoy,
    )
    assert.equal(r.cantidad, 5)
    assert.equal(r.emitido, 250000)
    assert.equal(r.cobrado, 100000)
    assert.equal(r.porCobrar, 150000)
    assert.equal(r.vencido, 50000)
    assert.equal(r.enRevision, 50000)
    assert.equal(r.cantidadVencidos, 1)
    assert.equal(r.cantidadEnRevision, 1)
    assert.equal(r.porcentajeCobrado, 40)
  })

  test('un período vacío no divide por cero', () => {
    const r = resumenCobros([], hoy)
    assert.equal(r.emitido, 0)
    assert.equal(r.porcentajeCobrado, 0)
  })

  test('el id de un cobro es código + período', () => {
    assert.equal(idCobro('K7M2XQ9P4R3T', '2026-11'), 'K7M2XQ9P4R3T_2026-11')
  })
})

describe('Carga masiva desde planilla', () => {
  const unidades = [
    { codigo: 'AAAAAAAAAAA2', torre: 'Torre A', unidad: '101', etiqueta: 'Torre A · 101' },
    { codigo: 'AAAAAAAAAAA3', torre: 'Torre A', unidad: '102', etiqueta: 'Torre A · 102' },
    { codigo: 'BBBBBBBBBBB2', torre: 'Torre B', unidad: '101', etiqueta: 'Torre B · 101' },
    { codigo: 'BBBBBBBBBBB3', torre: 'Torre B', unidad: '202', etiqueta: 'Torre B · 202' },
  ]

  test('torre, unidad y monto', () => {
    const { montos, errores } = parsearMontosCsv('Torre A;101;45000\nTorre B;101;$52.000', unidades)
    assert.deepEqual(errores, [])
    assert.deepEqual(montos, { AAAAAAAAAAA2: 45000, BBBBBBBBBBB2: 52000 })
  })

  test('etiqueta completa y monto', () => {
    const { montos, errores } = parsearMontosCsv('Torre A · 102;48000', unidades)
    assert.deepEqual(errores, [])
    assert.deepEqual(montos, { AAAAAAAAAAA3: 48000 })
  })

  test('solo el número, si no se repite entre torres', () => {
    const { montos, errores } = parsearMontosCsv('202;51000', unidades)
    assert.deepEqual(errores, [])
    assert.deepEqual(montos, { BBBBBBBBBBB3: 51000 })
  })

  test('un número repetido entre torres se rechaza: no adivina cuál es', () => {
    const { montos, errores } = parsearMontosCsv('101;45000', unidades)
    assert.deepEqual(montos, {})
    assert.equal(errores.length, 1)
    assert.match(errores[0].motivo, /más de una torre/)
  })

  test('acepta tabulaciones (copiar y pegar desde Excel) y una línea de títulos', () => {
    const { montos, errores } = parsearMontosCsv('Torre\tUnidad\tMonto\nTorre A\t101\t45000', unidades)
    assert.deepEqual(errores, [])
    assert.deepEqual(montos, { AAAAAAAAAAA2: 45000 })
  })

  test('señala cada línea mala sin perder las buenas', () => {
    const { montos, errores } = parsearMontosCsv(
      'Torre A;101;45000\nTorre Z;999;45000\nTorre A;102;abc\nTorre A;101;50000',
      unidades,
    )
    assert.deepEqual(montos, { AAAAAAAAAAA2: 45000 })
    assert.deepEqual(errores.map((e) => e.linea), [2, 3, 4])
    assert.match(errores[0].motivo, /No encontré/)
    assert.match(errores[1].motivo, /monto/)
    assert.match(errores[2].motivo, /repetida/)
  })

  test('ignora tildes, mayúsculas y espacios de más', () => {
    const { montos } = parsearMontosCsv('  torre   a ; 101 ; 45000 ', unidades)
    assert.deepEqual(montos, { AAAAAAAAAAA2: 45000 })
  })
})

describe('Exportar', () => {
  test('arma el CSV con ; para Excel chileno, BOM y comillas donde hace falta', () => {
    const csv = armarCsv(['Unidad', 'Monto'], [['Torre A · 101', 45000], ['Dice "hola"; chao', 1]])
    assert.ok(csv.startsWith('\uFEFF'))
    assert.equal(csv.slice(1), 'Unidad;Monto\r\nTorre A · 101;45000\r\n"Dice ""hola""; chao";1')
  })

  test('neutraliza lo que Excel tomaría por una fórmula', () => {
    for (const peligrosa of ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)']) {
      const celda = armarCsv(['x'], [[peligrosa]]).split('\r\n')[1]
      assert.ok(celda.replace(/^"/, '').startsWith("'"), `${peligrosa} → ${celda}`)
    }
  })

  test('el enlace de la cuenta lleva el código y no duplica barras', () => {
    assert.equal(enlaceDeCuenta('https://condominioaqui.cl/', 'almendros', 'K7M2XQ9P4R3T'), 'https://condominioaqui.cl/almendros/cuenta?c=K7M2XQ9P4R3T')
    assert.equal(enlaceDeCuenta('https://condominioaqui.cl', 'almendros', 'K7M2XQ9P4R3T'), 'https://condominioaqui.cl/almendros/cuenta?c=K7M2XQ9P4R3T')
  })
})

describe('estadoPagoEnLinea', () => {
  const base = { estado: 'Pendiente', monto: 41500 }
  const pago = (estado) => ({ proveedor: 'mercadopago', pago_id: '555', ...(estado ? { estado } : {}) })

  test('pendiente y rechazado se ven mientras el cobro sigue sin pagar', () => {
    assert.equal(estadoPagoEnLinea({ ...base, pago_en_linea: pago('pendiente') }), 'pendiente')
    assert.equal(estadoPagoEnLinea({ ...base, pago_en_linea: pago('rechazado') }), 'rechazado')
  })
  test('aprobado solo cuenta si el cobro está Pagado', () => {
    assert.equal(estadoPagoEnLinea({ ...base, estado: 'Pagado', pago_en_linea: pago('aprobado') }), 'aprobado')
    // Cobro reabierto a mano: el dato viejo no es un pago vigente.
    assert.equal(estadoPagoEnLinea({ ...base, pago_en_linea: pago('aprobado') }), null)
  })
  test('devuelto y contracargo se ven mientras el cobro sigue sin pagar, y no si se pagó por otro medio', () => {
    assert.equal(estadoPagoEnLinea({ ...base, pago_en_linea: pago('devuelto') }), 'devuelto')
    assert.equal(estadoPagoEnLinea({ ...base, pago_en_linea: pago('contracargo') }), 'contracargo')
    assert.equal(estadoPagoEnLinea({ ...base, estado: 'Pagado', pago_en_linea: pago('devuelto') }), null)
  })
  test('un cobro pagado por otro medio no muestra un intento rechazado antiguo', () => {
    assert.equal(estadoPagoEnLinea({ ...base, estado: 'Pagado', pago_en_linea: pago('rechazado') }), null)
  })
  test('un pago aprobado anterior a este campo (sin estado) se lee como aprobado', () => {
    assert.equal(estadoPagoEnLinea({ ...base, estado: 'Pagado', pago_en_linea: pago() }), 'aprobado')
  })
  test('sin dato o con basura → null', () => {
    assert.equal(estadoPagoEnLinea(base), null)
    assert.equal(estadoPagoEnLinea(null), null)
    assert.equal(estadoPagoEnLinea({ ...base, pago_en_linea: { estado: 'raro' } }), null)
  })
})
