import test from 'node:test'
import assert from 'node:assert/strict'
import { enviarCorreoRestablecimiento, leerClaveWeb } from '../scripts/lib/restablecimiento.mjs'

const respuesta = (ok, cuerpo, status = ok ? 200 : 400) => ({ ok, status, json: async () => cuerpo })

test('leerClaveWeb toma la apiKey de init.json', async () => {
  const f = async (url) => { assert.match(url, /\/__\/firebase\/init\.json$/); return respuesta(true, { apiKey: 'K123' }) }
  assert.equal(await leerClaveWeb(f), 'K123')
})

test('envía PASSWORD_RESET con el Referer del sitio y sin devolver ningún enlace', async () => {
  const llamadas = []
  const f = async (url, opciones) => {
    llamadas.push({ url, opciones })
    return llamadas.length === 1 ? respuesta(true, { apiKey: 'K123' }) : respuesta(true, { email: 'a@b.cl' })
  }
  const resultado = await enviarCorreoRestablecimiento('a@b.cl', f)
  assert.equal(resultado, undefined)
  const envio = llamadas[1]
  assert.match(envio.url, /accounts:sendOobCode\?key=K123$/)
  assert.equal(envio.opciones.headers.Referer, 'https://edificia.web.app/')
  assert.deepEqual(JSON.parse(envio.opciones.body), { requestType: 'PASSWORD_RESET', email: 'a@b.cl' })
})

test('falla con un mensaje claro si Firebase rechaza el envío', async () => {
  let n = 0
  const f = async () => (++n === 1 ? respuesta(true, { apiKey: 'K' }) : respuesta(false, { error: { message: 'EMAIL_NOT_FOUND' } }))
  await assert.rejects(() => enviarCorreoRestablecimiento('x@y.cl', f), /EMAIL_NOT_FOUND/)
})

test('falla si init.json no trae apiKey', async () => {
  await assert.rejects(() => leerClaveWeb(async () => respuesta(true, {})), /apiKey/)
})
