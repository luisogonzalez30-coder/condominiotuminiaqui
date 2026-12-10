import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { db, COLECCIONES } from '../firebase/firebase'

// Reglamento de copropiedad: UN documento por condominio
// (condominios/{id}/documentos/reglamento). El residente lo lee con una sola
// lectura y busca en su teléfono; ver el bloque REGLAMENTO en firestore.rules.

const ref = (condominioId) => doc(db, COLECCIONES.CONDOMINIOS, condominioId, 'documentos', 'reglamento')

// Lo que el administrador guarda por artículo. Se copian solo los campos que
// la regla y el buscador conocen: nada accidental viaja a la base.
const limpio = (a) => ({ clave: a.clave, etiqueta: a.etiqueta, seccion: a.seccion ?? '', texto: a.texto })

// Devuelve { estado, ...datos }:
//   'ok'          existe y se puede leer
//   'no_hay'      el personal preguntó y no está cargado
//   'no_disponible'  permission-denied: privado o inexistente. Para un residente
//                 son lo mismo a propósito (no se revela cuál de los dos).
export async function obtenerReglamento(condominioId) {
  try {
    const snap = await getDoc(ref(condominioId))
    if (!snap.exists()) return { estado: 'no_hay' }
    return { estado: 'ok', ...snap.data() }
  } catch (err) {
    if (err.code === 'permission-denied') return { estado: 'no_disponible' }
    throw err
  }
}

function traducir(err) {
  if (err.code === 'permission-denied') {
    return new Error('No se pudo guardar. Si otra persona de la administración editó el reglamento hace un momento, recarga la página y vuelve a intentarlo.')
  }
  return err
}

// `versionActual` es la que el administrador tenía en pantalla (null si aún no
// hay reglamento). La regla exige version + 1: si alguien más guardó en medio, falla.
export async function guardarReglamento(condominioId, { articulos, publico, fuente }, uid, versionActual) {
  try {
    await setDoc(ref(condominioId), {
      articulos: articulos.map(limpio),
      publico: Boolean(publico),
      version: (versionActual ?? 0) + 1,
      fuente: fuente ?? '',
      actualizado_en: serverTimestamp(),
      actualizado_por: uid,
    })
    return (versionActual ?? 0) + 1
  } catch (err) {
    throw traducir(err)
  }
}

export async function cambiarVisibilidad(condominioId, publico, uid, versionActual) {
  try {
    await updateDoc(ref(condominioId), {
      publico: Boolean(publico),
      version: versionActual + 1,
      actualizado_en: serverTimestamp(),
      actualizado_por: uid,
    })
    return versionActual + 1
  } catch (err) {
    throw traducir(err)
  }
}

// La Ley 21.442 no está en Firestore: es la misma para todos los condominios y
// viaja como archivo del sitio (lo genera scripts/importar-ley-21442.mjs). Cero
// lecturas de la base. Devuelve null si todavía no se importó.
let leyEnMemoria
export async function cargarLey() {
  if (leyEnMemoria !== undefined) return leyEnMemoria
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}ley-21442.json`)
    const ley = r.ok ? await r.json() : null
    leyEnMemoria = ley?.cargada && Array.isArray(ley.articulos) && ley.articulos.length > 0 ? ley : null
  } catch {
    return null // sin red: no se memoriza, se reintenta en la próxima consulta
  }
  return leyEnMemoria
}
