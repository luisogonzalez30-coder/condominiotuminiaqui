// La demo "Ver por dentro" nunca debe abrir con cobros "Vencido" para el residente
// ni en el mes en curso, sin importar el día en que se abra (antes, desde el día 11 de
// cada mes el cobro aparecía en rojo).
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { crearDatosDemo, UNIDAD_RESIDENTE_DEMO } from '../src/data/demoDatos.js'
import { ESTADO_VISIBLE, estadoVisible, hoyISO, resumenCobros } from '../src/utils/gastosComunes.js'

describe('demo: nada vencido', () => {
  // Todos los días de un año, incluidos fin de mes, fin de año y bisiesto.
  const dias = Array.from({ length: 366 }, (_, i) => new Date(2028, 0, 1 + i, 12))

  it('el residente de la demo siempre tiene el cobro del mes "Por pagar" y nada vencido', () => {
    for (const hoy of dias) {
      const { cobros, periodoActual } = crearDatosDemo(hoy)
      const propios = cobros.filter((c) => c.unidad_etiqueta === UNIDAD_RESIDENTE_DEMO)
      const del_mes = propios.find((c) => c.periodo === periodoActual)
      assert.equal(estadoVisible(del_mes, hoyISO(hoy)), ESTADO_VISIBLE.POR_PAGAR, `día ${hoyISO(hoy)}`)
      for (const c of propios) assert.notEqual(estadoVisible(c, hoyISO(hoy)), ESTADO_VISIBLE.VENCIDO, `día ${hoyISO(hoy)} ${c.periodo}`)
    }
  })

  it('en el panel de administración tampoco hay nada vencido este mes', () => {
    for (const hoy of dias) {
      const { cobros, periodoActual } = crearDatosDemo(hoy)
      const r = resumenCobros(cobros.filter((c) => c.periodo === periodoActual), hoyISO(hoy))
      assert.equal(r.vencido, 0, `día ${hoyISO(hoy)}`)
    }
  })

  it('sigue habiendo variedad: pagados, comprobantes por revisar y pendientes', () => {
    const { cobros, periodoActual } = crearDatosDemo(new Date(2028, 5, 15, 12))
    const estados = new Set(cobros.filter((c) => c.periodo === periodoActual).map((c) => c.estado))
    assert.deepEqual([...estados].sort(), ['Comprobante enviado', 'Pagado', 'Pendiente'])
  })

  it('es determinista: mismos datos el mismo día', () => {
    const hoy = new Date(2028, 5, 15, 12)
    assert.deepEqual(crearDatosDemo(hoy), crearDatosDemo(hoy))
  })
})

// La Ley 21.442 y los reportes de la demo se arman relativos a HOY: el semáforo tiene que
// mostrar siempre sus cuatro estados, abra quien abra la demo y el día que sea.
import { CONDOMINIO_DEMO, crearRegistrosMantencionDemo, crearReportesDemo, folioDemo } from '../src/data/demoDatos.js'
import { ESTADO_MANTENCION, planMantenciones } from '../src/utils/mantenciones.js'
import { CATEGORIA_POR_VALOR } from '../src/utils/categorias.js'

describe('demo: Ley 21.442 y reportes', () => {
  const dias = Array.from({ length: 366 }, (_, i) => new Date(2028, 0, 1 + i, 12))

  it('el semáforo muestra siempre los cuatro estados', () => {
    for (const hoy of dias) {
      const plan = planMantenciones(CONDOMINIO_DEMO, crearRegistrosMantencionDemo(hoy), hoy)
      const estados = new Set(plan.map((o) => o.estado))
      for (const e of Object.values(ESTADO_MANTENCION)) assert.ok(estados.has(e), `día ${hoyISO(hoy)}: falta "${e}"`)
      assert.equal(plan.filter((o) => o.estado === ESTADO_MANTENCION.VENCIDA).length, 1, `día ${hoyISO(hoy)}`)
    }
  })

  it('los reportes usan categorías reales del catálogo y folios de 6 dígitos', () => {
    const reportes = crearReportesDemo(new Date(2028, 5, 15, 12))
    for (const r of reportes) {
      assert.ok(CATEGORIA_POR_VALOR[r.categoria], `categoría desconocida: ${r.categoria}`)
      assert.match(r.folio, /^\d{3} \d{3}$/)
    }
    assert.equal(new Set(reportes.map((r) => r.folio)).size, reportes.length, 'folios repetidos')
    assert.ok(reportes.some((r) => r.propio), 'el residente de la demo tiene al menos un reporte')
    assert.match(folioDemo(99), /^\d{3} \d{3}$/)
  })
})
