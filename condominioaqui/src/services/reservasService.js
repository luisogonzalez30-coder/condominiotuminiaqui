import { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'
import { auth, db, COLECCIONES } from '../firebase/firebase'
import { normalizarUrlBase } from '../utils/notificar'

// Reservas de espacios comunes.
//
// Dos caminos, a propósito:
//   - El PERSONAL (con sesión) configura los espacios y ve/cancela reservas directo en
//     Firestore; firestore.rules decide qué puede cada rol.
//   - El RESIDENTE (sin cuenta) reserva a través del servidor (api/reservas del bot): su
//     llave es el código de la unidad, y solo el servidor puede comprobarlo sin dejarlo a
//     la vista de otros. Sin VITE_URL_BOT esa parte no existe y la pantalla lo dice.

const URL_BOT = normalizarUrlBase(import.meta.env.VITE_URL_BOT || '')
const TIMEOUT_MS = 15000
const RESERVAS = 'reservas'

export const reservasEnLineaDisponibles = Boolean(URL_BOT)

// ── Espacios (configuración) ─────────────────────────────────────────────

function refEspacios(condominioId) {
  return collection(db, COLECCIONES.CONDOMINIOS, condominioId, 'espacios_reservables')
}

export function suscribirEspacios(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    refEspacios(condominioId),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.nombre.localeCompare(b.nombre))),
    (error) => alFallar?.(error),
  )
}

export function guardarEspacio(condominioId, espacioId, datos) {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Tu sesión venció. Vuelve a iniciar sesión.')
  return setDoc(doc(refEspacios(condominioId), espacioId), {
    nombre: datos.nombre,
    descripcion: datos.descripcion || '',
    bloques: datos.bloques,
    dias_anticipacion: datos.dias_anticipacion,
    max_por_unidad: datos.max_por_unidad,
    activo: datos.activo,
    actualizado_en: serverTimestamp(),
    actualizado_por: uid,
  })
}

export function eliminarEspacio(condominioId, espacioId) {
  return deleteDoc(doc(refEspacios(condominioId), espacioId))
}

// ── Reservas (lado del personal) ─────────────────────────────────────────

// `meses`: hasta 10 claves "AAAA-MM" (ver mesesEntre). Igualdad + "in": sin índice compuesto.
export function suscribirReservas(condominioId, meses, callback, alFallar) {
  if (!condominioId || meses.length === 0) return () => {}
  const q = query(collection(db, RESERVAS), where('condominio_id', '==', condominioId), where('mes', 'in', meses))
  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => alFallar?.(error),
  )
}

export function cancelarReservaComoAdministracion(reservaId, motivo) {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Tu sesión venció. Vuelve a iniciar sesión.')
  return updateDoc(doc(db, RESERVAS, reservaId), {
    estado: 'Cancelada',
    motivo_cancelacion: motivo,
    cancelada_por: uid,
    cancelada_en: serverTimestamp(),
  })
}

// ── Reservas (lado del residente, vía servidor) ──────────────────────────

async function llamar(cuerpo) {
  if (!URL_BOT) throw new Error('Las reservas en línea no están disponibles en este momento.')
  const abortador = new AbortController()
  const reloj = setTimeout(() => abortador.abort(), TIMEOUT_MS)
  let respuesta
  try {
    respuesta = await fetch(`${URL_BOT}/api/reservas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: abortador.signal,
    })
  } catch {
    throw new Error('No se pudo conectar. Revisa tu internet e intenta de nuevo.')
  } finally {
    clearTimeout(reloj)
  }
  const datos = await respuesta.json().catch(() => ({}))
  if (!respuesta.ok) {
    const error = new Error(datos?.error || 'No se pudo completar. Intenta de nuevo.')
    error.estado = respuesta.status
    throw error
  }
  return datos
}

export const consultarDisponibilidad = (condominio, espacio, fecha) =>
  llamar({ accion: 'disponibilidad', condominio, espacio, fecha })

export const crearReserva = (condominio, codigo, espacio, fecha, bloque) =>
  llamar({ accion: 'crear', condominio, codigo, espacio, fecha, bloque })

export const misReservas = (condominio, codigo) =>
  llamar({ accion: 'mias', condominio, codigo })

export const cancelarMiReserva = (condominio, codigo, reserva) =>
  llamar({ accion: 'cancelar', condominio, codigo, reserva })
