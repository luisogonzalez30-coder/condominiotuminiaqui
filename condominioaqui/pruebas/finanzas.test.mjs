// Pruebas de firestore.rules para la cuenta mensual (movimientos_caja y rendiciones).
// Contra el emulador: npm run probar:reglas
// Cada prueba negativa tiene su gemela positiva: así se sabe que falla por el permiso.
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'

const PROYECTO = 'demo-condominio-finanzas'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const movimiento = (uid = 'admin', extra = {}) => ({
  condominio_id: 'demo', tipo: 'egreso', categoria: 'consumos', concepto: 'Luz espacios comunes', proveedor: 'CGE',
  monto: 185_000, fecha: '2026-12-05', periodo: '2026-12', documento_tipo: 'boleta', documento_numero: '12345',
  creado_en: serverTimestamp(), creado_por: uid, ...extra,
})

const foto = (extra = {}) => ({
  condominio_id: 'demo', periodo: '2026-12', estado: 'Enviada', saldo_inicial: 1_000_000,
  ingresos: { gastos_comunes: 4_000_000, intereses_mora: 20_000, otros: 0, total: 4_020_000, pagos_recibidos: 40 },
  ingresos_por_categoria: {}, egresos_total: 185_000, egresos_por_categoria: { consumos: 185_000 },
  cantidad_movimientos: 1, egresos_sin_documento: 0, saldo_final: 4_835_000, nota_administracion: '',
  envios: 1, enviada_por: 'admin', enviada_en: serverTimestamp(), ...extra,
})

beforeEach(async () => {
  await entorno.clearFirestore()
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    const perfil = (uid, d) => setDoc(doc(db, 'usuarios_condominio', uid), d)
    await perfil('admin', { rol: 'ADMINISTRADOR', condominio_id: 'demo' })
    await perfil('adminOtro', { rol: 'ADMINISTRADOR', condominio_id: 'otro' })
    await perfil('comite', { rol: 'COMITE', condominio_id: 'demo' })
    await perfil('conserje', { rol: 'CONSERJERIA', condominio_id: 'demo' })
    await setDoc(doc(db, 'movimientos_caja/m1'), { ...movimiento(), creado_en: new Date('2026-12-05') })
    await setDoc(doc(db, 'movimientos_caja/nov'), { ...movimiento('admin', { fecha: '2026-11-05', periodo: '2026-11' }), creado_en: new Date('2026-11-05') })
    await setDoc(doc(db, 'rendiciones/demo__2026-11'), { ...foto({ periodo: '2026-11', estado: 'Aprobada' }), enviada_en: new Date('2026-12-01'), revision: { decision: 'aprobada', nota: '', por: 'comite', en: new Date('2026-12-02') } })
    await setDoc(doc(db, 'movimientos_caja/ajeno'), { ...movimiento('adminOtro', { condominio_id: 'otro' }), creado_en: new Date('2026-12-05') })
  })
})

const como = (uid) => entorno.authenticatedContext(uid).firestore()
const firma = (uid = 'admin') => ({ actualizado_en: serverTimestamp(), actualizado_por: uid })

describe('Movimientos de caja', () => {
  test('la administración anota un egreso del mes abierto', async () => {
    await assertSucceeds(setDoc(doc(collection(como('admin'), 'movimientos_caja')), movimiento()))
  })

  test('el comité y la conserjería no anotan; la otra administración tampoco', async () => {
    await assertFails(setDoc(doc(collection(como('comite'), 'movimientos_caja')), movimiento('comite')))
    await assertFails(setDoc(doc(collection(como('conserje'), 'movimientos_caja')), movimiento('conserje')))
    await assertFails(setDoc(doc(collection(como('adminOtro'), 'movimientos_caja')), movimiento('adminOtro')))
  })

  test('forma: categoría del tipo, fecha dentro del mes, monto entero', async () => {
    const nuevo = (extra) => setDoc(doc(collection(como('admin'), 'movimientos_caja')), movimiento('admin', extra))
    await assertSucceeds(nuevo({ tipo: 'ingreso', categoria: 'uso_espacios' }))
    await assertFails(nuevo({ tipo: 'ingreso', categoria: 'consumos' }))
    await assertFails(nuevo({ fecha: '2026-11-30' }))
    await assertFails(nuevo({ monto: 10.5 }))
    await assertFails(nuevo({ monto: 0 }))
    await assertFails(nuevo({ respaldo_url: 'https://otro.cl/boleta.png' }))
    await assertSucceeds(nuevo({ respaldo_url: 'https://res.cloudinary.com/x/image/upload/boleta.png' }))
  })

  test('el comité lee los movimientos; la conserjería no', async () => {
    await assertSucceeds(getDocs(query(collection(como('comite'), 'movimientos_caja'), where('condominio_id', '==', 'demo'))))
    await assertFails(getDoc(doc(como('conserje'), 'movimientos_caja/m1')))
    await assertFails(getDoc(doc(como('admin'), 'movimientos_caja/ajeno')))
  })

  test('un mes con cuenta aprobada queda congelado', async () => {
    await assertFails(setDoc(doc(collection(como('admin'), 'movimientos_caja')), movimiento('admin', { fecha: '2026-11-10', periodo: '2026-11' })))
    await assertFails(updateDoc(doc(como('admin'), 'movimientos_caja/nov'), { monto: 1, ...firma() }))
    await assertFails(deleteDoc(doc(como('admin'), 'movimientos_caja/nov')))
  })

  test('mientras el mes está abierto se corrige y se borra, sin cambiarlo de mes', async () => {
    const ref = doc(como('admin'), 'movimientos_caja/m1')
    await assertSucceeds(updateDoc(ref, { monto: 190_000, ...firma() }))
    await assertFails(updateDoc(ref, { periodo: '2027-01', fecha: '2027-01-02', ...firma() }))
    await assertFails(updateDoc(ref, { monto: 1, actualizado_en: serverTimestamp(), actualizado_por: 'otro' }))
    await assertSucceeds(deleteDoc(ref))
  })
})

describe('Cuenta del mes (rendiciones)', () => {
  const ref = (db, id = 'demo__2026-12') => doc(db, 'rendiciones', id)

  test('la administración la envía una vez, con su firma; el comité no puede enviarla', async () => {
    await assertFails(setDoc(ref(como('comite')), foto({ enviada_por: 'comite' })))
    await assertFails(setDoc(ref(como('admin'), 'demo__2027-01'), foto()))
    await assertFails(setDoc(ref(como('admin')), foto({ estado: 'Aprobada' })))
    await assertSucceeds(setDoc(ref(como('admin')), foto()))
  })

  test('enviada, el mes queda congelado para la administración', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), foto()))
    await assertFails(updateDoc(doc(como('admin'), 'movimientos_caja/m1'), { monto: 1, ...firma() }))
    await assertFails(setDoc(doc(collection(como('admin'), 'movimientos_caja')), movimiento()))
  })

  test('el comité aprueba con su firma; la administración no se aprueba a sí misma', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), foto()))
    const aprobar = (uid) => updateDoc(ref(como(uid)), { estado: 'Aprobada', revision: { decision: 'aprobada', nota: '', por: uid, en: serverTimestamp() } })
    await assertFails(aprobar('admin'))
    await assertFails(updateDoc(ref(como('comite')), { estado: 'Aprobada', revision: { decision: 'aprobada', nota: '', por: 'admin', en: serverTimestamp() } }))
    await assertSucceeds(aprobar('comite'))
  })

  test('al decidir, el comité no puede cambiar los totales', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), foto()))
    await assertFails(updateDoc(ref(como('comite')), { estado: 'Aprobada', saldo_final: 1, revision: { decision: 'aprobada', nota: '', por: 'comite', en: serverTimestamp() } }))
  })

  test('observar exige decir qué corregir, y reabre el mes', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), foto()))
    await assertFails(updateDoc(ref(como('comite')), { estado: 'Observada', revision: { decision: 'observada', nota: '', por: 'comite', en: serverTimestamp() } }))
    await assertSucceeds(updateDoc(ref(como('comite')), { estado: 'Observada', revision: { decision: 'observada', nota: 'Falta la boleta del gas.', por: 'comite', en: serverTimestamp() } }))
    await assertSucceeds(updateDoc(doc(como('admin'), 'movimientos_caja/m1'), { documento_numero: '999', ...firma() }))
  })

  test('después de observada, la administración reenvía y el contador sube', async () => {
    await entorno.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'rendiciones/demo__2026-12'), { ...foto({ estado: 'Observada' }), enviada_en: new Date('2026-12-20'), revision: { decision: 'observada', nota: 'Falta la boleta.', por: 'comite', en: new Date('2026-12-21') } })
    })
    await assertFails(updateDoc(ref(como('admin')), { estado: 'Enviada', envios: 1, enviada_por: 'admin', enviada_en: serverTimestamp() }))
    await assertFails(updateDoc(ref(como('admin')), { estado: 'Enviada', envios: 2, enviada_por: 'admin', enviada_en: serverTimestamp(), revision: null }))
    await assertSucceeds(updateDoc(ref(como('admin')), { estado: 'Enviada', envios: 2, saldo_final: 4_830_000, enviada_por: 'admin', enviada_en: serverTimestamp() }))
  })

  test('una cuenta aprobada no se cambia ni se borra', async () => {
    await assertFails(updateDoc(ref(como('comite'), 'demo__2026-11'), { estado: 'Observada', revision: { decision: 'observada', nota: 'x', por: 'comite', en: serverTimestamp() } }))
    await assertFails(updateDoc(ref(como('admin'), 'demo__2026-11'), { estado: 'Enviada', envios: 2, enviada_por: 'admin', enviada_en: serverTimestamp() }))
    await assertFails(deleteDoc(ref(como('admin'), 'demo__2026-11')))
  })

  test('el comité lee; la conserjería y otro edificio no', async () => {
    await assertSucceeds(getDoc(ref(como('comite'), 'demo__2026-11')))
    await assertFails(getDoc(ref(como('conserje'), 'demo__2026-11')))
    await assertFails(getDoc(ref(como('adminOtro'), 'demo__2026-11')))
  })
})
