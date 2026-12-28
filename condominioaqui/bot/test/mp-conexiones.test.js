const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { crearConexiones } = require('../src/mp-conexiones')
const { iniciarDb, limpiar, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('mpconexiones')
const DIA = 86_400_000
let reloj = Date.parse('2026-12-26T15:00:00Z')
const config = { mpClientId: '111', mpClientSecret: 'secreto-app', mpTokenKey: crypto.randomBytes(32).toString('base64'), mpApiBase: 'https://mp.falso' }

// /oauth/token falso: devuelve tokens numerados y anota cada pedido.
function mpFalso() {
  const pedidos = []
  let n = 0
  const f = { pedidos, modo: 'ok' }
  f.http = async (url, init) => {
    const cuerpo = JSON.parse(init.body)
    pedidos.push({ url, cuerpo })
    if (f.modo === '400') return { ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) }
    if (f.modo === '503') return { ok: false, status: 503, json: async () => ({}) }
    if (f.modo === 'red') throw new Error('sin red')
    n += 1
    return { ok: true, status: 200, json: async () => ({ access_token: `APP_USR-acceso-${n}`, refresh_token: `TG-refresco-${n}`, expires_in: 15_552_000, user_id: 9001, public_key: 'APP_USR-pk', live_mode: true }) }
  }
  return f
}
const montar = (mp = mpFalso()) => ({ mp, c: crearConexiones({ db, config, http: mp.http, ahora: () => reloj, registro: silencio }) })
const tokens = (extra = {}) => ({ access_token: 'APP_USR-acceso-0', refresh_token: 'TG-refresco-0', expires_in: 15_552_000, user_id: 9001, live_mode: true, ...extra })

beforeEach(async () => { await limpiar(projectId); reloj = Date.parse('2026-12-26T15:00:00Z') })

describe('mp-conexiones: almacenamiento', () => {
  it('guarda los tokens cifrados: en Firestore no queda ninguno en claro', async () => {
    const { c } = montar()
    await c.guardar('alerces', tokens(), 'uid-admin')
    const crudo = JSON.stringify((await db.doc('mp_conexiones/alerces').get()).data())
    assert.ok(!crudo.includes('APP_USR-acceso-0'))
    assert.ok(!crudo.includes('TG-refresco-0'))
    assert.deepEqual(await c.tokenDe('alerces'), { accessToken: 'APP_USR-acceso-0', userId: '9001' })
  })

  it('el estado público no trae ningún token ni el id completo de la cuenta', async () => {
    const { c } = montar()
    assert.deepEqual(await c.estado('alerces'), { conectado: false, estado: 'sin_conexion' })
    await c.guardar('alerces', tokens(), 'uid-admin')
    const e = await c.estado('alerces')
    assert.equal(e.conectado, true)
    assert.equal(e.cuenta, '…9001')
    assert.ok(!JSON.stringify(e).includes('APP_USR'))
  })

  it('un texto cifrado copiado al documento de otro edificio no sirve', async () => {
    const { c } = montar()
    await c.guardar('alerces', tokens(), 'uid-admin')
    const doc = (await db.doc('mp_conexiones/alerces').get()).data()
    await db.doc('mp_conexiones/otro').set(doc)
    await assert.rejects(() => c.tokenDe('otro'))
  })

  it('rechaza una respuesta sin tokens y un id de edificio raro', async () => {
    const { c } = montar()
    await assert.rejects(() => c.guardar('alerces', { access_token: 'x' }, 'u'), /tokens/)
    await assert.rejects(() => c.estado('../otro'), /Edificio inválido/)
  })

  it('desconectar borra la conexión', async () => {
    const { c } = montar()
    await c.guardar('alerces', tokens(), 'u')
    await c.desconectar('alerces')
    assert.equal(await c.tokenDe('alerces'), null)
  })
})

describe('mp-conexiones: renovación antes de los 180 días', () => {
  it('con token fresco no renueva', async () => {
    const { mp, c } = montar()
    await c.guardar('alerces', tokens(), 'u')
    reloj += 100 * DIA
    assert.equal((await c.tokenDe('alerces')).accessToken, 'APP_USR-acceso-0')
    assert.equal(mp.pedidos.length, 0)
  })

  it('al quedarle menos de 30 días renueva al usarlo y guarda el refresh_token nuevo', async () => {
    const { mp, c } = montar()
    await c.guardar('alerces', tokens(), 'u')
    reloj += 155 * DIA // quedan 25 días de 180
    assert.equal((await c.tokenDe('alerces')).accessToken, 'APP_USR-acceso-1')
    assert.deepEqual(mp.pedidos[0].cuerpo, { client_id: '111', client_secret: 'secreto-app', grant_type: 'refresh_token', refresh_token: 'TG-refresco-0' })
    // La siguiente renovación usa el refresh_token NUEVO, no el viejo.
    reloj += 155 * DIA
    await c.tokenDe('alerces')
    assert.equal(mp.pedidos[1].cuerpo.refresh_token, 'TG-refresco-1')
    assert.equal(mp.pedidos[0].url, 'https://mp.falso/oauth/token')
  })

  it('dos renovaciones a la vez gastan UN solo refresh_token', async () => {
    const { mp, c } = montar()
    await c.guardar('alerces', tokens(), 'u')
    reloj += 155 * DIA
    const [a, b] = await Promise.all([c.renovar('alerces'), c.renovar('alerces')])
    assert.equal([a, b].filter((r) => r === 'renovado').length, 1)
    assert.ok([a, b].some((r) => r === 'en_curso' || r === 'vigente'))
    assert.equal(mp.pedidos.length, 1)
  })

  it('si Mercado Pago rechaza el refresh_token (400) la conexión queda revocada y no cobra', async () => {
    const { mp, c } = montar()
    await c.guardar('alerces', tokens(), 'u')
    reloj += 155 * DIA
    mp.modo = '400'
    assert.equal(await c.tokenDe('alerces'), null)
    assert.equal((await c.estado('alerces')).estado, 'revocada')
    mp.modo = 'ok'
    assert.equal(await c.renovar('alerces'), 'revocada', 'una revocada no se reintenta: hay que reconectar')
    assert.equal(mp.pedidos.length, 1)
  })

  it('si Mercado Pago está caído, el token viejo sigue sirviendo mientras no venza y el arriendo se libera', async () => {
    const { mp, c } = montar()
    await c.guardar('alerces', tokens(), 'u')
    reloj += 155 * DIA
    mp.modo = '503'
    assert.equal((await c.tokenDe('alerces')).accessToken, 'APP_USR-acceso-0')
    mp.modo = 'red'
    assert.equal(await c.renovar('alerces'), 'error')
    mp.modo = 'ok'
    assert.equal(await c.renovar('alerces'), 'renovado', 'el arriendo no quedó tomado')
    reloj += 181 * DIA
    mp.modo = '503'
    assert.equal(await c.tokenDe('alerces'), null, 'vencido y sin poder renovar: no se usa')
  })

  it('el barrido renueva solo lo que vence pronto', async () => {
    const { mp, c } = montar()
    await c.guardar('pronto', tokens(), 'u')
    reloj += 100 * DIA
    await c.guardar('fresco', tokens(), 'u') // conectado hoy, vence en 180 días
    reloj += 55 * DIA // 'pronto' tiene 25 días; 'fresco' tiene 125
    const r = await c.renovarProximas()
    assert.deepEqual(r, { revisadas: 1, renovado: 1, revocada: 0, error: 0, otras: 0 })
    assert.equal(mp.pedidos.length, 1)
    assert.equal((await db.doc('mp_conexiones/pronto').get()).data().estado, 'activa')
  })
})
