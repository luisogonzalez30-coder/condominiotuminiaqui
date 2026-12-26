import { auth } from '../firebase/firebase'
import { normalizarUrlBase } from '../utils/notificar'

// Conexión de la cuenta de Mercado Pago de cada edificio (OAuth). Todo pasa por el servidor
// (api/mp-oauth del bot): el navegador nunca ve ni guarda los tokens, solo recibe la URL de
// consentimiento y un estado resumido. Sin VITE_URL_BOT la función no existe.
const URL_BOT = normalizarUrlBase(import.meta.env.VITE_URL_BOT || '')
const TIMEOUT_MS = 20000

export const conexionMpDisponible = Boolean(URL_BOT)

async function llamar(accion, condominioId) {
  if (!URL_BOT) throw new Error('La conexión con Mercado Pago no está disponible en este momento.')
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error('Tu sesión venció. Vuelve a iniciar sesión.')

  const abortador = new AbortController()
  const reloj = setTimeout(() => abortador.abort(), TIMEOUT_MS)
  let respuesta
  try {
    respuesta = await fetch(`${URL_BOT}/api/mp-oauth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ accion, condominio_id: condominioId }),
      signal: abortador.signal,
    })
  } catch {
    throw new Error('No se pudo conectar. Revisa tu internet e intenta de nuevo.')
  } finally {
    clearTimeout(reloj)
  }
  const datos = await respuesta.json().catch(() => ({}))
  if (!respuesta.ok) throw new Error(datos?.error || 'No se pudo completar la operación. Intenta de nuevo.')
  return datos
}

/** { conectado, estado, cuenta, modo_prueba, vence_en } */
export const estadoConexionMp = (condominioId) => llamar('estado', condominioId)

/** Devuelve { url }: la página de consentimiento de Mercado Pago a la que hay que llevar al administrador. */
export const iniciarConexionMp = (condominioId) => llamar('iniciar', condominioId)

export const desconectarMp = (condominioId) => llamar('desconectar', condominioId)
