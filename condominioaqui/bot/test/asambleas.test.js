// Asambleas para el residente: ver las citadas y votar con el código de su unidad.
const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { crearComunidad, claveUnidad, idVoto } = require('../src/comunidad')
const { iniciarDb, limpiar, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('asambleas')
const COD = 'K7M2XQ9P4R3T'
const VECINO = 'H4N8WZ3C6D2F'
const AJENO = 'M2P9QX4R7T3K'
const ASAMBLEA = 'asambleaAbc123'
let ahoraMs

const peticion = (body) => ({ method: 'POST', body, query: {}, ip: '8.8.8.8', get: (h) => ({ origin: 'https://edificia.web.app' })[h.toLowerCase()] })
const montar = () => crearComunidad({ db, permitidos: ['https://edificia.web.app'], registro: silencio, ahora: () => ahoraMs })

const asamblea = (extra = {}) => ({
  condominio_id: 'alerces',
  tipo: 'ordinaria',
  titulo: 'Asamblea anual',
  fecha: '2026-12-27',
  hora_primera: '19:00',
  hora_segunda: '19:30',
  modalidad: 'mixta',
  lugar: 'Sala multiuso',
  enlace: 'https://meet.example.com/x',
  citada_por: 'administrador',
  quorum_primera: 33,
  quorum_segunda: 0,
  votacion_remota: true,
  estado: 'En curso',
  asistentes: ['Torre A · 999'],
  creada_por: 'admin1',
  materias: [
    { id: 'm1', texto: 'Cuenta de la administración', regla: 'mayoria_asistentes', abierta: true },
    { id: 'm2', texto: 'Pintura de fachada', regla: 'pct_total', pct: 66, abierta: false },
  ],
  ...extra,
})

beforeEach(async () => {
  await limpiar(projectId)
  ahoraMs = Date.parse('2026-12-27T22:00:00Z')
  await db.doc(`cuentas_unidad/${COD}`).set({ condominio_id: 'alerces', etiqueta: 'Torre A · 402', activa: true })
  await db.doc(`cuentas_unidad/${VECINO}`).set({ condominio_id: 'alerces', etiqueta: 'Torre A · 403', activa: true })
  await db.doc(`cuentas_unidad/${AJENO}`).set({ condominio_id: 'otro', etiqueta: 'T · 1', activa: true })
  await db.doc(`asambleas/${ASAMBLEA}`).set(asamblea())
})

describe('clave de la unidad', () => {
  // src/utils/asambleas.js fija los mismos valores (pruebas/asambleas.utils.test.mjs).
  it('es la misma que usa la web', () => {
    assert.equal(claveUnidad('Torre A · 101'), '03e838c18e33b5')
    assert.equal(claveUnidad('Casa 12'), '0272c4e36230fe')
    assert.equal(idVoto('abc', 'm1', 'Casa 12'), 'abc__m1__0272c4e36230fe')
  })
})

describe('votar', () => {
  it('guarda el voto con la etiqueta, una sola vez por materia', async () => {
    const manejar = montar()
    const base = { accion: 'votar', condominio: 'alerces', codigo: COD, asamblea: ASAMBLEA, materia: 'm1' }
    const r = await manejar(peticion({ ...base, opcion: 'si' }))
    assert.equal(r.codigo, 201)
    const voto = (await db.doc(`votos_asamblea/${idVoto(ASAMBLEA, 'm1', 'Torre A · 402')}`).get()).data()
    assert.equal(voto.opcion, 'si')
    assert.equal(voto.origen, 'remoto')
    assert.equal(voto.unidad_etiqueta, 'Torre A · 402')
    assert.ok(!JSON.stringify(voto).includes(COD))
    const otra = await manejar(peticion({ ...base, opcion: 'no' }))
    assert.equal(otra.codigo, 409, 'no se cambia ni se duplica')
    assert.equal((await db.collection('votos_asamblea').get()).size, 1)
  })

  it('respeta un voto ya anotado en la sala para esa unidad', async () => {
    await db.doc(`votos_asamblea/${idVoto(ASAMBLEA, 'm1', 'Torre A · 402')}`).set({ condominio_id: 'alerces', asamblea_id: ASAMBLEA, materia_id: 'm1', unidad_etiqueta: 'Torre A · 402', opcion: 'no', origen: 'presencial' })
    const r = await montar()(peticion({ accion: 'votar', condominio: 'alerces', codigo: COD, asamblea: ASAMBLEA, materia: 'm1', opcion: 'si' }))
    assert.equal(r.codigo, 409)
  })

  it('solo con la materia abierta, la asamblea en curso y la votación a distancia activa', async () => {
    const manejar = montar()
    const base = { accion: 'votar', condominio: 'alerces', codigo: COD, asamblea: ASAMBLEA, opcion: 'si' }
    assert.equal((await manejar(peticion({ ...base, materia: 'm2' }))).codigo, 409, 'materia cerrada')
    assert.equal((await manejar(peticion({ ...base, materia: 'm9' }))).codigo, 404)
    assert.equal((await manejar(peticion({ ...base, materia: 'm1', opcion: 'tal vez' }))).codigo, 400)
    await db.doc(`asambleas/${ASAMBLEA}`).update({ votacion_remota: false })
    assert.equal((await manejar(peticion({ ...base, materia: 'm1' }))).codigo, 409)
    await db.doc(`asambleas/${ASAMBLEA}`).update({ votacion_remota: true, estado: 'Citada' })
    assert.equal((await manejar(peticion({ ...base, materia: 'm1' }))).codigo, 409)
    await db.doc(`asambleas/${ASAMBLEA}`).update({ estado: 'Cerrada' })
    assert.equal((await manejar(peticion({ ...base, materia: 'm1' }))).codigo, 409)
    assert.equal((await db.collection('votos_asamblea').get()).size, 0)
  })

  it('una unidad de otro edificio no ve ni vota la asamblea', async () => {
    const r = await montar()(peticion({ accion: 'votar', condominio: 'otro', codigo: AJENO, asamblea: ASAMBLEA, materia: 'm1', opcion: 'si' }))
    assert.equal(r.codigo, 404)
    const r2 = await montar()(peticion({ accion: 'votar', condominio: 'alerces', codigo: AJENO, asamblea: ASAMBLEA, materia: 'm1', opcion: 'si' }))
    assert.equal(r2.codigo, 404)
  })
})

describe('mis asambleas', () => {
  it('lista las citadas, en curso y cerradas recientes con el voto propio y sin datos internos', async () => {
    await db.doc('asambleas/citadaXyz7890').set(asamblea({ estado: 'Citada', fecha: '2027-01-15', materias: [{ id: 'm1', texto: 'Presupuesto', regla: 'mayoria_asistentes' }] }))
    await db.doc('asambleas/viejaXyz78901').set(asamblea({ estado: 'Cerrada', fecha: '2026-01-10' }))
    await db.doc('asambleas/cerradaXyz789').set(asamblea({ estado: 'Cerrada', fecha: '2026-12-01', resultados: [{ materia_id: 'm1', aprobada: true, pct_si: 80 }] }))
    await db.doc('asambleas/anuladaXyz789').set(asamblea({ estado: 'Anulada' }))
    await db.doc('asambleas/ajenaXyz78901').set(asamblea({ condominio_id: 'otro' }))
    const manejar = montar()
    await manejar(peticion({ accion: 'votar', condominio: 'alerces', codigo: COD, asamblea: ASAMBLEA, materia: 'm1', opcion: 'abstencion' }))
    const r = await manejar(peticion({ accion: 'mis_asambleas', condominio: 'alerces', codigo: COD }))
    assert.equal(r.codigo, 200)
    assert.deepEqual(r.cuerpo.asambleas.map((a) => a.id), ['citadaXyz7890', ASAMBLEA, 'cerradaXyz789'])
    const enCurso = r.cuerpo.asambleas[1]
    assert.equal(enCurso.materias[0].mi_voto, 'abstencion')
    assert.equal(enCurso.materias[0].abierta, true)
    assert.equal(enCurso.materias[1].abierta, false)
    assert.equal(enCurso.asistentes, undefined)
    assert.equal(enCurso.creada_por, undefined)
    assert.deepEqual(r.cuerpo.asambleas[2].materias[0].resultado, { aprobada: true, pct_si: 80 })
    // El vecino no ve el voto de otra unidad.
    const delVecino = await manejar(peticion({ accion: 'mis_asambleas', condominio: 'alerces', codigo: VECINO }))
    assert.equal(delVecino.cuerpo.asambleas[1].materias[0].mi_voto, null)
  })

  it('con un código que no es del edificio responde 404', async () => {
    const r = await montar()(peticion({ accion: 'mis_asambleas', condominio: 'alerces', codigo: AJENO }))
    assert.equal(r.codigo, 404)
  })
})
