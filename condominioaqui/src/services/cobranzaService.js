import { addDoc, collection, doc, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore'
import { auth, db, COLECCIONES } from '../firebase/firebase'
import { hoyISO } from '../utils/gastosComunes'
import { NOTA_GESTION_MAXIMA } from '../utils/cobranza'

// Cobranza: la configuración del interés por mora y la bitácora de gestiones a los morosos.
// Qué puede cada rol está en firestore.rules (gestiones_cobranza y documentos/cobranza).
//
//   condominios/{id}/documentos/cobranza   tasa mensual del reglamento, días de gracia, desde cuándo
//   gestiones_cobranza/{auto}              una anotación: unidad (por etiqueta), tipo, nota, quién

const refConfig = (condominioId) => doc(db, COLECCIONES.CONDOMINIOS, condominioId, 'documentos', 'cobranza')
const colGestiones = () => collection(db, 'gestiones_cobranza')

function uidActual() {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Tu sesión venció. Vuelve a iniciar sesión.')
  return uid
}

export function suscribirConfigCobranza(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    refConfig(condominioId),
    (snap) => callback(snap.exists() ? snap.data() : null),
    (error) => {
      console.error('[cobranzaService] Error al leer la configuración de cobranza:', error)
      alFallar?.(error)
      callback(null)
    },
  )
}

// `vigenteDesde` se conserva al editar: cambiar la tasa no vuelve a cobrar hacia atrás.
export function guardarConfigCobranza(condominioId, { tasaMensual, diasGracia, vigenteDesde }) {
  const uid = uidActual()
  return setDoc(refConfig(condominioId), {
    tasa_mora_mensual: tasaMensual,
    dias_gracia: diasGracia,
    vigente_desde: vigenteDesde || hoyISO(),
    actualizado_en: serverTimestamp(),
    actualizado_por: uid,
  })
}

// Sin orderBy: igualdad + orden pediría un índice compuesto. Se ordenan aquí, la más nueva primero.
export function suscribirGestiones(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    query(colGestiones(), where('condominio_id', '==', condominioId)),
    (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      lista.sort((a, b) => (b.creado_en?.toMillis?.() ?? Infinity) - (a.creado_en?.toMillis?.() ?? Infinity))
      callback(lista)
    },
    (error) => {
      console.error('[cobranzaService] Error al leer la bitácora de cobranza:', error)
      alFallar?.(error)
      callback([])
    },
  )
}

export function anotarGestion(condominioId, { unidadEtiqueta, tipo, nota, rol }) {
  const uid = uidActual()
  return addDoc(colGestiones(), {
    condominio_id: condominioId,
    unidad_etiqueta: unidadEtiqueta,
    tipo,
    nota: String(nota || '').trim().slice(0, NOTA_GESTION_MAXIMA),
    creado_en: serverTimestamp(),
    creado_por: uid,
    rol,
  })
}
