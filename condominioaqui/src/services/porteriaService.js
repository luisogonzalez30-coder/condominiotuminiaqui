import { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'
import { auth, db } from '../firebase/firebase'
import { normalizarUrlBase } from '../utils/notificar'
import { normalizarPatente } from '../utils/patentes'
import { notificarEncomiendaRecibida } from './notificarService'

// Portería: visitas y patentes.
//
//   - El PERSONAL (con sesión) lee las visitas, marca el ingreso y anota las que llegan sin
//     aviso; la administración carga las patentes de los residentes. Directo a Firestore:
//     firestore.rules decide qué puede cada rol.
//   - El RESIDENTE (sin cuenta) autoriza sus visitas por el servidor (api/comunidad del bot),
//     con el código de su unidad. Sin VITE_URL_BOT esa parte no existe y la pantalla lo dice.

const URL_BOT = normalizarUrlBase(import.meta.env.VITE_URL_BOT || '')
const TIMEOUT_MS = 15000

export const visitasEnLineaDisponibles = Boolean(URL_BOT)

function uidActual() {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Tu sesión venció. Vuelve a iniciar sesión.')
  return uid
}

// ── Visitas (personal) ───────────────────────────────────────────────────

// `fechas`: hasta 30 "AAAA-MM-DD". Igualdad + "in": sin índice compuesto.
export function suscribirVisitas(condominioId, fechas, callback, alFallar) {
  if (!condominioId || fechas.length === 0) return () => {}
  return onSnapshot(
    query(collection(db, 'visitas'), where('condominio_id', '==', condominioId), where('fecha', 'in', fechas)),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => alFallar?.(error),
  )
}

export function marcarIngreso(visitaId) {
  const uid = uidActual()
  return updateDoc(doc(db, 'visitas', visitaId), { estado: 'Ingresó', ingreso_en: serverTimestamp(), ingreso_por: uid })
}

export function anotarVisitaSinAviso(condominioId, { fecha, nombre, patente, nota, unidadEtiqueta }) {
  const uid = uidActual()
  return setDoc(doc(collection(db, 'visitas')), {
    condominio_id: condominioId,
    fecha,
    nombre: nombre.trim().slice(0, 60),
    patente: normalizarPatente(patente),
    nota: String(nota || '').trim().slice(0, 120),
    unidad_etiqueta: unidadEtiqueta.trim().slice(0, 80),
    estado: 'Ingresó',
    origen: 'conserjeria',
    creada_en: serverTimestamp(),
    ingreso_en: serverTimestamp(),
    ingreso_por: uid,
  })
}

// ── Encomiendas ──────────────────────────────────────────────────────────

// Solo las que esperan retiro: la lista de la portería es lo que hay en el mesón. Igualdad + igualdad: sin índice compuesto.
export function suscribirEncomiendasPendientes(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    query(collection(db, 'encomiendas'), where('condominio_id', '==', condominioId), where('estado', '==', 'En conserjería')),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.recibida_en?.toMillis?.() ?? Infinity) - (a.recibida_en?.toMillis?.() ?? Infinity))),
    (error) => alFallar?.(error),
  )
}

// Recibe una encomienda y le avisa a la unidad por WhatsApp (si el aviso está encendido en el
// servidor y la unidad tiene teléfono). El aviso nunca rompe el registro.
export async function recibirEncomienda(condominioId, { unidadEtiqueta, descripcion, destinatario }) {
  const uid = uidActual()
  const ref = doc(collection(db, 'encomiendas'))
  await setDoc(ref, {
    condominio_id: condominioId,
    unidad_etiqueta: unidadEtiqueta.trim().slice(0, 80),
    descripcion: descripcion.trim().slice(0, 80),
    destinatario: String(destinatario || '').trim().slice(0, 60),
    estado: 'En conserjería',
    recibida_en: serverTimestamp(),
    recibida_por: uid,
  })
  notificarEncomiendaRecibida(ref.id)
  return ref.id
}

export function entregarEncomienda(encomiendaId, quienRetira) {
  const uid = uidActual()
  return updateDoc(doc(db, 'encomiendas', encomiendaId), {
    estado: 'Retirada',
    retirada_en: serverTimestamp(),
    retirada_por: uid,
    retirada_por_nombre: quienRetira.trim().slice(0, 60),
  })
}

// ── Patentes ─────────────────────────────────────────────────────────────

export function suscribirPatentes(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    query(collection(db, 'patentes'), where('condominio_id', '==', condominioId)),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.unidad_etiqueta.localeCompare(b.unidad_etiqueta, 'es', { numeric: true }))),
    (error) => alFallar?.(error),
  )
}

export function guardarPatente(condominioId, { patente, unidadEtiqueta, descripcion }) {
  const uid = uidActual()
  const p = normalizarPatente(patente)
  return setDoc(doc(db, 'patentes', `${condominioId}__${p}`), {
    condominio_id: condominioId,
    patente: p,
    unidad_etiqueta: unidadEtiqueta.trim().slice(0, 80),
    descripcion: String(descripcion || '').trim().slice(0, 60),
    actualizado_en: serverTimestamp(),
    actualizado_por: uid,
  })
}

export function eliminarPatente(id) {
  return deleteDoc(doc(db, 'patentes', id))
}

// ── Visitas (residente, vía servidor) ────────────────────────────────────

export async function llamarComunidad(cuerpo) {
  if (!URL_BOT) throw new Error('Las visitas en línea no están disponibles en este momento.')
  const abortador = new AbortController()
  const reloj = setTimeout(() => abortador.abort(), TIMEOUT_MS)
  let respuesta
  try {
    respuesta = await fetch(`${URL_BOT}/api/comunidad`, {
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

export const autorizarVisita = (condominio, codigo, { nombre, fecha, patente, nota }) =>
  llamarComunidad({ accion: 'autorizar_visita', condominio, codigo, nombre, fecha, patente, nota })

export const misVisitas = (condominio, codigo) => llamarComunidad({ accion: 'mis_visitas', condominio, codigo })

export const cancelarVisita = (condominio, codigo, visita) => llamarComunidad({ accion: 'cancelar_visita', condominio, codigo, visita })

export const misEncomiendas = (condominio, codigo) => llamarComunidad({ accion: 'mis_encomiendas', condominio, codigo })
