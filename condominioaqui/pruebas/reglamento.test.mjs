// Pruebas de firestore.rules para el reglamento de copropiedad, contra el emulador.
//   npm run probar:reglas
// Misma convención de los otros archivos: cada prueba negativa tiene su gemela positiva.
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'

const PROYECTO = 'demo-condominio-reglamento' // propio: corre en paralelo con los otros archivos
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const articulo = (n) => ({ clave: String(n), etiqueta: `Artículo ${n}°`, seccion: '', texto: `Texto del artículo ${n}.` })
const articulos = (n = 3) => Array.from({ length: n }, (_, i) => articulo(i + 1))
const guardado = (extra = {}) => ({
  articulos: articulos(), publico: false, version: 1, fuente: 'texto pegado',
  actualizado_en: new Date('2026-12-01'), actualizado_por: 'admin', ...extra,
})
// Lo que manda el servicio al guardar. `uid` es quien escribe: cada intento de los
// que NO deben poder es perfecto salvo por el rol o el condominio de ese usuario.
// (Con un autor falso fallarían por la firma y no por el permiso, y no probarían el permiso.)
const nuevo = (extra = {}, uid = 'admin') => ({
  articulos: articulos(), publico: false, version: 1, fuente: 'texto pegado',
  actualizado_en: serverTimestamp(), actualizado_por: uid, ...extra,
})
const QUIENES = ['comite', 'conserje', 'adminOtro']

beforeEach(async () => {
  await entorno.clearFirestore()
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'condominios/demo'), { nombre: 'Demo' })
    await setDoc(doc(db, 'condominios/otro'), { nombre: 'Otro' })
    const perfil = (uid, d) => setDoc(doc(db, 'usuarios_condominio', uid), d)
    await perfil('admin', { rol: 'ADMINISTRADOR', condominio_id: 'demo' })
    await perfil('adminOtro', { rol: 'ADMINISTRADOR', condominio_id: 'otro' })
    await perfil('comite', { rol: 'COMITE', condominio_id: 'demo' })
    await perfil('conserje', { rol: 'CONSERJERIA', condominio_id: 'demo' })
  })
})

const comoResidente = () => entorno.unauthenticatedContext().firestore()
const como = (uid) => entorno.authenticatedContext(uid).firestore()
const ref = (db, c = 'demo', d = 'reglamento') => doc(db, `condominios/${c}/documentos/${d}`)
const sembrar = (c, datos, d = 'reglamento') =>
  entorno.withSecurityRulesDisabled((ctx) => setDoc(ref(ctx.firestore(), c, d), datos))

describe('Reglamento: lectura', () => {
  test('un residente sin cuenta lee el reglamento público', async () => {
    await sembrar('demo', guardado({ publico: true }))
    await assertSucceeds(getDoc(ref(comoResidente())))
  })

  test('un residente NO lee el reglamento privado', async () => {
    await sembrar('demo', guardado({ publico: false }))
    await assertFails(getDoc(ref(comoResidente())))
  })

  test('un residente no distingue "privado" de "no existe": ambos son permission-denied', async () => {
    await assertFails(getDoc(ref(comoResidente())))
  })

  test('el personal del condominio lee el privado; el de otro condominio no', async () => {
    await sembrar('demo', guardado({ publico: false }))
    for (const uid of ['admin', 'comite', 'conserje']) await assertSucceeds(getDoc(ref(como(uid))))
    await assertFails(getDoc(ref(como('adminOtro'))))
  })

  test('el administrador puede preguntar si existe aunque no exista (para cargarlo la primera vez)', async () => {
    const snap = await assertSucceeds(getDoc(ref(como('admin'))))
    if (snap.exists()) throw new Error('no debería existir')
  })

  test('nadie lista la colección de documentos', async () => {
    await sembrar('demo', guardado({ publico: true }))
    await assertFails(getDocs(collection(comoResidente(), 'condominios/demo/documentos')))
    await assertFails(getDocs(collection(como('admin'), 'condominios/demo/documentos')))
  })

  test('solo existe el documento "reglamento": otro id no se lee ni siendo público', async () => {
    await sembrar('demo', guardado({ publico: true }), 'otro')
    await assertFails(getDoc(ref(comoResidente(), 'demo', 'otro')))
    await assertFails(getDoc(ref(como('admin'), 'demo', 'otro')))
  })
})

describe('Reglamento: crear', () => {
  test('el administrador lo carga', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), nuevo()))
  })

  test('comité, conserjería, residente y administrador de otro condominio no', async () => {
    for (const uid of QUIENES) await assertFails(setDoc(ref(como(uid)), nuevo({}, uid)))
    await assertFails(setDoc(ref(comoResidente()), nuevo({}, 'anonimo')))
  })

  test('la primera versión es 1', async () => {
    await assertFails(setDoc(ref(como('admin')), nuevo({ version: 2 })))
  })

  test('forma del documento', async () => {
    const db = como('admin')
    await assertFails(setDoc(ref(db), nuevo({ articulos: [] })))
    await assertFails(setDoc(ref(db), nuevo({ articulos: 'texto' })))
    await assertFails(setDoc(ref(db), nuevo({ articulos: articulos(401) })))
    await assertSucceeds(setDoc(ref(db), nuevo({ articulos: articulos(400) })))
  })

  test('tipos y campos', async () => {
    const db = como('admin')
    await assertFails(setDoc(ref(db), nuevo({ publico: 'si' })))
    await assertFails(setDoc(ref(db), nuevo({ campo_extra: 1 })))
    await assertFails(setDoc(ref(db), nuevo({ fuente: 'x'.repeat(201) })))
  })

  test('un administrador con un intento idéntico sí puede: el rol es lo único que cambia', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), nuevo({}, 'admin')))
  })

  test('la fecha la pone el servidor y el autor es quien escribe', async () => {
    const db = como('admin')
    await assertFails(setDoc(ref(db), nuevo({ actualizado_en: new Date('2020-01-01') })))
    await assertFails(setDoc(ref(db), nuevo({ actualizado_por: 'comite' })))
  })

  test('solo en el documento "reglamento"', async () => {
    await assertFails(setDoc(ref(como('admin'), 'demo', 'otro'), nuevo()))
  })

  test('no se puede cargar en otro condominio', async () => {
    await assertFails(setDoc(ref(como('admin'), 'otro'), nuevo()))
  })
})

describe('Reglamento: actualizar', () => {
  beforeEach(() => sembrar('demo', guardado({ version: 3 })))

  test('el administrador guarda la versión siguiente', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), nuevo({ version: 4, articulos: articulos(5) })))
  })

  test('misma versión, versión atrasada o saltada: falla (evita pisar al otro administrador)', async () => {
    const db = como('admin')
    await assertFails(setDoc(ref(db), nuevo({ version: 3 })))
    await assertFails(setDoc(ref(db), nuevo({ version: 2 })))
    await assertFails(setDoc(ref(db), nuevo({ version: 5 })))
  })

  test('cambiar solo la visibilidad es una actualización parcial válida', async () => {
    await assertSucceeds(updateDoc(ref(como('admin')), { publico: true, version: 4, actualizado_en: serverTimestamp(), actualizado_por: 'admin' }))
  })

  test('una actualización parcial que rompe la forma falla', async () => {
    await assertFails(updateDoc(ref(como('admin')), { articulos: [], version: 4, actualizado_en: serverTimestamp(), actualizado_por: 'admin' }))
    await assertFails(updateDoc(ref(como('admin')), { publico: 'si', version: 4, actualizado_en: serverTimestamp(), actualizado_por: 'admin' }))
  })

  test('los demás no pueden, ni siquiera para hacerlo público', async () => {
    const cambio = (uid) => ({ publico: true, version: 4, actualizado_en: serverTimestamp(), actualizado_por: uid })
    for (const uid of QUIENES) await assertFails(updateDoc(ref(como(uid)), cambio(uid)))
    await assertFails(updateDoc(ref(comoResidente()), cambio('anonimo')))
  })
})

describe('Reglamento: borrar', () => {
  beforeEach(() => sembrar('demo', guardado()))

  test('el administrador lo borra', async () => {
    await assertSucceeds(deleteDoc(ref(como('admin'))))
  })

  test('los demás no', async () => {
    for (const db of [como('comite'), como('conserje'), comoResidente(), como('adminOtro')]) {
      await assertFails(deleteDoc(ref(db)))
    }
  })
})
