// Visitas autorizadas por el residente (web y WhatsApp) para que conserjería las deje pasar.
const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { crearComunidad, normalizarPatente, RE_PATENTE } = require('../src/comunidad')
const { crearWebhook } = require('../src/webhook')
const { crearConserje } = require('../src/conserje')
const { crearAcciones } = require('../src/acciones')
const { crearReservas, huellaUnidad } = require('../src/reservas')
const { iniciarDb, limpiar, waFalso, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('comunidad')
const COD = 'K7M2XQ9P4R3T'
const AJENO = 'H4N8WZ3C6D2F'
const SECRETO = 'secreto-de-meta'
const VECINO = '56911112222'
const config = { urlBase: 'https://edificia.web.app', verifyToken: 'v', appSecret: SECRETO }
let ahoraMs

const peticion = (body) => ({ method: 'POST', body, query: {}, ip: '9.9.9.9', get: (h) => ({ origin: 'https://edificia.web.app' })[h.toLowerCase()] })

beforeEach(async () => {
  await limpiar(projectId)
  ahoraMs = Date.parse('2026-12-27T15:00:00Z') // 12:00 en Santiago
  await db.doc(`cuentas_unidad/${COD}`).set({ condominio_id: 'alerces', torre: 'Torre A', unidad: '402', etiqueta: 'Torre A · 402', activa: true, contacto_whatsapp: '+56911112222' })
  await db.doc(`cuentas_unidad/${AJENO}`).set({ condominio_id: 'otro', torre: 'T', unidad: '1', etiqueta: 'T · 1', activa: true })
})

const montar = () => crearComunidad({ db, permitidos: ['https://edificia.web.app'], registro: silencio, ahora: () => ahoraMs })

describe('patentes', () => {
  it('normaliza y reconoce los formatos chilenos', () => {
    assert.equal(normalizarPatente(' bc-df·12 '), 'BCDF12')
    for (const p of ['BCDF12', 'AB1234', 'ABC12', 'AB123']) assert.match(p, RE_PATENTE)
    for (const p of ['B1', 'ABCDEFG', '1234AB', 'ABCD1']) assert.doesNotMatch(p, RE_PATENTE)
  })
})

describe('visitas por la web', () => {
  it('autoriza una visita con la huella del código, nunca el código', async () => {
    const manejar = montar()
    const r = await manejar(peticion({ accion: 'autorizar_visita', condominio: 'alerces', codigo: COD, nombre: '  María   Pérez ', fecha: '2026-12-28', patente: 'bc-df 12', nota: 'Trae torta', origen: 'whatsapp' }))
    assert.equal(r.codigo, 201)
    assert.deepEqual({ ...r.cuerpo.visita, id: undefined }, { id: undefined, nombre: 'María Pérez', fecha: '2026-12-28', patente: 'BCDF12', nota: 'Trae torta', estado: 'Autorizada' })
    const doc = (await db.collection('visitas').get()).docs[0].data()
    assert.equal(doc.unidad_etiqueta, 'Torre A · 402')
    assert.equal(doc.unidad_huella, huellaUnidad(COD))
    assert.equal(doc.origen, 'residente', 'el navegador no elige el origen')
    assert.ok(!JSON.stringify(doc).includes(COD))
  })

  it('rechaza código ajeno, fecha fuera de rango, sin nombre o patente rara', async () => {
    const manejar = montar()
    const base = { accion: 'autorizar_visita', condominio: 'alerces', codigo: COD, nombre: 'Ana', fecha: '2026-12-28' }
    assert.equal((await manejar(peticion({ ...base, codigo: AJENO }))).codigo, 404)
    assert.equal((await manejar(peticion({ ...base, fecha: '2026-12-26' }))).codigo, 400, 'ayer no')
    assert.equal((await manejar(peticion({ ...base, fecha: '2027-03-01' }))).codigo, 400, 'más de 30 días no')
    assert.equal((await manejar(peticion({ ...base, fecha: '2026-02-30' }))).codigo, 400)
    assert.equal((await manejar(peticion({ ...base, nombre: ' ' }))).codigo, 400)
    assert.equal((await manejar(peticion({ ...base, patente: 'XX' }))).codigo, 400)
    assert.equal((await manejar(peticion({ ...base, accion: 'toString' }))).codigo, 400)
    assert.equal((await db.collection('visitas').get()).size, 0)
  })

  it('lista las de la unidad y anula solo las propias y pendientes', async () => {
    const manejar = montar()
    const a = await manejar(peticion({ accion: 'autorizar_visita', condominio: 'alerces', codigo: COD, nombre: 'Ana', fecha: '2026-12-27' }))
    await db.collection('visitas').add({ condominio_id: 'alerces', fecha: '2026-12-27', nombre: 'Otro', unidad_huella: 'x', estado: 'Autorizada' })
    const mias = await manejar(peticion({ accion: 'mis_visitas', condominio: 'alerces', codigo: COD }))
    assert.deepEqual(mias.cuerpo.visitas.map((v) => v.nombre), ['Ana'])
    const id = a.cuerpo.visita.id
    const ajena = (await db.collection('visitas').where('nombre', '==', 'Otro').get()).docs[0].id
    assert.equal((await manejar(peticion({ accion: 'cancelar_visita', condominio: 'alerces', codigo: COD, visita: ajena }))).codigo, 404)
    assert.equal((await manejar(peticion({ accion: 'cancelar_visita', condominio: 'alerces', codigo: COD, visita: id }))).codigo, 200)
    assert.equal((await db.doc(`visitas/${id}`).get()).data().estado, 'Cancelada')
    assert.equal((await manejar(peticion({ accion: 'cancelar_visita', condominio: 'alerces', codigo: COD, visita: id }))).codigo, 409)
  })

  it('una visita que ya ingresó no se anula', async () => {
    const manejar = montar()
    const a = await manejar(peticion({ accion: 'autorizar_visita', condominio: 'alerces', codigo: COD, nombre: 'Ana', fecha: '2026-12-27' }))
    await db.doc(`visitas/${a.cuerpo.visita.id}`).update({ estado: 'Ingresó' })
    const r = await manejar(peticion({ accion: 'cancelar_visita', condominio: 'alerces', codigo: COD, visita: a.cuerpo.visita.id }))
    assert.equal(r.codigo, 409)
    assert.match(r.cuerpo.error, /ingresó/)
  })
})

describe('visitas por WhatsApp', () => {
  let contador = 0
  function montarWebhook(guion) {
    const wa = waFalso()
    const reservas = crearReservas({ db, permitidos: [], registro: silencio, ahora: () => ahoraMs })
    const comunidad = montar()
    const acciones = crearAcciones({ db, config, reservas, comunidad, registro: silencio, ahora: () => ahoraMs })
    const conserje = crearConserje({ db, config, http: async () => ({ ok: false }), ahora: () => ahoraMs, registro: silencio })
    const ia = { maxTurnos: 6, responderConversacion: guion }
    return { wa, w: crearWebhook({ db, wa, ia, config, conserje, acciones, reservas, comunidad, registro: silencio, ahora: () => ahoraMs }) }
  }
  async function llega(w, mensaje) {
    const body = { entry: [{ changes: [{ value: { messages: [{ id: `wamid.c${++contador}`, ...mensaje }] } }] }] }
    const crudo = Buffer.from(JSON.stringify(body))
    const headers = { 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', SECRETO).update(crudo).digest('hex')}` }
    return w.manejar({ method: 'POST', body, rawBody: crudo, query: {}, headers, get: (h) => headers[h.toLowerCase()] })
  }
  const usar = (hs, nombre, entrada) => hs.find((h) => h.definicion.name === nombre).ejecutar(entrada)

  it('la IA prepara la visita y queda autorizada solo cuando el vecino confirma', async () => {
    const { w, wa } = montarWebhook(async ({ herramientas }) => {
      await usar(herramientas, 'preparar_visita', { nombre: 'Juan Soto', fecha: '2026-12-28', patente: 'AB 1234', unidad: '' })
      return 'Confirma 👇'
    })
    await llega(w, { from: VECINO, type: 'text', text: { body: 'mañana viene Juan Soto en auto AB1234' } })
    assert.equal((await db.collection('visitas').get()).size, 0)
    assert.match(wa.botones.at(-1).texto, /Juan Soto · 28-12-2026/)
    assert.match(wa.botones.at(-1).texto, /Patente: AB1234/)
    await llega(w, { from: VECINO, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: wa.botones.at(-1).botones[0].id, title: 'Confirmar' } } })
    const v = (await db.collection('visitas').get()).docs.map((d) => d.data())
    assert.equal(v.length, 1)
    assert.equal(v[0].origen, 'whatsapp')
    assert.equal(v[0].patente, 'AB1234')
    assert.match(wa.textos.at(-1).texto, /conserjería ya ve a Juan Soto/)
  })

  it('una patente inválida no se propone', async () => {
    let salida
    const { w, wa } = montarWebhook(async ({ herramientas }) => {
      salida = await usar(herramientas, 'preparar_visita', { nombre: 'Juan', fecha: '2026-12-28', patente: 'ZZ', unidad: '' })
      return 'No pude'
    })
    await llega(w, { from: VECINO, type: 'text', text: { body: 'viene juan' } })
    assert.match(salida, /patente/)
    assert.equal(wa.botones.length, 0)
  })
})
