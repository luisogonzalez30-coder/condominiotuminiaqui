import { auth } from '../firebase/firebase'
import { armarPeticion, partirCobros, requiereSesion, TIPOS_AVISO } from '../utils/notificar'

// Avisos por WhatsApp. Firebase en plan gratuito no tiene triggers de Firestore (necesitan
// Blaze), así que la app le avisa al bot —alojado en Vercel— después de cada escritura.
//
// Regla que gobierna este archivo: **un aviso fallido nunca rompe la operación que lo
// originó.** El reporte ya se creó, el cobro ya se emitió. Por eso nada acá lanza, no se
// espera el resultado y hay un tope de tiempo. Si la llamada se pierde, el barrido del bot
// (/api/barrido) recupera el aviso: esta llamada es la vía rápida, no la única.
//
// Sin VITE_URL_BOT no hace nada (la app funciona igual, sin WhatsApp).
const URL_BOT = import.meta.env.VITE_URL_BOT || ''
const TIMEOUT_MS = 8000

async function enviar(tipo, datos) {
  if (!URL_BOT) return
  try {
    const token = requiereSesion(tipo) ? await auth.currentUser?.getIdToken() : undefined
    const peticion = armarPeticion({ urlBase: URL_BOT, tipo, token, ...datos })
    if (!peticion) return

    const abortador = new AbortController()
    const reloj = setTimeout(() => abortador.abort(), TIMEOUT_MS)
    try {
      await fetch(peticion.url, { ...peticion.init, signal: abortador.signal })
    } finally {
      clearTimeout(reloj)
    }
  } catch (error) {
    console.warn(`[notificarService] El aviso "${tipo}" no salió; el barrido lo recuperará:`, error?.message || error)
  }
}

// Todas devuelven sin esperar a la red: se llaman sin "await".
export const notificarReporteCreado = (id) => void enviar(TIPOS_AVISO.REPORTE_CREADO, { id })
export const notificarReporteResuelto = (id) => void enviar(TIPOS_AVISO.REPORTE_RESUELTO, { id })
export const notificarComprobanteRevisado = (id) => void enviar(TIPOS_AVISO.COMPROBANTE_REVISADO, { id })
export const notificarEncomiendaRecibida = (id) => void enviar(TIPOS_AVISO.ENCOMIENDA_RECIBIDA, { id })
export function notificarCobrosEmitidos(ids) {
  for (const grupo of partirCobros(ids)) void enviar(TIPOS_AVISO.COBROS_EMITIDOS, { ids: grupo })
}
