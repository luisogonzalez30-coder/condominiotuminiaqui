// Pruebas de firestore.rules para asambleas, votos y alícuotas. npm run probar:reglas
// Cada prueba negativa tiene su gemela positiva: así se sabe que falla por el permiso.
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'
import { idVoto } from '../src/utils/asambleas.js'

const PROYECTO = 'demo-condominio-asambleas'
const A = 'asamblea0000001'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await entorno.cleanup() })

const datos = (uid, extra = {}) => ({
  condominio_id: 'demo', tipo: 'ordinaria', titulo: 'Asamblea anual', fecha: '2027-03-10',
  hora_primera: '19:00', hora_segunda: '19:30', modalidad: 'presencial', lugar: 'Sala multiuso', enlace: '',
  citada_por: 'administrador', quorum_primera: 33, quorum_segunda: 0, votacion_remota: false,
  materias: [{ id: 'm1', texto: 'Cuenta', regla: 'mayoria_asistentes', abierta: false }],
  estado: 'Citada', asistentes: [], creada_por: uid, creada_en: serverTimestamp(),
  actualizado_por: uid, actualizado_en: serverTimestamp(), ...extra,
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
    const base = datos('admin', { creada_en: new Date(), actualizado_en: new Date() })
    await setDoc(doc(db, `asambleas/${A}`), { ...base, estado: 'En curso', asistentes: ['Torre A · 402'] })
    await setDoc(doc(db, 'asambleas/citada00000001'), base)
    await setDoc(doc(db, 'asambleas/cerrada0000001'), { ...base, estado: 'Cerrada' })
    await setDoc(doc(db, `votos_asamblea/${idVoto(A, 'm1', 'Torre A · 500')}`), {
      condominio_id: 'demo', asamblea_id: A, materia_id: 'm1', unidad_etiqueta: 'Torre A · 500', opcion: 'si', origen: 'remoto', creado_en: new Date(),
    })
  })
})

const como = (uid) => entorno.authenticatedContext(uid).firestore()
const firma = (uid) => ({ actualizado_por: uid, actualizado_en: serverTimestamp() })

describe('Asambleas', () => {
  test('administración y comité leen; conserjería y otro edificio no', async () => {
    await assertSucceeds(getDoc(doc(como('admin'), `asambleas/${A}`)))
    await assertSucceeds(getDocs(query(collection(como('comite'), 'asambleas'), where('condominio_id', '==', 'demo'))))
    await assertFails(getDoc(doc(como('conserje'), `asambleas/${A}`)))
    await assertFails(getDoc(doc(como('adminOtro'), `asambleas/${A}`)))
  })

  test('administración o comité citan, firmado; conserjería no', async () => {
    await assertSucceeds(setDoc(doc(como('admin'), 'asambleas/nueva1'), datos('admin')))
    await assertSucceeds(setDoc(doc(como('comite'), 'asambleas/nueva2'), datos('comite', { citada_por: 'presidente_comite' })))
    await assertFails(setDoc(doc(como('conserje'), 'asambleas/nueva3'), datos('conserje')))
    await assertFails(setDoc(doc(como('adminOtro'), 'asambleas/nueva4'), datos('adminOtro')))
    await assertFails(setDoc(doc(como('admin'), 'asambleas/nueva5'), datos('comite')), 'firma de otro')
  })

  test('la citación tiene que estar bien formada', async () => {
    const ref = (n) => doc(como('admin'), `asambleas/mala${n}`)
    await assertFails(setDoc(ref(1), datos('admin', { estado: 'En curso' })), 'nace citada')
    await assertFails(setDoc(ref(2), datos('admin', { hora_segunda: '18:00' })))
    await assertFails(setDoc(ref(3), datos('admin', { quorum_primera: 120 })))
    await assertFails(setDoc(ref(4), datos('admin', { materias: [] })))
    await assertFails(setDoc(ref(5), datos('admin', { enlace: 'javascript:alert(1)' })))
    await assertFails(setDoc(ref(6), datos('admin', { asistentes: ['Torre A · 1'] })))
    await assertFails(setDoc(ref(7), datos('admin', { resultados: [] })))
    await assertFails(setDoc(ref(8), datos('admin', { secreto: 1 })))
    await assertSucceeds(setDoc(ref(9), datos('admin', { modalidad: 'mixta', enlace: 'https://meet.example.com/x' })))
  })

  test('se inicia, se cierra y no se reabre; una citada se puede anular', async () => {
    const citada = doc(como('comite'), 'asambleas/citada00000001')
    await assertFails(updateDoc(citada, { estado: 'Cerrada', ...firma('comite') }), 'no salta de citada a cerrada')
    await assertSucceeds(updateDoc(citada, { estado: 'En curso', citacion_usada: 2, ...firma('comite') }))
    await assertSucceeds(updateDoc(citada, { asistentes: ['Torre A · 402'], ...firma('comite') }))
    await assertFails(updateDoc(citada, { estado: 'Citada', ...firma('comite') }), 'no vuelve atrás')
    await assertSucceeds(updateDoc(citada, { estado: 'Cerrada', resultados: [{ materia_id: 'm1', aprobada: true }], cerrada_en: serverTimestamp(), ...firma('comite') }))
    await assertFails(updateDoc(citada, { acta: { observaciones: 'x' }, ...firma('comite') }), 'cerrada no se toca')
    await assertFails(updateDoc(doc(como('admin'), 'asambleas/cerrada0000001'), { estado: 'En curso', ...firma('admin') }))
    const otra = doc(como('admin'), 'asambleas/nuevaAnular')
    await assertSucceeds(setDoc(otra, datos('admin')))
    await assertSucceeds(updateDoc(otra, { estado: 'Anulada', ...firma('admin') }))
    await assertFails(updateDoc(otra, { estado: 'Citada', ...firma('admin') }))
  })

  test('no cambia el edificio, el tipo ni quién la creó; no se borra', async () => {
    const ref = doc(como('admin'), 'asambleas/citada00000001')
    await assertFails(updateDoc(ref, { tipo: 'extraordinaria', ...firma('admin') }))
    await assertFails(updateDoc(ref, { creada_por: 'otro', ...firma('admin') }))
    await assertFails(updateDoc(ref, { titulo: 'Sin firma' }))
    await assertSucceeds(updateDoc(ref, { titulo: 'Asamblea anual 2027', ...firma('admin') }))
    await assertFails(deleteDoc(ref))
    await assertFails(updateDoc(doc(como('conserje'), 'asambleas/citada00000001'), { titulo: 'Otra', ...firma('conserje') }))
  })
})

describe('Votos', () => {
  const voto = (uid, etiqueta, extra = {}) => ({
    condominio_id: 'demo', asamblea_id: A, materia_id: 'm1', unidad_etiqueta: etiqueta, opcion: 'no',
    origen: 'presencial', registrado_por: uid, creado_en: serverTimestamp(), ...extra,
  })

  test('el personal anota el voto de la sala con el id de la unidad; una unidad vota una vez', async () => {
    const db = como('admin')
    await assertSucceeds(setDoc(doc(db, `votos_asamblea/${idVoto(A, 'm1', 'Torre A · 402')}`), voto('admin', 'Torre A · 402')))
    await assertFails(setDoc(doc(db, `votos_asamblea/${idVoto(A, 'm1', 'Torre A · 500')}`), voto('admin', 'Torre A · 500')), 'ya votó por la web')
    await assertFails(setDoc(doc(db, 'votos_asamblea/inventado'), voto('admin', 'Torre A · 403')))
    await assertFails(setDoc(doc(db, `votos_asamblea/${idVoto(A, 'm1', 'Torre A · 404')}`), voto('admin', 'Torre A · 404', { origen: 'remoto' })))
    await assertFails(setDoc(doc(db, `votos_asamblea/${idVoto(A, 'm1', 'Torre A · 405')}`), voto('admin', 'Torre A · 405', { opcion: 'quizás' })))
    await assertFails(setDoc(doc(como('conserje'), `votos_asamblea/${idVoto(A, 'm1', 'Torre A · 406')}`), voto('conserje', 'Torre A · 406')))
  })

  test('solo con la asamblea en curso', async () => {
    const id = idVoto('citada00000001', 'm1', 'Torre A · 402')
    await assertFails(setDoc(doc(como('admin'), `votos_asamblea/${id}`), voto('admin', 'Torre A · 402', { asamblea_id: 'citada00000001' })))
  })

  test('un voto de la sala se corrige borrándolo; el de la web no', async () => {
    const db = como('comite')
    const id = idVoto(A, 'm1', 'Torre A · 402')
    await assertSucceeds(setDoc(doc(db, `votos_asamblea/${id}`), voto('comite', 'Torre A · 402')))
    await assertFails(updateDoc(doc(db, `votos_asamblea/${id}`), { opcion: 'si' }))
    await assertSucceeds(deleteDoc(doc(db, `votos_asamblea/${id}`)))
    await assertFails(deleteDoc(doc(db, `votos_asamblea/${idVoto(A, 'm1', 'Torre A · 500')}`)))
  })

  test('el personal de cuentas lee los votos de su edificio', async () => {
    await assertSucceeds(getDocs(query(collection(como('comite'), 'votos_asamblea'), where('condominio_id', '==', 'demo'), where('asamblea_id', '==', A))))
    await assertFails(getDocs(query(collection(como('conserje'), 'votos_asamblea'), where('condominio_id', '==', 'demo'), where('asamblea_id', '==', A))))
    await assertFails(getDocs(query(collection(como('adminOtro'), 'votos_asamblea'), where('condominio_id', '==', 'demo'))))
  })
})

describe('Alícuotas', () => {
  const ref = (uid, c = 'demo') => doc(como(uid), `condominios/${c}/documentos/alicuotas`)
  const valores = { valores: { 'Torre A · 402': 1.25 }, actualizado_en: serverTimestamp() }

  test('las carga la administración y las lee el personal de cuentas', async () => {
    await assertSucceeds(setDoc(ref('admin'), { ...valores, actualizado_por: 'admin' }))
    await assertSucceeds(getDoc(ref('comite')))
    await assertFails(getDoc(ref('conserje')))
    await assertFails(setDoc(ref('comite'), { ...valores, actualizado_por: 'comite' }))
    await assertFails(setDoc(ref('adminOtro'), { ...valores, actualizado_por: 'adminOtro' }))
    await assertFails(setDoc(ref('admin'), { ...valores, actualizado_por: 'admin', extra: true }))
  })
})
