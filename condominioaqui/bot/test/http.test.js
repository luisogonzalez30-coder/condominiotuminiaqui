const { describe, it, before, after } = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const crypto = require('crypto')
const { aPeticion, responder, json } = require('../src/http')
const { firmaValida } = require('../src/webhook')
const { leerConfig, faltantes, REQUERIDAS } = require('../src/config')
const { cargarCredencial } = require('../src/firebase')

let servidor
let url
let ultima

before(async () => {
  servidor = http.createServer(async (req, res) => {
    ultima = await aPeticion(req)
    responder(res, req.headers['x-quiero'] === 'texto' ? json(200, 'hola') : json(201, { ok: true, eco: ultima.body ?? null }, { 'X-Extra': '1' }))
  })
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${servidor.address().port}`
})
after(() => servidor.close())

describe('http: la petición de Vercel → petición plana', () => {
  it('conserva los bytes EXACTOS del cuerpo, que es lo que firma Meta', async () => {
    // Espacios raros, tildes y orden de claves: re-serializar el JSON cambiaría estos bytes.
    const cuerpo = '{"b": 1,  "a":"ñandú ✓",\n"c":[1, 2]}'
    const firma = `sha256=${crypto.createHmac('sha256', 'secreto').update(Buffer.from(cuerpo)).digest('hex')}`
    await fetch(`${url}/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': firma }, body: cuerpo })
    assert.equal(ultima.rawBody.toString('utf8'), cuerpo)
    assert.deepEqual(ultima.body, { b: 1, a: 'ñandú ✓', c: [1, 2] })
    assert.equal(firmaValida(ultima.rawBody, ultima.get('X-Hub-Signature-256'), 'secreto'), true)
    assert.equal(firmaValida(Buffer.from(JSON.stringify(ultima.body)), ultima.get('x-hub-signature-256'), 'secreto'), false, 'el cuerpo re-serializado NO calza: por eso se usa el crudo')
  })

  it('arma método, ruta, query y cabeceras en minúscula', async () => {
    await fetch(`${url}/ia/estado?x=1&ruta=estado`, { headers: { Origin: 'https://a.cl', 'X-Forwarded-For': '203.0.113.9, 10.0.0.1' } })
    assert.equal(ultima.method, 'GET')
    assert.equal(ultima.path, '/ia/estado')
    assert.deepEqual(ultima.query, { x: '1', ruta: 'estado' })
    assert.equal(ultima.get('ORIGIN'), 'https://a.cl')
    assert.equal(ultima.ip, '203.0.113.9', 'la IP del cliente es la primera de x-forwarded-for')
    assert.equal(ultima.rawBody.length, 0)
  })

  it('un JSON ilegible no tira la petición: body queda sin definir', async () => {
    await fetch(`${url}/x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{roto' })
    assert.equal(ultima.body, undefined)
    assert.equal(ultima.rawBody.toString(), '{roto')
  })

  it('responder: objeto → JSON con su content-type y cabeceras extra; texto → texto plano', async () => {
    const a = await fetch(`${url}/x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"n":5}' })
    assert.equal(a.status, 201)
    assert.match(a.headers.get('content-type'), /application\/json/)
    assert.equal(a.headers.get('x-extra'), '1')
    assert.deepEqual(await a.json(), { ok: true, eco: { n: 5 } })
    const b = await fetch(`${url}/x`, { headers: { 'X-Quiero': 'texto' } })
    assert.equal(await b.text(), 'hola')
    assert.match(b.headers.get('content-type'), /text\/plain/)
  })
})

describe('config', () => {
  it('valores por defecto seguros: tope de IA en 10 (no sin tope), IA apagada sin clave', () => {
    const c = leerConfig({})
    assert.equal(c.iaTopeUsd, 10)
    assert.equal(c.anthropicKey, 'apagada')
    assert.equal(c.urlBase, 'https://condominioaqui-7be45.web.app')
    assert.equal(c.topeHorasAvisoCreacion, 24)
    assert.equal(c.apiVersion, 'v23.0')
    assert.equal(c.idioma, 'es_CL')
  })

  it('IA_TOPE_USD_MES: "0" sin tope; decimales; basura vuelve al valor seguro', () => {
    assert.equal(leerConfig({ IA_TOPE_USD_MES: '0' }).iaTopeUsd, 0)
    assert.equal(leerConfig({ IA_TOPE_USD_MES: '7.5' }).iaTopeUsd, 7.5)
    assert.equal(leerConfig({ IA_TOPE_USD_MES: 'mucho' }).iaTopeUsd, 10)
    assert.equal(leerConfig({ IA_TOPE_USD_MES: '-3' }).iaTopeUsd, 0)
  })

  it('faltantes nombra las variables que faltan, vacías o con solo espacios, y nunca muestra valores', () => {
    const env = { WHATSAPP_TOKEN: 'valor-secreto', WHATSAPP_PHONE_NUMBER_ID: '   ' }
    const f = faltantes([...REQUERIDAS.base, ...REQUERIDAS.envio], env)
    assert.deepEqual(f, ['FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI', 'WHATSAPP_PHONE_NUMBER_ID'])
    assert.ok(!JSON.stringify(f).includes('valor-secreto'))
  })

  it('la clave de servicio se acepta como JSON o en base64, y el error no revela su contenido', () => {
    const cred = { project_id: 'condominioaqui-7be45', client_email: 'x@y.iam' }
    assert.deepEqual(cargarCredencial(JSON.stringify(cred)), cred)
    assert.deepEqual(cargarCredencial(Buffer.from(JSON.stringify(cred)).toString('base64')), cred)
    assert.throws(() => cargarCredencial('esto-no-es-json-SECRETO123'), (e) => !e.message.includes('SECRETO123'))
  })
})
