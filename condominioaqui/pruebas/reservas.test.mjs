// Pruebas de firestore.rules para las reservas de espacios comunes, contra el emulador.
//   npm run probar:reglas
// Cada prueba negativa tiene su gemela positiva: así se sabe que falla por el permiso.
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'

const PROYECTO = 'demo-condominio-reservas'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const ID_RESERVA = 'demo__quincho__2026-12-24__0'
const reserva = (extra = {}) => ({
  condominio_id: 'demo', espacio_id: 'quincho', espacio_nombre: 'Quincho', fecha: '2026-12-24', mes: '2026-12',
  bloque: 0, inicio: '12:00', fin: '16:00', unidad_huella: 'h', unidad_etiqueta: 'Torre A · 101',
  estado: 'Confirmada', creada_en: new Date('2026-12-20'), ...extra,
})
const espacio = (uid = 'admin', extra = {}) => ({
  nombre: 'Quincho', descripcion: 'Con parrilla', bloques: [{ inicio: '12:00', fin: '16:00' }],
  dias_anticipacion: 30, max_por_unidad: 2, activo: true,
  actualizado_en: serverTimestamp(), actualizado_por: uid, ...extra,
})
const cancelacion = (uid = 'admin', extra = {}) => ({
  estado: 'Cancelada', cancelada_en: serverTimestamp(), cancelada_por: uid, motivo_cancelacion: 'Mantención del quincho', ...extra,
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
    await setDoc(doc(db, 'reservas', ID_RESERVA), reserva())
  })
})

const comoResidente = () => entorno.unauthenticatedContext().firestore()
const como = (uid) => entorno.authenticatedContext(uid).firestore()
const refEspacio = (db, c = 'demo', e = 'quincho') => doc(db, `condominios/${c}/espacios_reservables/${e}`)
const refReserva = (db) => doc(db, 'reservas', ID_RESERVA)

describe('Reservas: espacios reservables', () => {
  test('el administrador configura un espacio; el de otro edificio no', async () => {
    await assertSucceeds(setDoc(refEspacio(como('admin')), espacio()))
    await assertFails(setDoc(refEspacio(como('adminOtro')), espacio('adminOtro')))
  })

  test('el comité y la conserjería no configuran espacios', async () => {
    await assertFails(setDoc(refEspacio(como('comite')), espacio('comite')))
    await assertFails(setDoc(refEspacio(como('conserje')), espacio('conserje')))
    await assertFails(setDoc(refEspacio(comoResidente()), espacio('nadie')))
  })

  test('se rechaza una configuración fuera de rango o con campos extra', async () => {
    const db = como('admin')
    await assertFails(setDoc(refEspacio(db), espacio('admin', { dias_anticipacion: 365 })))
    await assertFails(setDoc(refEspacio(db), espacio('admin', { max_por_unidad: 0 })))
    await assertFails(setDoc(refEspacio(db), espacio('admin', { bloques: [] })))
    await assertFails(setDoc(refEspacio(db), espacio('admin', { precio: 1000 })))
    await assertFails(setDoc(refEspacio(db, 'demo', 'Quincho Grande'), espacio()))
    await assertFails(setDoc(refEspacio(db), espacio('otro-uid')))
    await assertSucceeds(setDoc(refEspacio(db), espacio()))
  })

  test('cualquiera lee los espacios (nombres y horarios)', async () => {
    await entorno.withSecurityRulesDisabled((ctx) => setDoc(refEspacio(ctx.firestore()), { nombre: 'Quincho' }))
    await assertSucceeds(getDoc(refEspacio(comoResidente())))
  })
})

describe('Reservas: las reservas', () => {
  test('el personal del edificio las lee; un residente sin cuenta y otro edificio no', async () => {
    await assertSucceeds(getDoc(refReserva(como('admin'))))
    await assertSucceeds(getDoc(refReserva(como('comite'))))
    await assertSucceeds(getDoc(refReserva(como('conserje'))))
    await assertSucceeds(getDocs(query(collection(como('conserje'), 'reservas'), where('condominio_id', '==', 'demo'))))
    await assertFails(getDoc(refReserva(comoResidente())))
    await assertFails(getDoc(refReserva(como('adminOtro'))))
    await assertFails(getDocs(query(collection(comoResidente(), 'reservas'), where('condominio_id', '==', 'demo'))))
  })

  test('ningún cliente crea ni borra reservas: eso lo hace el servidor', async () => {
    const nueva = doc(como('admin'), 'reservas', 'demo__quincho__2026-12-25__0')
    await assertFails(setDoc(nueva, reserva({ fecha: '2026-12-25' })))
    await assertFails(setDoc(doc(comoResidente(), 'reservas', 'demo__quincho__2026-12-25__0'), reserva({ fecha: '2026-12-25' })))
    await assertFails(deleteDoc(refReserva(como('admin'))))
  })

  test('el administrador cancela con motivo, firmado por él', async () => {
    await assertSucceeds(updateDoc(refReserva(como('admin')), cancelacion()))
  })

  test('no se cancela sin motivo, con otra firma o tocando otros campos', async () => {
    const db = como('admin')
    await assertFails(updateDoc(refReserva(db), cancelacion('admin', { motivo_cancelacion: '' })))
    await assertFails(updateDoc(refReserva(db), cancelacion('otro')))
    await assertFails(updateDoc(refReserva(db), { ...cancelacion(), unidad_etiqueta: 'Torre B · 202' }))
    await assertFails(updateDoc(refReserva(db), { ...cancelacion(), cancelada_en: new Date('2020-01-01') }))
  })

  test('el comité, la conserjería y otro edificio no cancelan', async () => {
    await assertFails(updateDoc(refReserva(como('comite')), cancelacion('comite')))
    await assertFails(updateDoc(refReserva(como('conserje')), cancelacion('conserje')))
    await assertFails(updateDoc(refReserva(como('adminOtro')), cancelacion('adminOtro')))
  })

  test('una reserva cancelada no se reabre desde el cliente', async () => {
    await entorno.withSecurityRulesDisabled((ctx) =>
      setDoc(refReserva(ctx.firestore()), reserva({ estado: 'Cancelada', motivo_cancelacion: 'x', cancelada_por: 'admin', cancelada_en: new Date() })))
    await assertFails(updateDoc(refReserva(como('admin')), { estado: 'Confirmada' }))
  })
})
