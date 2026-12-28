// Encomiendas: el aviso al residente (apagado hasta la plantilla de Meta) y la consulta del
// residente con el código de su unidad.
const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { crearManejadores } = require('../src/avisos')
const { crearNotificador } = require('../src/notificar')
const { crearComunidad } = require('../src/comunidad')
const { origenesPermitidos } = require('../src/rutas-ia')
const { PLANTILLAS } = require('../src/plantillas')
const { iniciarDb, limpiar, waFalso, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('encomiendas')
const AHORA = Date.parse('2026-12-27T15:00:00Z')
const TOKENS = { 'tok-admin': 'admin', 'tok-comite': 'comite', 'tok-conserje': 'conserje', 'tok-otro': 'conserjeOtro' }
const auth = { verifyIdToken: async (t) => { if (!TOKENS[t]) throw new Error('token inválido'); return { uid: TOKENS[t] } } }
const leer = {
  condominio: async (id) => (await db.collection('condominios').doc(id).get()).data(),
  unidad: async (c) => (await db.collection('cuentas_unidad').doc(c).get()).data(),
  unidadesPorEtiqueta: async (cond, et) => (await db.collection('cuentas_unidad').where('condominio_id', '==', cond).where('etiqueta', '==', et).limit(2).get()).docs.map((d) => d.data()),
}
const ID = 'AbCdEfGhIjKlMnOpQrSt'
const COD = 'K7M2XQ9P4R3T'

function montar({ encendido = true, wa = waFalso() } = {}) {
  const config = { urlBase: 'https://edificia.web.app', avisosEncomiendas: encendido }
  const avisos = crearManejadores({ db, wa, config, leer, ahora: () => AHORA, registro: silencio })
  const manejar = crearNotificador({ db, auth, avisos, permitidos: origenesPermitidos(config.urlBase), registro: silencio, ahora: () => AHORA })
  return { wa, manejar }
}
const peticion = (cuerpo, token) => {
  const headers = token ? { authorization: `Bearer ${token}` } : {}
  return { method: 'POST', path: '/api/notificar', query: {}, body: cuerpo, ip: '1.1.1.1', headers, get: (h) => headers[h.toLowerCase()] }
}

beforeEach(async () => {
  await limpiar(projectId)
  const set = (ruta, d) => db.doc(ruta).set(d)
  await set('condominios/alerces', { nombre: 'Los Alerces' })
  await set('usuarios_condominio/admin', { rol: 'ADMINISTRADOR', condominio_id: 'alerces' })
  await set('usuarios_condominio/comite', { rol: 'COMITE', condominio_id: 'alerces' })
  await set('usuarios_condominio/conserje', { rol: 'CONSERJERIA', condominio_id: 'alerces' })
  await set('usuarios_condominio/conserjeOtro', { rol: 'CONSERJERIA', condominio_id: 'otro' })
  await set(`cuentas_unidad/${COD}`, { condominio_id: 'alerces', etiqueta: 'Torre A · 402', activa: true, contacto_whatsapp: '+56911112222' })
  await set(`encomiendas/${ID}`, { condominio_id: 'alerces', unidad_etiqueta: 'Torre A · 402', descripcion: 'Caja Falabella', destinatario: '', estado: 'En conserjería', recibida_en: new Date(AHORA - 60_000), recibida_por: 'conserje' })
})

describe('aviso de encomienda', () => {
  it('conserjería avisa al teléfono de la unidad, una sola vez', async () => {
    const { wa, manejar } = montar()
    const r = await manejar(peticion({ tipo: 'encomienda_recibida', id: ID }, 'tok-conserje'))
    assert.equal(r.codigo, 200)
    assert.equal(wa.templates.length, 1)
    assert.equal(wa.templates[0].template, PLANTILLAS.encomiendaRecibida.nombre)
    assert.deepEqual(wa.templates[0].parametrosBody, ['Los Alerces', 'Torre A · 402', 'Caja Falabella'])
    await manejar(peticion({ tipo: 'encomienda_recibida', id: ID }, 'tok-conserje'))
    assert.equal(wa.templates.length, 1, 'repetir no manda otro')
  })

  it('apagado hasta que Meta apruebe la plantilla', async () => {
    const { wa, manejar } = montar({ encendido: false })
    const r = await manejar(peticion({ tipo: 'encomienda_recibida', id: ID }, 'tok-conserje'))
    assert.equal(r.cuerpo.resultado, 'apagado')
    assert.equal(wa.templates.length, 0)
  })

  it('el comité, otro edificio o sin sesión no avisan', async () => {
    const { wa, manejar } = montar()
    assert.equal((await manejar(peticion({ tipo: 'encomienda_recibida', id: ID }, 'tok-comite'))).codigo, 403)
    assert.equal((await manejar(peticion({ tipo: 'encomienda_recibida', id: ID }, 'tok-otro'))).codigo, 403)
    assert.equal((await manejar(peticion({ tipo: 'encomienda_recibida', id: ID }))).codigo, 401)
    assert.equal(wa.templates.length, 0)
  })

  it('una etiqueta que no calza con una sola unidad no se adivina', async () => {
    await db.doc('cuentas_unidad/H4N8WZ3C6D2F').set({ condominio_id: 'alerces', etiqueta: 'Torre A · 402', activa: true, contacto_whatsapp: '+56933334444' })
    const { wa, manejar } = montar()
    const r = await manejar(peticion({ tipo: 'encomienda_recibida', id: ID }, 'tok-admin'))
    assert.equal(r.cuerpo.resultado, 'omitido')
    assert.equal(wa.templates.length, 0)
  })

  it('una encomienda ya retirada no se avisa', async () => {
    await db.doc(`encomiendas/${ID}`).update({ estado: 'Retirada' })
    const { manejar } = montar()
    assert.equal((await manejar(peticion({ tipo: 'encomienda_recibida', id: ID }, 'tok-conserje'))).codigo, 409)
  })
})

describe('el residente consulta sus encomiendas', () => {
  const comunidad = () => crearComunidad({ db, permitidos: [], registro: silencio, ahora: () => AHORA })
  it('ve solo las de su unidad que siguen en conserjería, sin quién las recibió', async () => {
    await db.collection('encomiendas').add({ condominio_id: 'alerces', unidad_etiqueta: 'Torre A · 402', descripcion: 'Sobre', estado: 'Retirada' })
    await db.collection('encomiendas').add({ condominio_id: 'alerces', unidad_etiqueta: 'Torre B · 101', descripcion: 'Otra', estado: 'En conserjería' })
    const [codigo, r] = await comunidad().acciones.mis_encomiendas({ condominio: 'alerces', codigo: COD })
    assert.equal(codigo, 200)
    assert.deepEqual(r.encomiendas.map((e) => e.descripcion), ['Caja Falabella'])
    assert.equal(r.encomiendas[0].recibida_por, undefined)
  })

  it('un código ajeno no ve nada', async () => {
    const [codigo] = await comunidad().acciones.mis_encomiendas({ condominio: 'otro', codigo: COD })
    assert.equal(codigo, 404)
  })
})
