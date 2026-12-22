// Reglas para administradores con VARIOS edificios (usuarios_condominio.condominios_ids).
//
//   npm run probar:reglas
//
// Lo que se prueba, en orden de gravedad:
//   1. Un administrador ve y gestiona SOLO los edificios de su lista (y no el de otro cliente).
//   2. Ningún cliente puede escribir `condominios_ids`: ni creando un Comité, ni editando un perfil
//      (propio o ajeno). Esa lista es la llave de acceso; si un navegador pudiera tocarla, un
//      administrador podría darse (o darle a un usuario que él controla) la comunidad de otro cliente.
//   3. Los perfiles anteriores a esta función (sin lista) siguen funcionando igual.

import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'

const PROYECTO = 'demo-multi-edificio'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const como = (uid) => entorno.authenticatedContext(uid).firestore()

beforeEach(async () => {
  await entorno.clearFirestore()
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    for (const id of ['torres-a', 'torres-b', 'ajeno']) await setDoc(doc(db, 'condominios', id), { nombre: id })

    const perfil = (uid, datos) => setDoc(doc(db, 'usuarios_condominio', uid), datos)
    // Administrador con dos edificios.
    await perfil('adminVarios', { rol: 'ADMINISTRADOR', condominio_id: 'torres-a', condominios_ids: ['torres-a', 'torres-b'], area: 'todos' })
    // Administrador de otro cliente: un solo edificio, sin lista (perfil "antiguo").
    await perfil('adminAjeno', { rol: 'ADMINISTRADOR', condominio_id: 'ajeno', area: 'todos' })
    await perfil('comiteA', { rol: 'COMITE', condominio_id: 'torres-a', area: 'Seguridad' })
    await perfil('conserjeB', { rol: 'CONSERJERIA', condominio_id: 'torres-b' })

    for (const [id, cond] of [['sa', 'torres-a'], ['sb', 'torres-b'], ['sx', 'ajeno']]) {
      await setDoc(doc(db, 'solicitudes', id), {
        categoria: 'Filtracion_techumbre', ubicacion: { tipo: 'espacio_comun', espacio_comun: 'Piscina' },
        estado: 'Pendiente', condominio_id: cond, area: 'Seguridad', fecha_creacion: new Date(),
      })
    }
    await setDoc(doc(db, 'condominios/torres-b/mantenciones/extintores'), { ultima_fecha: '2026-08-01' })
  })
})

describe('lectura y gestión de solicitudes', () => {
  test('el administrador lee las solicitudes de TODOS sus edificios', async () => {
    const db = como('adminVarios')
    await assertSucceeds(getDoc(doc(db, 'solicitudes/sa')))
    await assertSucceeds(getDoc(doc(db, 'solicitudes/sb')))
  })

  test('no lee las de otro cliente', async () => {
    await assertFails(getDoc(doc(como('adminVarios'), 'solicitudes/sx')))
  })

  test('puede listar por edificio propio, y no el ajeno', async () => {
    const db = como('adminVarios')
    await assertSucceeds(getDocs(query(collection(db, 'solicitudes'), where('condominio_id', '==', 'torres-b'))))
    await assertFails(getDocs(query(collection(db, 'solicitudes'), where('condominio_id', '==', 'ajeno'))))
  })

  test('no puede listar sin filtrar (traería también el edificio ajeno)', async () => {
    await assertFails(getDocs(collection(como('adminVarios'), 'solicitudes')))
  })

  test('gestiona (actualiza) solicitudes de sus dos edificios, no del ajeno', async () => {
    const db = como('adminVarios')
    await assertSucceeds(updateDoc(doc(db, 'solicitudes/sa'), { estado: 'En Proceso' }))
    await assertSucceeds(updateDoc(doc(db, 'solicitudes/sb'), { estado: 'En Proceso' }))
    await assertFails(updateDoc(doc(db, 'solicitudes/sx'), { estado: 'En Proceso' }))
  })

  test('el administrador del otro cliente no ve ninguno de los dos', async () => {
    const db = como('adminAjeno')
    await assertFails(getDoc(doc(db, 'solicitudes/sa')))
    await assertFails(getDoc(doc(db, 'solicitudes/sb')))
  })

  test('lee el cumplimiento (subcolección) de sus edificios, no de otro', async () => {
    await assertSucceeds(getDoc(doc(como('adminVarios'), 'condominios/torres-b/mantenciones/extintores')))
    await assertFails(getDoc(doc(como('adminAjeno'), 'condominios/torres-b/mantenciones/extintores')))
  })
})

describe('perfiles sin lista (anteriores a esta función)', () => {
  test('siguen funcionando con su único edificio, y solo ese', async () => {
    await assertSucceeds(getDoc(doc(como('adminAjeno'), 'solicitudes/sx')))
    await assertFails(getDoc(doc(como('adminAjeno'), 'solicitudes/sa')))
  })

  test('Comité y Conserjería no heredan los edificios del administrador', async () => {
    await assertSucceeds(getDoc(doc(como('conserjeB'), 'solicitudes/sb')))
    await assertFails(getDoc(doc(como('conserjeB'), 'solicitudes/sa')))
    await assertFails(getDoc(doc(como('comiteA'), 'solicitudes/sb')))
  })
})

describe('crear datos en un edificio', () => {
  const unidad = (cond) => ({
    condominio_id: cond, torre: 'Torre A', unidad: '101', etiqueta: 'Torre A · 101',
    activa: true, creada_en: serverTimestamp(), creada_por: 'adminVarios',
  })

  test('crea unidades en cualquiera de sus edificios, no en el ajeno', async () => {
    const db = como('adminVarios')
    await assertSucceeds(setDoc(doc(db, 'cuentas_unidad', 'K7M2XQ9P4R3T'), unidad('torres-a')))
    await assertSucceeds(setDoc(doc(db, 'cuentas_unidad', 'H4N8WZ3C6D2F'), unidad('torres-b')))
    await assertFails(setDoc(doc(db, 'cuentas_unidad', 'M3K6N9Q2S5U8'), unidad('ajeno')))
  })

  test('agrega personal en sus edificios, no en el ajeno', async () => {
    const db = como('adminVarios')
    await assertSucceeds(setDoc(doc(db, 'personal', 'p-b'), { condominio_id: 'torres-b', area: 'Seguridad', nombre: 'X' }))
    await assertFails(setDoc(doc(db, 'personal', 'p-x'), { condominio_id: 'ajeno', area: 'Seguridad', nombre: 'X' }))
  })
})

describe('la lista `condominios_ids` no la escribe ningún cliente', () => {
  const comite = (extra = {}) => ({
    nombre: 'Nuevo', correo: 'n@x.cl', rol: 'COMITE', area: 'Seguridad', telefono: '',
    condominio_id: 'torres-b', fecha_creacion: serverTimestamp(), ...extra,
  })

  test('crea un Comité en cualquiera de sus edificios', async () => {
    const db = como('adminVarios')
    await assertSucceeds(setDoc(doc(db, 'usuarios_condominio/nuevo1'), comite()))
    await assertSucceeds(setDoc(doc(db, 'usuarios_condominio/nuevo2'), comite({ condominio_id: 'torres-a' })))
  })

  test('no crea un Comité en el edificio de otro cliente', async () => {
    await assertFails(setDoc(doc(como('adminVarios'), 'usuarios_condominio/nuevo3'), comite({ condominio_id: 'ajeno' })))
  })

  test('no puede crear un usuario con `condominios_ids` (daría acceso a otro cliente)', async () => {
    const db = como('adminVarios')
    await assertFails(setDoc(doc(db, 'usuarios_condominio/trampa1'), comite({ condominios_ids: ['torres-b', 'ajeno'] })))
    await assertFails(setDoc(doc(db, 'usuarios_condominio/trampa2'), comite({ condominios_ids: ['torres-b'] })))
  })

  test('no puede crear otro ADMINISTRADOR', async () => {
    await assertFails(setDoc(doc(como('adminVarios'), 'usuarios_condominio/trampa3'), comite({ rol: 'ADMINISTRADOR' })))
  })

  test('no puede agregar edificios a su propio perfil', async () => {
    const db = como('adminVarios')
    await assertFails(updateDoc(doc(db, 'usuarios_condominio/adminVarios'), { condominios_ids: ['torres-a', 'torres-b', 'ajeno'] }))
  })

  test('un administrador sin lista tampoco puede dársela', async () => {
    await assertFails(updateDoc(doc(como('adminAjeno'), 'usuarios_condominio/adminAjeno'), { condominios_ids: ['ajeno', 'torres-a'] }))
  })

  test('no puede dársela a otro usuario de su edificio', async () => {
    await assertFails(updateDoc(doc(como('adminVarios'), 'usuarios_condominio/comiteA'), { condominios_ids: ['torres-a', 'ajeno'] }))
  })

  test('no puede cambiar el rol ni el edificio de un perfil', async () => {
    const db = como('adminVarios')
    await assertFails(updateDoc(doc(db, 'usuarios_condominio/comiteA'), { rol: 'ADMINISTRADOR' }))
    await assertFails(updateDoc(doc(db, 'usuarios_condominio/comiteA'), { condominio_id: 'ajeno' }))
  })

  test('sí puede editar datos de contacto de usuarios de sus edificios', async () => {
    const db = como('adminVarios')
    await assertSucceeds(updateDoc(doc(db, 'usuarios_condominio/comiteA'), { telefono: '+56911112222' }))
    await assertSucceeds(updateDoc(doc(db, 'usuarios_condominio/conserjeB'), { nombre: 'Otro nombre' }))
  })

  test('no toca perfiles de otro cliente', async () => {
    await assertFails(updateDoc(doc(como('adminVarios'), 'usuarios_condominio/adminAjeno'), { telefono: '+56911112222' }))
  })
})

describe('el catálogo de edificios sigue cerrado a escritura', () => {
  test('ningún administrador crea un condominio desde el navegador (lo hace el servidor)', async () => {
    await assertFails(setDoc(doc(como('adminVarios'), 'condominios/nuevo'), { nombre: 'Nuevo' }))
  })
})
