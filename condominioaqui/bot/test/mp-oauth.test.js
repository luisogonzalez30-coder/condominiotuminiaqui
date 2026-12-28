const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { crearMpOauth, desafioPkce } = require('../src/mp-oauth')
const { crearConexiones } = require('../src/mp-conexiones')
const { iniciarDb, limpiar, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('mpoauth')
let reloj = Date.parse('2026-12-26T15:00:00Z')
const config = { mpClientId: '111', mpClientSecret: 'secreto-app', mpTokenKey: crypto.randomBytes(32).toString('base64'), mpApiBase: 'https://mp.falso', urlBot: 'https://bot.example', urlBase: 'https://edificia.web.app' }
const permitidos = ['https://edificia.web.app']
const TOKENS = { 'tok-admin': 'u-admin', 'tok-comite': 'u-comite', 'tok-ajeno': 'u-ajeno' }
const auth = { verifyIdToken: async (t) => { if (!TOKENS[t]) throw new Error('inválido'); return { uid: TOKENS[t] } } }

const mp = { pedidos: [], falla: false }
mp.http = async (url, init) => {
  mp.pedidos.push({ url, cuerpo: JSON.parse(init.body) })
  if (mp.falla) return { ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) }
  return { ok: true, status: 200, json: async () => ({ access_token: 'APP_USR-a', refresh_token: 'TG-r', expires_in: 15_552_000, user_id: 9001, live_mode: true }) }
}
const conexiones = crearConexiones({ db, config, http: mp.http, ahora: () => reloj, registro: silencio })
const manejar = crearMpOauth({ db, auth, config, conexiones, permitidos, ahora: () => reloj, registro: silencio })

const post = (cuerpo, token = 'tok-admin') => manejar({ method: 'POST', body: cuerpo, query: {}, ip: '1.1.1.1', get: (h) => ({ origin: 'https://edificia.web.app', authorization: token ? `Bearer ${token}` : undefined })[h.toLowerCase()] })
const volver = (query) => manejar({ method: 'GET', query, ip: '2.2.2.2', get: () => undefined })

async function iniciar() {
  const r = await post({ accion: 'iniciar', condominio_id: 'alerces' })
  assert.equal(r.codigo, 200)
  return { url: new URL(r.cuerpo.url), r }
}

beforeEach(async () => {
  await limpiar(projectId)
  mp.pedidos.length = 0
  mp.falla = false
  reloj = Date.parse('2026-12-26T15:00:00Z')
  await db.doc('condominios/alerces').set({ nombre: 'Los Alerces' })
  await db.doc('usuarios_condominio/u-admin').set({ rol: 'ADMINISTRADOR', condominio_id: 'alerces' })
  await db.doc('usuarios_condominio/u-comite').set({ rol: 'COMITE', condominio_id: 'alerces' })
  await db.doc('usuarios_condominio/u-ajeno').set({ rol: 'ADMINISTRADOR', condominio_id: 'otro-edificio' })
})

describe('mp-oauth: iniciar', () => {
  it('arma la URL de autorización con state de un solo uso, redirect_uri exacta y PKCE S256', async () => {
    const { url } = await iniciar()
    assert.equal(url.origin + url.pathname, 'https://auth.mercadopago.com/authorization')
    assert.equal(url.searchParams.get('client_id'), '111')
    assert.equal(url.searchParams.get('response_type'), 'code')
    assert.equal(url.searchParams.get('redirect_uri'), 'https://bot.example/api/mp-oauth')
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    const estado = url.searchParams.get('state')
    assert.match(estado, /^[A-Za-z0-9_-]{43}$/)
    const doc = (await db.doc(`mp_oauth_estados/${crypto.createHash('sha256').update(estado).digest('hex')}`).get()).data()
    assert.equal(doc.condominio_id, 'alerces')
    assert.equal(doc.uid, 'u-admin')
    assert.equal(desafioPkce(doc.code_verifier), url.searchParams.get('code_challenge'))
    assert.ok(!url.toString().includes(doc.code_verifier), 'el verificador no sale del servidor')
  })

  it('solo un administrador de ESE edificio, con sesión, puede iniciar', async () => {
    assert.equal((await post({ accion: 'iniciar', condominio_id: 'alerces' }, null)).codigo, 401)
    assert.equal((await post({ accion: 'iniciar', condominio_id: 'alerces' }, 'malo')).codigo, 401)
    assert.equal((await post({ accion: 'iniciar', condominio_id: 'alerces' }, 'tok-comite')).codigo, 403)
    assert.equal((await post({ accion: 'iniciar', condominio_id: 'alerces' }, 'tok-ajeno')).codigo, 403)
    assert.equal((await post({ accion: 'iniciar', condominio_id: 'Mal Id' })).codigo, 400)
    assert.equal((await post({ accion: 'otra', condominio_id: 'alerces' })).codigo, 400)
  })
})

describe('mp-oauth: retorno de Mercado Pago', () => {
  it('canjea el código, guarda la conexión cifrada y activa el pago en línea', async () => {
    const { url } = await iniciar()
    const r = await volver({ code: 'TG-codigo', state: url.searchParams.get('state') })
    assert.equal(r.codigo, 302)
    assert.equal(r.cabeceras.Location, 'https://edificia.web.app/panel/gastos-comunes?mp=conectado')
    assert.equal(mp.pedidos[0].cuerpo.grant_type, 'authorization_code')
    assert.equal(mp.pedidos[0].cuerpo.code, 'TG-codigo')
    assert.equal(mp.pedidos[0].cuerpo.redirect_uri, 'https://bot.example/api/mp-oauth')
    assert.equal(mp.pedidos[0].cuerpo.code_verifier.length, 64)
    assert.equal((await db.doc('condominios/alerces').get()).data().pagos_en_linea, true)
    assert.equal((await conexiones.tokenDe('alerces')).accessToken, 'APP_USR-a')
    assert.equal((await db.doc('mp_conexiones/alerces').get()).data().conectado_por, 'u-admin')
  })

  it('el state sirve una sola vez, vence a los 10 minutos y uno inventado no vale', async () => {
    const { url } = await iniciar()
    const state = url.searchParams.get('state')
    await volver({ code: 'c', state })
    mp.pedidos.length = 0
    assert.match((await volver({ code: 'c', state })).cabeceras.Location, /mp=error/)
    assert.match((await volver({ code: 'c', state: 'a'.repeat(43) })).cabeceras.Location, /mp=error/)
    assert.match((await volver({ code: 'c', state: 'corto' })).cabeceras.Location, /mp=error/)
    const otra = (await iniciar()).url.searchParams.get('state')
    reloj += 11 * 60_000
    assert.match((await volver({ code: 'c', state: otra })).cabeceras.Location, /mp=error/)
    assert.equal(mp.pedidos.length, 0, 'ni gasta el código de Mercado Pago')
  })

  it('si el administrador cancela, vuelve con ?mp=cancelado y no conecta nada', async () => {
    const { url } = await iniciar()
    const r = await volver({ error: 'access_denied', state: url.searchParams.get('state') })
    assert.match(r.cabeceras.Location, /mp=cancelado/)
    assert.equal((await db.doc('condominios/alerces').get()).data().pagos_en_linea, undefined)
  })

  it('si Mercado Pago rechaza el código o el administrador perdió el rol, no conecta', async () => {
    let { url } = await iniciar()
    mp.falla = true
    assert.match((await volver({ code: 'c', state: url.searchParams.get('state') })).cabeceras.Location, /mp=error/)
    mp.falla = false
    url = (await iniciar()).url
    await db.doc('usuarios_condominio/u-admin').update({ rol: 'COMITE' })
    assert.match((await volver({ code: 'c', state: url.searchParams.get('state') })).cabeceras.Location, /mp=error/)
    assert.equal((await conexiones.estado('alerces')).conectado, false)
  })
})

describe('mp-oauth: estado y desconexión', () => {
  it('informa el estado sin secretos y desconecta apagando el pago en línea', async () => {
    const { url } = await iniciar()
    await volver({ code: 'c', state: url.searchParams.get('state') })
    const e = await post({ accion: 'estado', condominio_id: 'alerces' })
    assert.equal(e.cuerpo.conectado, true)
    assert.ok(!JSON.stringify(e.cuerpo).includes('APP_USR'))
    assert.equal((await post({ accion: 'estado', condominio_id: 'alerces' }, 'tok-ajeno')).codigo, 403)
    const d = await post({ accion: 'desconectar', condominio_id: 'alerces' })
    assert.equal(d.cuerpo.conectado, false)
    assert.equal((await db.doc('condominios/alerces').get()).data().pagos_en_linea, false)
    assert.equal(await conexiones.tokenDe('alerces'), null)
  })
})
