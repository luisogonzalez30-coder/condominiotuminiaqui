import { auth } from '../firebase/firebase'
import { normalizarUrlBase } from '../utils/notificar'

// Alta de un edificio desde el panel. La hace el servidor (api/condominios del bot): crear un
// edificio también le da acceso al administrador que lo crea, y esa autorización no puede salir
// del navegador. Sin VITE_URL_BOT la función no existe y el botón no se muestra.
const URL_BOT = normalizarUrlBase(import.meta.env.VITE_URL_BOT || '')
const TIMEOUT_MS = 20000

export const altaDeEdificiosDisponible = Boolean(URL_BOT)

export async function crearEdificio(cuerpo) {
  if (!URL_BOT) throw new Error('El alta de edificios no está disponible en este momento.')
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error('Tu sesión venció. Vuelve a iniciar sesión.')

  const abortador = new AbortController()
  const reloj = setTimeout(() => abortador.abort(), TIMEOUT_MS)
  let respuesta
  try {
    respuesta = await fetch(`${URL_BOT}/api/condominios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(cuerpo),
      signal: abortador.signal,
    })
  } catch {
    throw new Error('No se pudo conectar. Revisa tu internet e intenta de nuevo.')
  } finally {
    clearTimeout(reloj)
  }

  const datos = await respuesta.json().catch(() => ({}))
  if (!respuesta.ok) throw new Error(datos?.error || 'No se pudo crear el edificio. Intenta de nuevo.')
  return datos // { id, nombre, condominios_ids }
}
