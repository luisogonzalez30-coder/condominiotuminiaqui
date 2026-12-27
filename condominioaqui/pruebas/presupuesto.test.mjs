// Pruebas de firestore.rules para el presupuesto anual (Ley 21.442 art. 22).
// Contra el emulador: npm run probar:reglas
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'

const PROYECTO = 'demo-condominio-presupuesto'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const borrador = (extra = {}) => ({
  condominio_id: 'demo', desde: '2027-01', estado: 'Borrador',
  partidas: { remuneraciones: 24_000_000, consumos: 3_600_000 },
  ingresos_proyectados: 30_000_000, fondo_disponible: 5_000_000, uso_fondo_proyectado: 0, recargo_pct: 0, nota: '',
  envios: 0, creado_en: serverTimestamp(), creado_por: 'admin', ...extra,
})
const guardado = (extra = {}) => ({ ...borrador(), creado_en: new Date('2026-11-20'), ...extra })
const firma = (uid = 'admin') => ({ actualizado_en: serverTimestamp(), actualizado_por: uid })
const decidir = (uid, estado, nota = '') => ({ estado, revision: { decision: estado === 'Aprobado' ? 'aprobado' : 'observado', nota, por: uid, en: serverTimestamp() } })

beforeEach(async () => {
  await entorno.clearFirestore()
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    const perfil = (uid, d) => setDoc(doc(db, 'usuarios_condominio', uid), d)
    await perfil('admin', { rol: 'ADMINISTRADOR', condominio_id: 'demo' })
    await perfil('adminOtro', { rol: 'ADMINISTRADOR', condominio_id: 'otro' })
    await perfil('comite', { rol: 'COMITE', condominio_id: 'demo' })
    await perfil('conserje', { rol: 'CONSERJERIA', condominio_id: 'demo' })
    await setDoc(doc(db, 'presupuestos/demo__2026-01'), guardado({ desde: '2026-01', estado: 'Aprobado', envios: 1, enviado_en: new Date('2025-11-30'), enviado_por: 'admin' }))
    await setDoc(doc(db, 'presupuestos/demo__2027-01'), guardado())
  })
})

const como = (uid) => entorno.authenticatedContext(uid).firestore()
const ref = (db, id = 'demo__2027-01') => doc(db, 'presupuestos', id)

describe('Presupuesto anual', () => {
  test('la administración crea el borrador con el id del período; nadie más', async () => {
    await assertSucceeds(setDoc(ref(como('admin'), 'demo__2028-01'), borrador({ desde: '2028-01' })))
    await assertFails(setDoc(ref(como('admin'), 'demo__2028-02'), borrador({ desde: '2028-01' })))
    await assertFails(setDoc(ref(como('comite'), 'demo__2028-01'), borrador({ desde: '2028-01', creado_por: 'comite' })))
    await assertFails(setDoc(ref(como('admin'), 'demo__2028-01'), borrador({ desde: '2028-01', estado: 'Aprobado' })))
    await assertFails(setDoc(ref(como('admin'), 'demo__2028-01'), borrador({ desde: '2028-01', partidas: { sueldo_gerente: 1 } })))
  })

  test('la administración edita el borrador y lo envía', async () => {
    await assertSucceeds(updateDoc(ref(como('admin')), { partidas: { remuneraciones: 25_000_000 }, ...firma() }))
    await assertFails(updateDoc(ref(como('admin')), { estado: 'Enviado', envios: 2, enviado_en: serverTimestamp(), enviado_por: 'admin', ...firma() }))
    await assertSucceeds(updateDoc(ref(como('admin')), { estado: 'Enviado', envios: 1, enviado_en: serverTimestamp(), enviado_por: 'admin', ...firma() }))
    await assertFails(updateDoc(ref(como('admin')), { nota: 'cambio después de enviado', ...firma() }))
  })

  test('el comité aprueba con su firma, sin tocar cifras; la administración no se aprueba', async () => {
    await assertSucceeds(updateDoc(ref(como('admin')), { estado: 'Enviado', envios: 1, enviado_en: serverTimestamp(), enviado_por: 'admin', ...firma() }))
    await assertFails(updateDoc(ref(como('admin')), decidir('admin', 'Aprobado')))
    await assertFails(updateDoc(ref(como('comite')), { ...decidir('comite', 'Aprobado'), ingresos_proyectados: 1 }))
    await assertFails(updateDoc(ref(como('comite')), decidir('comite', 'Observado', '')))
    await assertSucceeds(updateDoc(ref(como('comite')), decidir('comite', 'Aprobado')))
  })

  test('observado vuelve a la administración, que corrige y reenvía con la observación a la vista', async () => {
    await assertSucceeds(updateDoc(ref(como('admin')), { estado: 'Enviado', envios: 1, enviado_en: serverTimestamp(), enviado_por: 'admin', ...firma() }))
    await assertSucceeds(updateDoc(ref(como('comite')), decidir('comite', 'Observado', 'Falta la mantención del ascensor.')))
    await assertSucceeds(updateDoc(ref(como('admin')), { partidas: { remuneraciones: 24_000_000, mantencion: 2_400_000 }, ...firma() }))
    await assertFails(updateDoc(ref(como('admin')), { revision: null, ...firma() }))
    await assertSucceeds(updateDoc(ref(como('admin')), { estado: 'Enviado', envios: 2, enviado_en: serverTimestamp(), enviado_por: 'admin', ...firma() }))
  })

  test('aprobado no se toca ni se borra; un borrador nunca enviado sí se borra', async () => {
    await assertFails(updateDoc(ref(como('admin'), 'demo__2026-01'), { nota: 'x', ...firma() }))
    await assertFails(deleteDoc(ref(como('admin'), 'demo__2026-01')))
    await assertSucceeds(deleteDoc(ref(como('admin'))))
  })

  test('el comité lee; la conserjería y otro edificio no', async () => {
    await assertSucceeds(getDoc(ref(como('comite'))))
    await assertFails(getDoc(ref(como('conserje'))))
    await assertFails(getDoc(ref(como('adminOtro'))))
  })
})
