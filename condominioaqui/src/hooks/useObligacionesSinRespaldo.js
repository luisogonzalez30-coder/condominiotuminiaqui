import { useEffect, useState } from 'react'
import { suscribirMantenciones } from '../services/mantencionesService'
import { ESTADO_MANTENCION, planMantenciones, resumenCumplimiento } from '../utils/mantenciones'

// Cuántas obligaciones de la Ley 21.442 están vencidas o sin registro. Alimenta el contador del
// menú del panel y el bloque "Atención hoy". Son 14 documentos como máximo, así que la
// suscripción no pesa; Firestore comparte el listener entre quienes piden la misma consulta.
export function useObligacionesSinRespaldo(condominio) {
  const [mantenciones, setMantenciones] = useState({})
  const condominioId = condominio?.id

  useEffect(() => {
    if (!condominioId) return
    return suscribirMantenciones(condominioId, setMantenciones)
  }, [condominioId])

  const resumen = resumenCumplimiento(planMantenciones(condominio || {}, mantenciones))
  return resumen[ESTADO_MANTENCION.VENCIDA] + resumen[ESTADO_MANTENCION.SIN_REGISTRO]
}
