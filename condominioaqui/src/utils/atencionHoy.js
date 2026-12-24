// Lo que el administrador tiene que mirar HOY, en una sola cuenta, sin entrar módulo por módulo.
// Función pura (sin Firebase): recibe los cobros aún sin pagar y el conteo de Ley 21.442 que el
// panel ya calcula, y devuelve las tarjetas a mostrar. Solo aparecen las que tienen algo.

import { ESTADO_VISIBLE, estadoVisible, hoyISO } from './gastosComunes.js'

export function resumenAtencion({ cobrosPendientes = [], sinRespaldoLey = 0, hoy = hoyISO() }) {
  let porRevisar = 0
  let vencidos = 0
  let montoVencido = 0

  for (const cobro of cobrosPendientes) {
    const estado = estadoVisible(cobro, hoy)
    if (estado === ESTADO_VISIBLE.EN_REVISION) porRevisar++
    if (estado === ESTADO_VISIBLE.VENCIDO) {
      vencidos++
      montoVencido += Number.isFinite(cobro.monto) ? cobro.monto : 0
    }
  }

  const items = []
  if (porRevisar > 0) {
    items.push({ id: 'comprobantes', cantidad: porRevisar, to: '/panel/gastos-comunes', tono: 'atencion' })
  }
  if (vencidos > 0) {
    items.push({ id: 'vencidos', cantidad: vencidos, monto: montoVencido, to: '/panel/gastos-comunes', tono: 'serio' })
  }
  if (sinRespaldoLey > 0) {
    items.push({ id: 'ley', cantidad: sinRespaldoLey, to: '/panel/cumplimiento', tono: 'critico' })
  }
  return items
}
