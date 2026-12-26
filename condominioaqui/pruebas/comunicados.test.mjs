// Pruebas de firestore.rules para los comunicados de la administración, contra el emulador.
//   npm run probar:reglas
// Cada prueba negativa tiene su gemela positiva: así se sabe que falla por el permiso.
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'

const PROYECTO = 'demo-condominio-comunicados'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const nuevo = (uid = 'admin', extra = {}) => ({
  titulo: 'Corte de agua', texto: 'El martes de 10 a 14 h.', importancia: 'urgente', publicado: true,
  creado_en: serverTimestamp(), actualizado_en: serverTimestamp(), actualizado_por: uid, ...extra,
})
const guardado = (extra = {}) => ({
  titulo: 'Fumigación', texto: 'El jueves.', importancia: 'normal', publicado: true,
  creado_en: new Date('2026-12-01'), actualizado_en: new Date('2026-12-01'), actualizado_por: 'admin', ...extra,
})

beforeEach(async () => {
  await entorno.clearFirestore()
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'condominios/demo'), { nombre: 'Demo' })
    const perfil = (uid, d) => setDoc(doc(db, 'usuarios_condominio', uid), d)
    await perfil('admin', { rol: 'ADMINISTRADOR', condominio_id: 'demo' })
    await perfil('adminOtro', { rol: 'ADMINISTRADOR', condominio_id: 'otro' })
    await perfil('comite', { rol: 'COMITE', condominio_id: 'demo' })
    await perfil('conserje', { rol: 'CONSERJERIA', condominio_id: 'demo' })
    await setDoc(doc(db, 'condominios/demo/comunicados/publicado'), guardado())
    await setDoc(doc(db, 'condominios/demo/comunicados/borrador'), guardado({ publicado: false }))
  })
})

const comoResidente = () => entorno.unauthenticatedContext().firestore()
const como = (uid) => entorno.authenticatedContext(uid).firestore()
const ref = (db, id = 'nuevo', c = 'demo') => doc(db, `condominios/${c}/comunicados/${id}`)
const col = (db, c = 'demo') => collection(db, `condominios/${c}/comunicados`)

describe('Comunicados: lectura', () => {
  test('el residente lee lo publicado, no el borrador', async () => {
    await assertSucceeds(getDoc(ref(comoResidente(), 'publicado')))
    await assertFails(getDoc(ref(comoResidente(), 'borrador')))
  })

  test('el residente lista solo si filtra por publicado', async () => {
    await assertSucceeds(getDocs(query(col(comoResidente()), where('publicado', '==', true))))
    await assertFails(getDocs(col(comoResidente())))
  })

  test('el personal del edificio lee borradores; el de otro edificio no', async () => {
    await assertSucceeds(getDocs(col(como('comite'))))
    await assertSucceeds(getDoc(ref(como('conserje'), 'borrador')))
    await assertFails(getDoc(ref(como('adminOtro'), 'borrador')))
  })
})

describe('Comunicados: escritura', () => {
  test('el administrador publica; comité, conserjería, residente y otro edificio no', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), nuevo()))
    await assertFails(setDoc(ref(como('comite'), 'b'), nuevo('comite')))
    await assertFails(setDoc(ref(como('conserje'), 'c'), nuevo('conserje')))
    await assertFails(setDoc(ref(comoResidente(), 'd'), nuevo('nadie')))
    await assertFails(setDoc(ref(como('adminOtro'), 'e'), nuevo('adminOtro')))
  })

  test('se rechaza la forma inválida o la firma de otro', async () => {
    const db = como('admin')
    await assertFails(setDoc(ref(db), nuevo('admin', { titulo: '' })))
    await assertFails(setDoc(ref(db), nuevo('admin', { importancia: 'altísima' })))
    await assertFails(setDoc(ref(db), nuevo('admin', { texto: 'x'.repeat(4001) })))
    await assertFails(setDoc(ref(db), nuevo('admin', { enlace: 'https://x' })))
    await assertFails(setDoc(ref(db), nuevo('otro')))
    await assertFails(setDoc(ref(db), nuevo('admin', { creado_en: new Date('2020-01-01') })))
    await assertSucceeds(setDoc(ref(db), nuevo()))
  })

  test('al editar no cambia la fecha de creación', async () => {
    const db = como('admin')
    const cambios = { texto: 'Cambió al viernes.', actualizado_en: serverTimestamp(), actualizado_por: 'admin' }
    await assertSucceeds(updateDoc(ref(db, 'publicado'), cambios))
    await assertFails(updateDoc(ref(db, 'publicado'), { ...cambios, creado_en: serverTimestamp() }))
    await assertFails(updateDoc(ref(como('comite'), 'publicado'), { ...cambios, actualizado_por: 'comite' }))
  })

  test('solo el administrador del edificio borra', async () => {
    await assertFails(deleteDoc(ref(como('comite'), 'publicado')))
    await assertFails(deleteDoc(ref(como('adminOtro'), 'publicado')))
    await assertSucceeds(deleteDoc(ref(como('admin'), 'publicado')))
  })
})
