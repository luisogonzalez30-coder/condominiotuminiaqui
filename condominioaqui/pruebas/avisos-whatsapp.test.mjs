// Reglas de lo que tocan los avisos por WhatsApp (Cloud Functions):
//   - cuentas_unidad.contacto_whatsapp: teléfono opcional al que se avisa de los cobros
//   - avisos_whatsapp: el libro de avisos (lo escribe solo el servidor; lo lee el administrador)
//   - colecciones internas del bot (webhook_vistos, limites, conversaciones_whatsapp,
//     configuracion): cerradas del todo
// Misma convención de siempre: cada prueba negativa lleva su gemela positiva.
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'

const PROYECTO = 'demo-condominio-avisos' // propio: corre en paralelo con los otros archivos
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const A = 'K7M2XQ9P4R3T'
const NUEVA = 'H4N8WZ3C6D2F'

const unidadNueva = (extra = {}) => ({
  condominio_id: 'demo', torre: 'Torre A', unidad: '102', etiqueta: 'Torre A · 102',
  activa: true, creada_en: serverTimestamp(), creada_por: 'admin', ...extra,
})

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
    await setDoc(doc(db, 'cuentas_unidad', A), {
      condominio_id: 'demo', torre: 'Torre A', unidad: '101', etiqueta: 'Torre A · 101',
      activa: true, creada_en: new Date('2026-09-01'), creada_por: 'admin',
    })
    await setDoc(doc(db, 'avisos_whatsapp', 'cobro_emitido_x'), { condominio_id: 'demo', estado: 'enviado', tipo: 'cobro_emitido' })
    await setDoc(doc(db, 'avisos_whatsapp', 'cobro_emitido_y'), { condominio_id: 'otro', estado: 'enviado', tipo: 'cobro_emitido' })
  })
})

const como = (uid) => entorno.authenticatedContext(uid).firestore()
const residente = () => entorno.unauthenticatedContext().firestore()

describe('cuentas_unidad.contacto_whatsapp: crear', () => {
  test('el administrador crea una unidad con teléfono válido', async () => {
    await assertSucceeds(setDoc(doc(como('admin'), 'cuentas_unidad', NUEVA), unidadNueva({ contacto_whatsapp: '+56912345678' })))
  })

  test('el teléfono es opcional: sin él se crea igual (como antes)', async () => {
    await assertSucceeds(setDoc(doc(como('admin'), 'cuentas_unidad', NUEVA), unidadNueva()))
  })

  test('formatos inválidos se rechazan', async () => {
    for (const malo of ['912345678', '+56 9 1234 5678', '+56812345678', '+5691234567', '+569123456789', 'hola', 12345678, null]) {
      await assertFails(setDoc(doc(como('admin'), 'cuentas_unidad', NUEVA), unidadNueva({ contacto_whatsapp: malo })))
    }
  })

  test('comité, conserjería y otro administrador no crean unidades', async () => {
    for (const uid of ['comite', 'conserje', 'adminOtro']) {
      await assertFails(setDoc(doc(como(uid), 'cuentas_unidad', NUEVA), unidadNueva({ creada_por: uid, contacto_whatsapp: '+56912345678' })))
    }
  })
})

describe('cuentas_unidad.contacto_whatsapp: actualizar', () => {
  const ref = (db) => doc(db, 'cuentas_unidad', A)

  test('el administrador agrega, cambia y borra (con vacío) el teléfono', async () => {
    const db = como('admin')
    await assertSucceeds(updateDoc(ref(db), { contacto_whatsapp: '+56987654321' }))
    await assertSucceeds(updateDoc(ref(db), { contacto_whatsapp: '+56911112222' }))
    await assertSucceeds(updateDoc(ref(db), { contacto_whatsapp: '' }))
  })

  test('un teléfono mal formado se rechaza', async () => {
    await assertFails(updateDoc(ref(como('admin')), { contacto_whatsapp: '987654321' }))
    await assertFails(updateDoc(ref(como('admin')), { contacto_whatsapp: '+56 9 8765 4321' }))
  })

  test('sigue sin poder cambiar torre, unidad ni etiqueta (la ampliación no abrió nada más)', async () => {
    await assertFails(updateDoc(ref(como('admin')), { contacto_whatsapp: '+56987654321', torre: 'Torre Z' }))
    await assertFails(updateDoc(ref(como('admin')), { etiqueta: 'otra' }))
    await assertSucceeds(updateDoc(ref(como('admin')), { activa: false }))
  })

  test('los demás no pueden poner un teléfono', async () => {
    for (const db of [como('comite'), como('conserje'), como('adminOtro'), residente()]) {
      await assertFails(updateDoc(ref(db), { contacto_whatsapp: '+56987654321' }))
    }
  })
})

describe('avisos_whatsapp (el libro)', () => {
  test('el administrador lee un aviso de SU condominio', async () => {
    await assertSucceeds(getDoc(doc(como('admin'), 'avisos_whatsapp', 'cobro_emitido_x')))
  })

  test('el administrador lista los de su condominio, filtrando por él', async () => {
    const snap = await assertSucceeds(getDocs(query(collection(como('admin'), 'avisos_whatsapp'), where('condominio_id', '==', 'demo'))))
    if (snap.size !== 1) throw new Error(`debería ver 1 aviso, vio ${snap.size}`)
  })

  test('NO lee los de otro condominio, ni listando sin filtro', async () => {
    await assertFails(getDoc(doc(como('admin'), 'avisos_whatsapp', 'cobro_emitido_y')))
    await assertFails(getDocs(collection(como('admin'), 'avisos_whatsapp')))
  })

  test('comité, conserjería, otro administrador y residentes no los leen', async () => {
    for (const db of [como('comite'), como('conserje'), como('adminOtro'), residente()]) {
      await assertFails(getDoc(doc(db, 'avisos_whatsapp', 'cobro_emitido_x')))
    }
  })

  test('nadie escribe desde un navegador, ni el administrador', async () => {
    await assertFails(setDoc(doc(como('admin'), 'avisos_whatsapp', 'nuevo'), { condominio_id: 'demo', estado: 'enviado' }))
    await assertFails(updateDoc(doc(como('admin'), 'avisos_whatsapp', 'cobro_emitido_x'), { estado: 'omitido' }))
  })
})

describe('colecciones internas del bot: cerradas del todo', () => {
  for (const coleccion of ['webhook_vistos', 'limites', 'conversaciones_whatsapp', 'configuracion']) {
    test(`${coleccion}: ni leer ni escribir, ni siquiera el administrador`, async () => {
      for (const db of [como('admin'), como('comite'), residente()]) {
        await assertFails(getDoc(doc(db, coleccion, 'x')))
        await assertFails(setDoc(doc(db, coleccion, 'x'), { a: 1 }))
      }
    })
  }
})
