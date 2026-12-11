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
