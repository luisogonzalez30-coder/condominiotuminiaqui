// Pruebas de firestore.rules contra el emulador de Firestore.
//
//   npm run probar:reglas
//
// Por qué existen: las reglas de este producto se escribieron renombrando, a
// mano y con reemplazos de texto, las del producto municipal, y NADIE las había
// ejecutado nunca. Leerlas no alcanza: una regla puede compilar y aun así
// decir lo contrario de lo que su comentario promete.
//
// Convención: un caso normal afirma el comportamiento CORRECTO y tiene que
// pasar. Un caso con `{ todo: '...' }` afirma el comportamiento correcto que
// HOY NO se cumple: la suite sigue verde, pero cada hueco queda listado en la
// salida con su motivo. Cuando se arregle uno, el caso empieza a pasar y hay que
// quitarle el `todo` — si se olvida, `npm run probar:reglas` lo avisa porque un
// `todo` que pasa se imprime igual, y es la señal de que ya no es un hueco.

import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'

const PROYECTO = 'demo-condominio'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})

after(async () => {
  await entorno.cleanup()
})

// Datos de partida, escritos sin pasar por las reglas.
beforeEach(async () => {
  await entorno.clearFirestore()
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'condominios/demo'), {
      nombre: 'Condominio Demo',
      torres: [{ nombre: 'Torre A', pisos: 3, unidades_por_piso: 2 }],
      espacios_comunes: ['Piscina', 'Hall de acceso'],
    })
    await setDoc(doc(db, 'condominios/otro'), { nombre: 'Otro Condominio' })

    const perfil = (uid, datos) => setDoc(doc(db, 'usuarios_condominio', uid), datos)
    await perfil('admin', { rol: 'ADMINISTRADOR', condominio_id: 'demo', area: 'Administración' })
    await perfil('adminOtro', { rol: 'ADMINISTRADOR', condominio_id: 'otro', area: 'Administración' })
    await perfil('comiteMant', { rol: 'COMITE', condominio_id: 'demo', area: 'Mantención y Obras' })
    // Un Comité de Administración de verdad: no tiene área.
    await perfil('comiteReal', { rol: 'COMITE', condominio_id: 'demo' })
    await perfil('conserje', { rol: 'CONSERJERIA', condominio_id: 'demo' })

    const solicitud = (id, area) =>
      setDoc(doc(db, 'solicitudes', id), {
        categoria: 'Filtracion_techumbre',
        ubicacion: { tipo: 'espacio_comun', espacio_comun: 'Piscina' },
        estado: 'Pendiente',
        condominio_id: 'demo',
        area,
        equipo_asignado: '',
        nombre_residente: 'Residente Prueba',
        contacto_residente: '+56912345678',
        fecha_creacion: new Date(),
      })
    await solicitud('s-mant', 'Mantención y Obras')
    await solicitud('s-seg', 'Seguridad')

    await setDoc(doc(db, 'tickets_condominio/T-1'), {
      solicitud_id: 's-mant',
      condominio_id: 'demo',
      categoria: 'Filtracion_techumbre',
      estado: 'Pendiente',
      upvotes: 1,
      fecha_creacion: new Date(),
    })
    await setDoc(doc(db, 'condominios/demo/mantenciones/extintores'), {
      ultima_fecha: '2026-08-01',
      proveedor: 'Extintores del Sur',
    })
    await setDoc(doc(db, 'personal/p1'), { condominio_id: 'demo', area: 'Conserjería', nombre: 'Conserje 1' })
  })
})

const comoResidente = () => entorno.unauthenticatedContext().firestore()
const como = (uid) => entorno.authenticatedContext(uid).firestore()

// Lo que hace crearSolicitud(): solicitud + ticket público + marca del dispositivo,
// en un solo lote atómico (las reglas lo exigen con getAfter).
function enviarReporte(db, { id = 's-nueva', ticket = 'T-9', dispositivo = 'disp-1', condominio = 'demo' } = {}) {
  const lote = writeBatch(db)
  lote.set(doc(db, 'solicitudes', id), {
    categoria: 'Filtracion_techumbre',
    ubicacion: { tipo: 'espacio_comun', espacio_comun: 'Piscina' },
    estado: 'Pendiente',
    condominio_id: condominio,
    nivel_gravedad: 'Alta',
    area: 'Mantención y Obras',
    direccion_texto: 'junto a la reja',
    detalles_adicionales: 'gotea hace dos días',
    dispositivo_id: dispositivo,
    fecha_creacion: serverTimestamp(),
  })
  lote.set(doc(db, 'tickets_condominio', ticket), {
    solicitud_id: id,
    condominio_id: condominio,
    categoria: 'Filtracion_techumbre',
    estado: 'Pendiente',
    fecha_creacion: serverTimestamp(),
  })
  lote.set(doc(db, 'dispositivos_condominio', dispositivo), { ultimo_reporte: serverTimestamp() })
  return lote.commit()
}

describe('El residente (sin cuenta)', () => {
  test('puede enviar un reporte', async () => {
    await assertSucceeds(enviarReporte(comoResidente()))
  })

  test('no puede enviar dos reportes seguidos desde el mismo dispositivo', async () => {
    const db = comoResidente()
    await assertSucceeds(enviarReporte(db))
    await assertFails(enviarReporte(db, { id: 's-2', ticket: 'T-10' }))
  })

  test('no puede enviar un reporte a un condominio que no existe', async () => {
    await assertFails(enviarReporte(comoResidente(), { condominio: 'fantasma' }))
  })

  test('no puede leer las solicitudes (llevan nombre y teléfono)', async () => {
    await assertFails(getDoc(doc(comoResidente(), 'solicitudes/s-mant')))
  })

  test('no puede leer el registro de mantenciones', async () => {
    await assertFails(getDoc(doc(comoResidente(), 'condominios/demo/mantenciones/extintores')))
  })

  test('no puede cambiar el estado de un ticket', async () => {
    await assertFails(updateDoc(doc(comoResidente(), 'tickets_condominio/T-1'), { estado: 'Resuelto' }))
  })

  test('sí puede sumar su voto "+1" a un ticket', async () => {
    await assertSucceeds(updateDoc(doc(comoResidente(), 'tickets_condominio/T-1'), { upvotes: 2 }))
  })

  test('no puede descargar el historial de tickets (consulta sin filtrar por estado activo)', async () => {
    const consulta = query(collection(comoResidente(), 'tickets_condominio'), where('condominio_id', '==', 'demo'))
    await assertFails(getDocs(consulta))
  })

  test('sí puede hacer la búsqueda de duplicados: activos, con tope', async () => {
    const consulta = query(
      collection(comoResidente(), 'tickets_condominio'),
      where('condominio_id', '==', 'demo'),
      where('estado', 'in', ['Pendiente', 'En Proceso']),
      limit(15),
    )
    await assertSucceeds(getDocs(consulta))
  })

  test('no puede pedir tickets activos sin tope de resultados', async () => {
    const consulta = query(
      collection(comoResidente(), 'tickets_condominio'),
      where('estado', 'in', ['Pendiente', 'En Proceso']),
    )
    await assertFails(getDocs(consulta))
  })
})

describe('Aislamiento entre condominios', () => {
  test('el administrador lee las solicitudes de SU condominio', async () => {
    await assertSucceeds(getDoc(doc(como('admin'), 'solicitudes/s-mant')))
  })

  test('el administrador de otro condominio NO las lee', async () => {
    await assertFails(getDoc(doc(como('adminOtro'), 'solicitudes/s-mant')))
  })

  test('el administrador de otro condominio NO registra mantenciones ajenas', async () => {
    await assertFails(setDoc(doc(como('adminOtro'), 'condominios/demo/mantenciones/extintores'), { ultima_fecha: '2026-09-01' }))
  })

  test('ningún cliente puede crear ni editar un condominio', async () => {
    await assertFails(setDoc(doc(como('admin'), 'condominios/nuevo'), { nombre: 'Nuevo' }))
    await assertFails(updateDoc(doc(como('admin'), 'condominios/demo'), { nombre: 'Hackeado' }))
  })
})

describe('Roles', () => {
  test('el administrador puede asignar un equipo a una solicitud', async () => {
    await assertSucceeds(updateDoc(doc(como('admin'), 'solicitudes/s-mant'), { equipo_asignado: 'Maestro', estado: 'En Proceso' }))
  })

  test('el administrador registra una mantención; el comité NO', async () => {
    await assertSucceeds(setDoc(doc(como('admin'), 'condominios/demo/mantenciones/red_humeda'), { ultima_fecha: '2026-09-01' }))
    await assertFails(setDoc(doc(como('comiteMant'), 'condominios/demo/mantenciones/red_humeda'), { ultima_fecha: '2026-09-01' }))
  })

  test('el comité puede LEER el registro de mantenciones (es su control cruzado)', async () => {
    await assertSucceeds(getDoc(doc(como('comiteReal'), 'condominios/demo/mantenciones/extintores')))
  })

  test('un comité sin área puede LEER todas las solicitudes del condominio', async () => {
    await assertSucceeds(getDoc(doc(como('comiteReal'), 'solicitudes/s-seg')))
  })

  test('un comité sin área NO puede modificar solicitudes', async () => {
    await assertFails(updateDoc(doc(como('comiteReal'), 'solicitudes/s-mant'), { estado: 'En Proceso' }))
  })

  test('el comité con área solo modifica las de SU área', async () => {
    await assertSucceeds(updateDoc(doc(como('comiteMant'), 'solicitudes/s-mant'), { estado: 'En Proceso' }))
    await assertFails(updateDoc(doc(como('comiteMant'), 'solicitudes/s-seg'), { estado: 'En Proceso' }))
  })

  test('el administrador puede dar de alta al personal de conserjería', async () => {
    await assertSucceeds(setDoc(doc(como('admin'), 'personal/p2'), { condominio_id: 'demo', area: 'Conserjería', nombre: 'Conserje 2' }))
  })

  test('el administrador puede crear un usuario COMITE o CONSERJERIA, pero no otro ADMINISTRADOR', async () => {
    const db = como('admin')
    await assertSucceeds(setDoc(doc(db, 'usuarios_condominio/nuevo1'), { rol: 'CONSERJERIA', condominio_id: 'demo' }))
    await assertFails(setDoc(doc(db, 'usuarios_condominio/nuevo2'), { rol: 'ADMINISTRADOR', condominio_id: 'demo' }))
  })

  test('nadie se autoasigna un perfil con rol', async () => {
    await assertFails(setDoc(doc(como('uid-cualquiera'), 'usuarios_condominio/uid-cualquiera'), { rol: 'ADMINISTRADOR', condominio_id: 'demo' }))
    await assertFails(setDoc(doc(comoResidente(), 'usuarios_condominio/x'), { rol: 'ADMINISTRADOR', condominio_id: 'demo' }))
  })

  test('el conserje no puede reescribir condominio_id, categoría ni ubicación', async () => {
    const ref = doc(como('conserje'), 'solicitudes/s-mant')
    await assertFails(updateDoc(ref, { condominio_id: 'otro' }))
    await assertFails(updateDoc(ref, { categoria: 'Otra' }))
    await assertFails(updateDoc(ref, { ubicacion: { tipo: 'espacio_comun', espacio_comun: 'Hall de acceso' } }))
  })

  test('el conserje sí puede seguir cambiando el estado de una solicitud', async () => {
    await assertSucceeds(updateDoc(doc(como('conserje'), 'solicitudes/s-mant'), { estado: 'En Proceso' }))
  })
})
