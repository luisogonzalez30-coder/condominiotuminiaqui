import { addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where } from 'firebase/firestore'
import { auth, db, COLECCIONES } from '../firebase/firebase'
import { ordenarComunicados } from '../utils/comunicados'

// Comunicados de la administración: condominios/{id}/comunicados/{comunicado}.
// El personal los lee todos (borradores incluidos); el residente, sin cuenta, solo los
// publicados, y su consulta TIENE que filtrar por publicado == true (ver firestore.rules).

const col = (condominioId) => collection(db, COLECCIONES.CONDOMINIOS, condominioId, 'comunicados')

function uidActual() {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Tu sesión venció. Vuelve a iniciar sesión.')
  return uid
}

export function suscribirComunicadosDelPersonal(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    query(col(condominioId), orderBy('creado_en', 'desc')),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => alFallar?.(error),
  )
}

// Sin orderBy a propósito: igualdad + orden por otro campo pediría un índice compuesto, y
// los comunicados de un edificio son pocos. Se ordenan aquí.
export function suscribirComunicadosPublicados(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    query(col(condominioId), where('publicado', '==', true)),
    (snap) => callback(ordenarComunicados(snap.docs.map((d) => ({ id: d.id, ...d.data() })))),
    (error) => alFallar?.(error),
  )
}

export function crearComunicado(condominioId, { titulo, texto, importancia, publicado }) {
  const uid = uidActual()
  return addDoc(col(condominioId), {
    titulo: titulo.trim(), texto: texto.trim(), importancia, publicado,
    creado_en: serverTimestamp(), actualizado_en: serverTimestamp(), actualizado_por: uid,
  })
}

export function actualizarComunicado(condominioId, id, { titulo, texto, importancia, publicado }) {
  const uid = uidActual()
  return updateDoc(doc(col(condominioId), id), {
    titulo: titulo.trim(), texto: texto.trim(), importancia, publicado,
    actualizado_en: serverTimestamp(), actualizado_por: uid,
  })
}

export function eliminarComunicado(condominioId, id) {
  return deleteDoc(doc(col(condominioId), id))
}
