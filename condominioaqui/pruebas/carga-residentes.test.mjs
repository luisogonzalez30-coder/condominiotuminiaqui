// Reglas de la carga masiva de teléfonos: cuentas_unidad.contacto_whatsapp escrito en lotes.
//
//   npm run probar:reglas
//
// Lo que importa: el tamaño de lote que usa la app (400) NO choca con el tope de accesos a
// documentos de las reglas, y un lote que toque UNA sola unidad ajena falla entero (es atómico).

import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, setDoc, updateDoc, writeBatch } from 'firebase/firestore'

const PROYECTO = 'demo-carga-residentes'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const como = (uid) => entorno.authenticatedContext(uid).firestore()
// Las reglas de UPDATE no miran el formato del código (solo el de CREATE): bastan ids distintos.
const CODIGOS = Array.from({ length: 450 }, (_, i) => `U${String(i).padStart(11, '0')}`)
const AJENA = 'M3K6N9Q2S5U8'

beforeEach(async () => {
  await entorno.clearFirestore()
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'condominios/demo'), { nombre: 'Demo' })
    await setDoc(doc(db, 'condominios/otro'), { nombre: 'Otro' })
    await setDoc(doc(db, 'usuarios_condominio/admin'), { rol: 'ADMINISTRADOR', condominio_id: 'demo' })
    await setDoc(doc(db, 'usuarios_condominio/comite'), { rol: 'COMITE', condominio_id: 'demo' })
    const base = { torre: 'Torre A', activa: true, creada_en: new Date(), creada_por: 'admin' }
    for (let i = 0; i < CODIGOS.length; i += 100) {
      const lote = writeBatch(db)
      CODIGOS.slice(i, i + 100).forEach((c, j) => lote.set(doc(db, 'cuentas_unidad', c), { ...base, condominio_id: 'demo', unidad: String(i + j), etiqueta: `Torre A · ${i + j}` }))
      await lote.commit()
    }
    await setDoc(doc(db, 'cuentas_unidad', AJENA), { ...base, condominio_id: 'otro', unidad: '1', etiqueta: 'Torre A · 1' })
  })
})

const telefono = (i) => `+569${String(10000000 + i)}`
const lote = (db, codigos, valor = telefono) => {
  const l = writeBatch(db)
  codigos.forEach((c, i) => l.update(doc(db, 'cuentas_unidad', c), { contacto_whatsapp: valor(i) }))
  return l.commit()
}

describe('carga masiva de teléfonos', () => {
  test('un lote de 400 unidades pasa (es el tamaño real que usa la app)', async () => {
    assert.equal(new Set(CODIGOS).size, 450, 'los códigos de prueba deben ser distintos')
    await assertSucceeds(lote(como('admin'), CODIGOS.slice(0, 400)))
  })

  test('también pasa borrar (cadena vacía)', async () => {
    await assertSucceeds(lote(como('admin'), CODIGOS.slice(0, 10)))
    await assertSucceeds(lote(como('admin'), CODIGOS.slice(0, 10), () => ''))
  })

  test('el formato del teléfono lo exige la regla, no solo la pantalla', async () => {
    const db = como('admin')
    for (const malo of ['912345678', '+56 9 1234 5678', '+56812345678', '+5691234567', 'hola']) {
      await assertFails(updateDoc(doc(db, 'cuentas_unidad', CODIGOS[0]), { contacto_whatsapp: malo }))
    }
  })

  test('un lote con UNA unidad de otro condominio falla entero (nada se guarda)', async () => {
    await assertFails(lote(como('admin'), [...CODIGOS.slice(0, 50), AJENA]))
    await entorno.withSecurityRulesDisabled(async (ctx) => {
      const { getDoc } = await import('firebase/firestore')
      assert.equal((await getDoc(doc(ctx.firestore(), 'cuentas_unidad', CODIGOS[0]))).data().contacto_whatsapp, undefined)
    })
  })

  test('el Comité, un residente sin cuenta y el administrador de otro condominio no pueden', async () => {
    await assertFails(lote(como('comite'), CODIGOS.slice(0, 5)))
    await assertFails(lote(entorno.unauthenticatedContext().firestore(), CODIGOS.slice(0, 5)))
    await entorno.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'usuarios_condominio/adminOtro'), { rol: 'ADMINISTRADOR', condominio_id: 'otro' })
    })
    await assertFails(lote(como('adminOtro'), CODIGOS.slice(0, 5)))
  })

  test('no se puede aprovechar para cambiar otros campos de la unidad', async () => {
    const db = como('admin')
    await assertFails(updateDoc(doc(db, 'cuentas_unidad', CODIGOS[0]), { contacto_whatsapp: '+56912345678', torre: 'Torre Z' }))
    await assertFails(updateDoc(doc(db, 'cuentas_unidad', CODIGOS[0]), { contacto_whatsapp: '+56912345678', condominio_id: 'otro' }))
  })
})

import assert from 'node:assert/strict'
