import { addDoc, collection, deleteDoc, doc, getDoc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'
import { auth, db } from '../firebase/firebase'
import { idVoto } from '../utils/asambleas'
import { llamarComunidad, visitasEnLineaDisponibles } from './porteriaService'

// Asambleas y votaciones. Qué puede cada rol y por qué está en firestore.rules (bloque
// "ASAMBLEAS Y VOTACIONES"); los cálculos, en utils/asambleas.js.
//
//   asambleas/{auto}                         la citación, la asistencia y los resultados
//   votos_asamblea/{asamblea}__{materia}__{clave}  un voto por unidad y materia
//   condominios/{id}/documentos/alicuotas    los derechos de cada unidad
//
// El residente vota por el servidor (api/comunidad) con el código de su unidad.

export const votoEnLineaDisponible = visitasEnLineaDisponibles

function uidActual() {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Tu sesión venció. Vuelve a iniciar sesión.')
  return uid
}

const firma = () => ({ actualizado_por: uidActual(), actualizado_en: serverTimestamp() })

// ── Personal ──────────────────────────────────────────────────────────────

export function suscribirAsambleas(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    query(collection(db, 'asambleas'), where('condominio_id', '==', condominioId)),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.fecha.localeCompare(a.fecha))),
    (error) => {
      console.error('[asambleasService] Error al escuchar asambleas:', error)
      alFallar?.(error)
      callback([])
    },
  )
}

// `f` es el formulario de la pantalla (ver validarAsamblea en utils/asambleas.js).
export function aDocumento(f) {
  return {
    tipo: f.tipo,
    titulo: f.titulo.trim(),
    fecha: f.fecha,
    hora_primera: f.horaPrimera,
    hora_segunda: f.horaSegunda,
    modalidad: f.modalidad,
    lugar: f.modalidad === 'remota' ? '' : f.lugar.trim(),
    enlace: f.modalidad === 'presencial' ? '' : f.enlace.trim(),
    citada_por: f.citadaPor,
    quorum_primera: f.quorumPrimera,
    quorum_segunda: f.quorumSegunda,
    votacion_remota: Boolean(f.votacionRemota),
    materias: f.materias.map((m) => ({
      id: m.id,
      texto: m.texto.trim(),
      regla: m.regla,
      ...(m.regla === 'mayoria_asistentes' ? {} : { pct: m.pct }),
      abierta: false,
    })),
  }
}

export async function citarAsamblea(condominioId, formulario) {
  const uid = uidActual()
  const ref = await addDoc(collection(db, 'asambleas'), {
    condominio_id: condominioId,
    ...aDocumento(formulario),
    estado: 'Citada',
    asistentes: [],
    creada_por: uid,
    creada_en: serverTimestamp(),
    ...firma(),
  })
  return ref.id
}

export const actualizarAsamblea = (id, cambios) => updateDoc(doc(db, 'asambleas', id), { ...cambios, ...firma() })

export const iniciarAsamblea = (id, citacion) => actualizarAsamblea(id, { estado: 'En curso', citacion_usada: citacion === 2 ? 2 : 1 })

export const anularAsamblea = (id) => actualizarAsamblea(id, { estado: 'Anulada' })

export const guardarAsistentes = (id, etiquetas) => actualizarAsamblea(id, { asistentes: [...new Set(etiquetas)].sort() })

export function cambiarMateria(asamblea, materiaId, cambios) {
  const materias = asamblea.materias.map((m) => (m.id === materiaId ? { ...m, ...cambios } : m))
  return actualizarAsamblea(asamblea.id, { materias })
}

export function cerrarAsamblea(asamblea, { resultados, constitucion, acta }) {
  return actualizarAsamblea(asamblea.id, {
    estado: 'Cerrada',
    materias: asamblea.materias.map((m) => ({ ...m, abierta: false })),
    resultados,
    constitucion,
    acta,
    cerrada_en: serverTimestamp(),
  })
}

export function suscribirVotos(condominioId, asambleaId, callback, alFallar) {
  if (!condominioId || !asambleaId) return () => {}
  return onSnapshot(
    query(collection(db, 'votos_asamblea'), where('condominio_id', '==', condominioId), where('asamblea_id', '==', asambleaId)),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data(), creado_ms: d.data().creado_en?.toMillis?.() ?? 0 }))),
    (error) => {
      console.error('[asambleasService] Error al escuchar votos:', error)
      alFallar?.(error)
      callback([])
    },
  )
}

// El voto de quien está en la sala. Si la unidad ya votó (por la web o antes en la sala), las
// reglas rechazan: el id es el mismo.
export async function anotarVoto(condominioId, asambleaId, materiaId, etiqueta, opcion) {
  try {
    await setDoc(doc(db, 'votos_asamblea', idVoto(asambleaId, materiaId, etiqueta)), {
      condominio_id: condominioId,
      asamblea_id: asambleaId,
      materia_id: materiaId,
      unidad_etiqueta: etiqueta,
      opcion,
      origen: 'presencial',
      registrado_por: uidActual(),
      creado_en: serverTimestamp(),
    })
  } catch (error) {
    if (error?.code === 'permission-denied') throw new Error(`${etiqueta} ya votó esta materia, o la votación no está abierta.`)
    throw error
  }
}

export const borrarVoto = (id) => deleteDoc(doc(db, 'votos_asamblea', id))

export async function leerAlicuotas(condominioId) {
  const snap = await getDoc(doc(db, 'condominios', condominioId, 'documentos', 'alicuotas'))
  return snap.exists() ? snap.data().valores || {} : {}
}

export const guardarAlicuotas = (condominioId, valores) =>
  setDoc(doc(db, 'condominios', condominioId, 'documentos', 'alicuotas'), { valores, ...firma() })

// ── Residente, vía servidor ───────────────────────────────────────────────

export const misAsambleas = (condominio, codigo) => llamarComunidad({ accion: 'mis_asambleas', condominio, codigo })

export const votarEnAsamblea = (condominio, codigo, { asamblea, materia, opcion }) =>
  llamarComunidad({ accion: 'votar', condominio, codigo, asamblea, materia, opcion })
