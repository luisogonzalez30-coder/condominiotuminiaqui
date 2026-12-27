// Pruebas de firestore.rules para la portería: visitas y patentes. npm run probar:reglas
// Cada prueba negativa tiene su gemela positiva: así se sabe que falla por el permiso.
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'

const PROYECTO = 'demo-condominio-porteria'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

beforeEach(async () => {
  await entorno.clearFirestore()
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    const perfil = (uid, d) => setDoc(doc(db, 'usuarios_condominio', uid), d)
    await perfil('admin', { rol: 'ADMINISTRADOR', condominio_id: 'demo' })
    await perfil('adminOtro', { rol: 'ADMINISTRADOR', condominio_id: 'otro' })
    await perfil('comite', { rol: 'COMITE', condominio_id: 'demo' })
    await perfil('conserje', { rol: 'CONSERJERIA', condominio_id: 'demo' })
    await perfil('conserjeOtro', { rol: 'CONSERJERIA', condominio_id: 'otro' })
    await setDoc(doc(db, 'visitas/autorizada'), { condominio_id: 'demo', fecha: '2026-12-27', nombre: 'Ana', patente: 'BCDF12', nota: '', unidad_etiqueta: 'Torre A · 402', unidad_huella: 'h', estado: 'Autorizada', origen: 'residente', creada_en: new Date() })
    await setDoc(doc(db, 'encomiendas/caja'), { condominio_id: 'demo', unidad_etiqueta: 'Torre A · 402', descripcion: 'Caja', destinatario: '', estado: 'En conserjería', recibida_en: new Date(), recibida_por: 'conserje' })
    await setDoc(doc(db, 'patentes/demo__BCDF12'), { condominio_id: 'demo', patente: 'BCDF12', unidad_etiqueta: 'Torre A · 402', descripcion: 'Rojo', actualizado_en: new Date(), actualizado_por: 'admin' })
  })
})

const como = (uid) => entorno.authenticatedContext(uid).firestore()
const anonimo = () => entorno.unauthenticatedContext().firestore()

describe('Visitas', () => {
  const sinAviso = (uid, extra = {}) => ({
    condominio_id: 'demo', fecha: '2026-12-27', nombre: 'Técnico gas', patente: '', nota: 'Revisión anual',
    unidad_etiqueta: 'Torre A · 402', estado: 'Ingresó', origen: 'conserjeria',
    creada_en: serverTimestamp(), ingreso_en: serverTimestamp(), ingreso_por: uid, ...extra,
  })

  test('el personal del edificio lee las visitas; un anónimo o de otro edificio no', async () => {
    await assertSucceeds(getDoc(doc(como('conserje'), 'visitas/autorizada')))
    await assertSucceeds(getDoc(doc(como('comite'), 'visitas/autorizada')))
    await assertSucceeds(getDocs(query(collection(como('conserje'), 'visitas'), where('condominio_id', '==', 'demo'), where('fecha', 'in', ['2026-12-27']))))
    await assertFails(getDoc(doc(anonimo(), 'visitas/autorizada')))
    await assertFails(getDoc(doc(como('conserjeOtro'), 'visitas/autorizada')))
  })

  test('conserjería marca el ingreso de una autorizada, firmado; no cambia nada más', async () => {
    const ref = doc(como('conserje'), 'visitas/autorizada')
    await assertFails(updateDoc(ref, { estado: 'Ingresó', ingreso_en: serverTimestamp(), ingreso_por: 'conserje', nombre: 'Otro' }))
    await assertFails(updateDoc(ref, { estado: 'Ingresó', ingreso_en: serverTimestamp(), ingreso_por: 'admin' }))
    await assertSucceeds(updateDoc(ref, { estado: 'Ingresó', ingreso_en: serverTimestamp(), ingreso_por: 'conserje' }))
    await assertFails(updateDoc(ref, { estado: 'Ingresó', ingreso_en: serverTimestamp(), ingreso_por: 'conserje' }), 'una vez ingresada, no se vuelve a marcar')
  })

  test('el comité y otro edificio no marcan ingresos', async () => {
    await assertFails(updateDoc(doc(como('comite'), 'visitas/autorizada'), { estado: 'Ingresó', ingreso_en: serverTimestamp(), ingreso_por: 'comite' }))
    await assertFails(updateDoc(doc(como('conserjeOtro'), 'visitas/autorizada'), { estado: 'Ingresó', ingreso_en: serverTimestamp(), ingreso_por: 'conserjeOtro' }))
  })

  test('conserjería anota una visita sin aviso; nadie la inventa como autorizada', async () => {
    await assertSucceeds(setDoc(doc(como('conserje'), 'visitas/nueva'), sinAviso('conserje')))
    await assertFails(setDoc(doc(como('conserje'), 'visitas/b'), sinAviso('conserje', { estado: 'Autorizada' })))
    await assertFails(setDoc(doc(como('conserje'), 'visitas/c'), sinAviso('conserje', { origen: 'residente' })))
    await assertFails(setDoc(doc(como('conserje'), 'visitas/d'), sinAviso('conserje', { patente: 'XX' })))
    await assertFails(setDoc(doc(como('conserje'), 'visitas/e'), sinAviso('conserje', { unidad_huella: 'h' })))
    await assertFails(setDoc(doc(como('comite'), 'visitas/f'), sinAviso('comite')))
    await assertFails(setDoc(doc(anonimo(), 'visitas/g'), sinAviso('x')))
  })

  test('una visita no se borra', async () => {
    await assertFails(deleteDoc(doc(como('admin'), 'visitas/autorizada')))
  })
})

describe('Patentes', () => {
  const patente = (uid, extra = {}) => ({ condominio_id: 'demo', patente: 'AB1234', unidad_etiqueta: 'Torre B · 101', descripcion: 'Moto azul', actualizado_en: serverTimestamp(), actualizado_por: uid, ...extra })

  test('la administración carga y borra; conserjería y comité leen', async () => {
    await assertSucceeds(setDoc(doc(como('admin'), 'patentes/demo__AB1234'), patente('admin')))
    await assertSucceeds(getDoc(doc(como('conserje'), 'patentes/demo__BCDF12')))
    await assertSucceeds(getDoc(doc(como('comite'), 'patentes/demo__BCDF12')))
    await assertFails(setDoc(doc(como('conserje'), 'patentes/demo__AB1234'), patente('conserje')))
    await assertSucceeds(deleteDoc(doc(como('admin'), 'patentes/demo__BCDF12')))
  })

  test('el id es edificio + patente y la patente tiene formato chileno', async () => {
    await assertFails(setDoc(doc(como('admin'), 'patentes/demo__AB9999'), patente('admin')))
    await assertFails(setDoc(doc(como('admin'), 'patentes/demo__AB'), patente('admin', { patente: 'AB' })))
    await assertFails(setDoc(doc(como('admin'), 'patentes/otro__AB1234'), patente('admin', { condominio_id: 'otro' })))
  })

  test('nadie de fuera la lee ni la pisa', async () => {
    await assertFails(getDoc(doc(anonimo(), 'patentes/demo__BCDF12')))
    await assertFails(getDoc(doc(como('conserjeOtro'), 'patentes/demo__BCDF12')))
    await assertFails(setDoc(doc(como('adminOtro'), 'patentes/demo__BCDF12'), patente('adminOtro', { condominio_id: 'otro', patente: 'BCDF12' })))
  })
})

describe('Encomiendas', () => {
  const nueva = (uid, extra = {}) => ({ condominio_id: 'demo', unidad_etiqueta: 'Torre A · 402', descripcion: 'Sobre Chilexpress', destinatario: 'Ana', estado: 'En conserjería', recibida_en: serverTimestamp(), recibida_por: uid, ...extra })
  const entrega = (uid, extra = {}) => ({ estado: 'Retirada', retirada_en: serverTimestamp(), retirada_por: uid, retirada_por_nombre: 'Ana Pérez', ...extra })

  test('conserjería la recibe firmada; el comité, un anónimo y otro edificio no', async () => {
    await assertSucceeds(setDoc(doc(como('conserje'), 'encomiendas/n'), nueva('conserje')))
    await assertFails(setDoc(doc(como('conserje'), 'encomiendas/a'), nueva('admin')))
    await assertFails(setDoc(doc(como('conserje'), 'encomiendas/b'), nueva('conserje', { estado: 'Retirada' })))
    await assertFails(setDoc(doc(como('conserje'), 'encomiendas/c'), nueva('conserje', { descripcion: '' })))
    await assertFails(setDoc(doc(como('comite'), 'encomiendas/d'), nueva('comite')))
    await assertFails(setDoc(doc(anonimo(), 'encomiendas/e'), nueva('x')))
    await assertFails(setDoc(doc(como('conserjeOtro'), 'encomiendas/f'), nueva('conserjeOtro')))
  })

  test('se entrega una vez, con el nombre de quien retira, y nada más cambia', async () => {
    const ref = doc(como('conserje'), 'encomiendas/caja')
    await assertFails(updateDoc(ref, entrega('conserje', { retirada_por_nombre: '' })))
    await assertFails(updateDoc(ref, { ...entrega('conserje'), unidad_etiqueta: 'Otra' }))
    await assertSucceeds(updateDoc(ref, entrega('conserje')))
    await assertFails(updateDoc(ref, entrega('conserje')), 'ya retirada')
  })

  test('el personal del edificio la lee; se lista acotada; no se borra', async () => {
    await assertSucceeds(getDoc(doc(como('comite'), 'encomiendas/caja')))
    await assertSucceeds(getDocs(query(collection(como('conserje'), 'encomiendas'), where('condominio_id', '==', 'demo'), where('estado', '==', 'En conserjería'))))
    await assertFails(getDoc(doc(anonimo(), 'encomiendas/caja')))
    await assertFails(deleteDoc(doc(como('admin'), 'encomiendas/caja')))
  })
})
