// Pruebas de firestore.rules para la cobranza: interés por mora en el cobro, la configuración de
// la tasa y la bitácora de gestiones. Contra el emulador: npm run probar:reglas
// Cada prueba negativa tiene su gemela positiva: así se sabe que falla por el permiso.
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'

const PROYECTO = 'demo-condominio-cobranza'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const A = 'K7M2XQ9P4R3T'
const cobroNuevo = (extra = {}) => ({
  condominio_id: 'demo', codigo_unidad: A, periodo: '2027-01', unidad_etiqueta: 'Torre A · 101',
  concepto: 'Gasto común', monto: 102_250, vencimiento: '2027-01-10', estado: 'Pendiente',
  fecha_creacion: serverTimestamp(), creado_por: 'admin', ...extra,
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
    await setDoc(doc(db, `cuentas_unidad/${A}`), { condominio_id: 'demo', torre: 'Torre A', unidad: '101', etiqueta: 'Torre A · 101', activa: true, creada_en: new Date('2026-09-01'), creada_por: 'admin' })
    await setDoc(doc(db, `gastos_comunes/${A}_2026-12`), {
      condominio_id: 'demo', codigo_unidad: A, periodo: '2026-12', unidad_etiqueta: 'Torre A · 101', concepto: 'Gasto común',
      monto: 102_300, interes_mora: 2300, mora_hasta: '2026-11-25', vencimiento: '2026-12-10', estado: 'Pendiente',
      fecha_creacion: new Date('2026-11-25'), creado_por: 'admin',
    })
    await setDoc(doc(db, 'gestiones_cobranza/previa'), { condominio_id: 'demo', unidad_etiqueta: 'Torre A · 101', tipo: 'aviso', nota: '', creado_en: new Date('2026-12-01'), creado_por: 'admin', rol: 'ADMINISTRADOR' })
    await setDoc(doc(db, 'gestiones_cobranza/ajena'), { condominio_id: 'otro', unidad_etiqueta: 'Torre Z · 1', tipo: 'aviso', nota: '', creado_en: new Date('2026-12-01'), creado_por: 'adminOtro', rol: 'ADMINISTRADOR' })
  })
})

const como = (uid) => entorno.authenticatedContext(uid).firestore()
const anonimo = () => entorno.unauthenticatedContext().firestore()

describe('Interés por mora en el cobro', () => {
  test('el cobro del mes puede nacer con el interés y su corte', async () => {
    await assertSucceeds(setDoc(doc(como('admin'), `gastos_comunes/${A}_2027-01`), cobroNuevo({ interes_mora: 2250, mora_hasta: '2026-12-25' })))
  })

  test('el interés es una parte del monto, nunca el todo ni negativo', async () => {
    await assertFails(setDoc(doc(como('admin'), `gastos_comunes/${A}_2027-01`), cobroNuevo({ interes_mora: 102_250, mora_hasta: '2026-12-25' })))
    await assertFails(setDoc(doc(como('admin'), `gastos_comunes/${A}_2027-01`), cobroNuevo({ interes_mora: -1, mora_hasta: '2026-12-25' })))
    await assertFails(setDoc(doc(como('admin'), `gastos_comunes/${A}_2027-01`), cobroNuevo({ interes_mora: 1.5, mora_hasta: '2026-12-25' })))
    await assertFails(setDoc(doc(como('admin'), `gastos_comunes/${A}_2027-01`), cobroNuevo({ interes_mora: 100, mora_hasta: 'ayer' })))
  })

  test('el interés y su corte no se reescriben después; el resto del cobro sí', async () => {
    const ref = doc(como('admin'), `gastos_comunes/${A}_2026-12`)
    const firma = { actualizado_en: serverTimestamp(), actualizado_por: 'admin' }
    await assertSucceeds(updateDoc(ref, { vencimiento: '2026-12-15', ...firma }))
    await assertFails(updateDoc(ref, { interes_mora: 0, ...firma }))
    await assertFails(updateDoc(ref, { mora_hasta: '2026-12-01', ...firma }))
  })
})

describe('Configuración de la tasa (documentos/cobranza)', () => {
  const ref = (db) => doc(db, 'condominios/demo/documentos/cobranza')
  const config = (uid = 'admin', extra = {}) => ({ tasa_mora_mensual: 1.5, dias_gracia: 5, vigente_desde: '2026-12-27', actualizado_en: serverTimestamp(), actualizado_por: uid, ...extra })

  test('la administración la guarda; el comité la lee y no la cambia', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), config()))
    await assertSucceeds(getDoc(ref(como('comite'))))
    await assertFails(setDoc(ref(como('comite')), config('comite')))
  })

  test('nadie de fuera la lee: ni un anónimo, ni conserjería, ni otro edificio', async () => {
    await entorno.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'condominios/demo/documentos/cobranza'), { tasa_mora_mensual: 1.5, dias_gracia: 0, vigente_desde: '2026-12-01' }))
    await assertFails(getDoc(ref(anonimo())))
    await assertFails(getDoc(ref(como('conserje'))))
    await assertFails(getDoc(ref(como('adminOtro'))))
    await assertFails(setDoc(ref(como('adminOtro')), config('adminOtro')))
  })

  test('ataja un error de tipeo y exige los campos', async () => {
    await assertFails(setDoc(ref(como('admin')), config('admin', { tasa_mora_mensual: 15 })))
    await assertFails(setDoc(ref(como('admin')), config('admin', { dias_gracia: 45 })))
    await assertFails(setDoc(ref(como('admin')), config('admin', { vigente_desde: 'hoy' })))
    await assertFails(setDoc(ref(como('admin')), config('admin', { extra: true })))
    await assertFails(setDoc(ref(como('admin')), config('otro')))
  })

  test('no abre el resto de los documentos del edificio', async () => {
    await assertFails(setDoc(doc(como('admin'), 'condominios/demo/documentos/otro'), config()))
  })
})

describe('Bitácora de gestiones', () => {
  const nueva = (uid, extra = {}) => ({ condominio_id: 'demo', unidad_etiqueta: 'Torre A · 101', tipo: 'convenio', nota: '3 cuotas desde enero', creado_en: serverTimestamp(), creado_por: uid, rol: 'ADMINISTRADOR', ...extra })
  const ref = (db, id = 'nueva') => doc(db, `gestiones_cobranza/${id}`)

  test('la administración anota sus gestiones', async () => {
    await assertSucceeds(setDoc(ref(como('admin')), nueva('admin')))
    await assertSucceeds(setDoc(ref(como('admin'), 'b'), nueva('admin', { tipo: 'escalado_comite', nota: '' })))
  })

  test('el comité anota acuerdos con texto, pero no gestiones de la administración', async () => {
    await assertSucceeds(setDoc(ref(como('comite')), nueva('comite', { tipo: 'acuerdo_comite', rol: 'COMITE', nota: 'Se autoriza suspender el cable' })))
    await assertFails(setDoc(ref(como('comite'), 'b'), nueva('comite', { tipo: 'acuerdo_comite', rol: 'COMITE', nota: '' })))
    await assertFails(setDoc(ref(como('comite'), 'c'), nueva('comite', { tipo: 'convenio', rol: 'COMITE' })))
    await assertFails(setDoc(ref(como('admin'), 'd'), nueva('admin', { tipo: 'acuerdo_comite' })))
  })

  test('nadie se hace pasar por otro rol ni firma por otro', async () => {
    await assertFails(setDoc(ref(como('comite')), nueva('comite', { tipo: 'acuerdo_comite', rol: 'ADMINISTRADOR', nota: 'x' })))
    await assertFails(setDoc(ref(como('admin')), nueva('comite')))
  })

  test('conserjería, un anónimo y otro edificio no leen ni escriben', async () => {
    await assertSucceeds(getDoc(ref(como('comite'), 'previa')))
    await assertFails(getDoc(ref(como('conserje'), 'previa')))
    await assertFails(getDoc(ref(anonimo(), 'previa')))
    await assertFails(getDoc(ref(como('admin'), 'ajena')))
    await assertFails(setDoc(ref(como('conserje')), nueva('conserje', { rol: 'CONSERJERIA' })))
    await assertFails(setDoc(ref(como('adminOtro')), nueva('adminOtro')))
  })

  test('se lista acotada al edificio', async () => {
    await assertSucceeds(getDocs(query(collection(como('admin'), 'gestiones_cobranza'), where('condominio_id', '==', 'demo'))))
    await assertFails(getDocs(collection(como('admin'), 'gestiones_cobranza')))
  })

  test('es una constancia: no se edita ni se borra', async () => {
    await assertFails(updateDoc(ref(como('admin'), 'previa'), { nota: 'otra cosa' }))
    await assertFails(deleteDoc(ref(como('admin'), 'previa')))
  })

  test('la nota tiene tope y el tipo tiene que existir', async () => {
    await assertFails(setDoc(ref(como('admin')), nueva('admin', { nota: 'x'.repeat(501) })))
    await assertFails(setDoc(ref(como('admin')), nueva('admin', { tipo: 'cortar_agua' })))
  })
})
