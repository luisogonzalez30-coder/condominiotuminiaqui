// Pruebas de firestore.rules para el fondo común de reserva (Ley 21.442 art. 39).
// Contra el emulador: npm run probar:reglas
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'

const PROYECTO = 'demo-condominio-fondo'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const ingreso = (extra = {}) => ({
  condominio_id: 'demo', tipo: 'recargo', concepto: 'Recargo 5% diciembre', monto: 250_000, fecha: '2026-12-31', periodo: '2026-12',
  estado: 'Registrado', creado_en: serverTimestamp(), creado_por: 'admin', ...extra,
})
const uso = (extra = {}) => ({
  condominio_id: 'demo', tipo: 'uso', clase: 'extraordinario', concepto: 'Bomba de agua quemada', monto: 900_000,
  fecha: '2026-12-20', periodo: '2026-12', estado: 'Por autorizar', creado_en: serverTimestamp(), creado_por: 'admin', ...extra,
})
const autorizar = (uid, estado = 'Autorizado', nota = '') => ({ estado, autorizacion: { por: uid, en: serverTimestamp(), nota } })

beforeEach(async () => {
  await entorno.clearFirestore()
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    const perfil = (uid, d) => setDoc(doc(db, 'usuarios_condominio', uid), d)
    await perfil('admin', { rol: 'ADMINISTRADOR', condominio_id: 'demo' })
    await perfil('adminOtro', { rol: 'ADMINISTRADOR', condominio_id: 'otro' })
    await perfil('comite', { rol: 'COMITE', condominio_id: 'demo' })
    await perfil('conserje', { rol: 'CONSERJERIA', condominio_id: 'demo' })
    await setDoc(doc(db, 'movimientos_fondo/pedido'), { ...uso(), creado_en: new Date('2026-12-20') })
    await setDoc(doc(db, 'movimientos_fondo/viejo'), { ...ingreso(), creado_en: new Date('2026-11-01') })
    await setDoc(doc(db, 'asambleas/cerrada1'), { condominio_id: 'demo', estado: 'Cerrada', fecha: '2026-12-10' })
    await setDoc(doc(db, 'asambleas/encurso1'), { condominio_id: 'demo', estado: 'En curso', fecha: '2026-12-27' })
    await setDoc(doc(db, 'asambleas/ajena1'), { condominio_id: 'otro', estado: 'Cerrada', fecha: '2026-12-10' })
  })
})

const como = (uid) => entorno.authenticatedContext(uid).firestore()
const nuevo = (uid, datos) => setDoc(doc(collection(como(uid), 'movimientos_fondo')), datos)

describe('Ingresos al fondo', () => {
  test('la administración anota; el comité, la conserjería y otro edificio no', async () => {
    await assertSucceeds(nuevo('admin', ingreso()))
    await assertFails(nuevo('comite', ingreso({ creado_por: 'comite' })))
    await assertFails(nuevo('conserje', ingreso({ creado_por: 'conserje' })))
    await assertFails(nuevo('adminOtro', ingreso({ creado_por: 'adminOtro' })))
  })

  test('forma: tipo conocido, periodo de la fecha, sin datos de uso', async () => {
    await assertSucceeds(nuevo('admin', ingreso({ tipo: 'multas_intereses' })))
    await assertFails(nuevo('admin', ingreso({ tipo: 'regalo' })))
    await assertFails(nuevo('admin', ingreso({ periodo: '2026-11' })))
    await assertFails(nuevo('admin', ingreso({ estado: 'Autorizado' })))
    await assertFails(nuevo('admin', ingreso({ clase: 'extraordinario' })))
  })

  test('un ingreso se borra solo dentro de las 24 h', async () => {
    const ref = doc(collection(como('admin'), 'movimientos_fondo'))
    await assertSucceeds(setDoc(ref, ingreso()))
    await assertSucceeds(deleteDoc(ref))
    await assertFails(deleteDoc(doc(como('admin'), 'movimientos_fondo/viejo')))
  })
})

describe('Usos del fondo', () => {
  test('la administración pide un uso extraordinario: nace por autorizar', async () => {
    await assertSucceeds(nuevo('admin', uso()))
    await assertFails(nuevo('admin', uso({ estado: 'Autorizado' })))
    await assertFails(nuevo('admin', uso({ autorizacion: { por: 'admin', en: serverTimestamp(), nota: '' } })))
  })

  test('el comité autoriza con su firma; la administración no se autoriza a sí misma', async () => {
    await assertFails(updateDoc(doc(como('admin'), 'movimientos_fondo/pedido'), autorizar('admin')))
    await assertFails(updateDoc(doc(como('comite'), 'movimientos_fondo/pedido'), autorizar('admin')))
    await assertSucceeds(updateDoc(doc(como('comite'), 'movimientos_fondo/pedido'), autorizar('comite')))
  })

  test('al autorizar, el comité no cambia el monto; rechazar exige motivo', async () => {
    await assertFails(updateDoc(doc(como('comite'), 'movimientos_fondo/pedido'), { ...autorizar('comite'), monto: 1 }))
    await assertFails(updateDoc(doc(como('comite'), 'movimientos_fondo/pedido'), autorizar('comite', 'Rechazado', '')))
    await assertSucceeds(updateDoc(doc(como('comite'), 'movimientos_fondo/pedido'), autorizar('comite', 'Rechazado', 'Se paga con gasto común ordinario.')))
  })

  test('lo ya decidido no se vuelve a decidir ni se borra', async () => {
    await assertSucceeds(updateDoc(doc(como('comite'), 'movimientos_fondo/pedido'), autorizar('comite')))
    await assertFails(updateDoc(doc(como('comite'), 'movimientos_fondo/pedido'), autorizar('comite', 'Rechazado', 'cambio de opinión')))
    await assertFails(deleteDoc(doc(como('admin'), 'movimientos_fondo/pedido')))
  })

  test('un uso por autorizar se puede retirar', async () => {
    await assertSucceeds(deleteDoc(doc(como('admin'), 'movimientos_fondo/pedido')))
  })

  test('mantención ordinaria: solo con una asamblea cerrada del mismo edificio', async () => {
    const ordinario = (extra) => uso({ clase: 'mantencion_ordinaria', estado: 'Autorizado', materia_id: 'm2', ...extra })
    await assertSucceeds(nuevo('admin', ordinario({ asamblea_id: 'cerrada1' })))
    await assertFails(nuevo('admin', ordinario({ asamblea_id: 'encurso1' })))
    await assertFails(nuevo('admin', ordinario({ asamblea_id: 'ajena1' })))
    await assertFails(nuevo('admin', ordinario({ asamblea_id: 'no-existe' })))
    await assertFails(nuevo('admin', uso({ clase: 'mantencion_ordinaria', estado: 'Por autorizar' })))
    await assertFails(nuevo('admin', uso({ asamblea_id: 'cerrada1' })))
  })

  test('el comité lee; la conserjería no', async () => {
    await assertSucceeds(getDocs(query(collection(como('comite'), 'movimientos_fondo'), where('condominio_id', '==', 'demo'))))
    await assertFails(getDoc(doc(como('conserje'), 'movimientos_fondo/pedido')))
  })
})

describe('Configuración (documentos/fondo_reserva)', () => {
  const ref = (db) => doc(db, 'condominios/demo/documentos/fondo_reserva')
  const config = (uid = 'admin', extra = {}) => ({
    porcentaje_recargo: 5, porcentaje_personal: 20, saldo_inicial: 3_000_000, saldo_inicial_fecha: '2026-12-01',
    actualizado_en: serverTimestamp(), actualizado_por: uid, ...extra,
  })

  test('la administración la guarda; el comité la lee y no la cambia', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), config()))
    await assertSucceeds(getDoc(ref(como('comite'))))
    await assertFails(setDoc(ref(como('comite')), config('comite')))
    await assertFails(getDoc(ref(como('conserje'))))
  })

  test('porcentajes entre 0 y 100 y saldo entero no negativo', async () => {
    await assertFails(setDoc(ref(como('admin')), config('admin', { porcentaje_recargo: 120 })))
    await assertFails(setDoc(ref(como('admin')), config('admin', { saldo_inicial: -1 })))
    await assertFails(setDoc(ref(como('admin')), config('admin', { saldo_inicial: 10.5 })))
    await assertSucceeds(setDoc(ref(como('admin')), config('admin', { porcentaje_recargo: 3.5 })))
  })
})
