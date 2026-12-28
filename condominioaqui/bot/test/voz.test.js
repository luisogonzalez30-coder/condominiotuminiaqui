const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { crearTranscriptor, ErrorVoz, extensionDe } = require('../src/voz')
const { crearWebhook } = require('../src/webhook')
const R = require('../src/respuestas')
const { iniciarDb, limpiar, waFalso, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('voz')

const configVoz = (extra = {}) => ({
  token: 'tok-wa', apiBase: 'https://graph.facebook.com', apiVersion: 'v23.0',
  notasDeVoz: true, transcripcionApiKey: 'clave-stt', transcripcionUrl: 'https://stt.ejemplo/v1/audio/transcriptions',
  transcripcionModelo: 'whisper-large-v3-turbo', vozMaxBytes: 5 * 1024 * 1024, ...extra,
})

// fetch falso: Meta entrega la URL del audio, la URL entrega bytes, el proveedor entrega texto.
function fetchFalso({ texto = 'hola, ¿cuánto debo del gasto común?', tamano = 1200, statusStt = 200 } = {}) {
  const pedidos = []
  const impl = async (url, opciones = {}) => {
    pedidos.push({ url, opciones })
    if (url === 'https://graph.facebook.com/v23.0/media-123') {
      return { ok: true, status: 200, json: async () => ({ url: 'https://lookaside.fbsbx.com/audio/1', mime_type: 'audio/ogg; codecs=opus', file_size: tamano }) }
    }
    if (url === 'https://lookaside.fbsbx.com/audio/1') {
      return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(tamano).buffer }
    }
    if (url === 'https://stt.ejemplo/v1/audio/transcriptions') {
      return { ok: statusStt === 200, status: statusStt, json: async () => (statusStt === 200 ? { text: ` ${texto}  ` } : { error: { message: 'cuota' } }) }
    }
    throw new Error(`URL inesperada ${url}`)
  }
  return { impl, pedidos }
}

describe('transcriptor', () => {
  it('apagado sin NOTAS_DE_VOZ=on o sin clave', () => {
    assert.equal(crearTranscriptor({ config: configVoz({ notasDeVoz: false }) }).activa, false)
    assert.equal(crearTranscriptor({ config: configVoz({ transcripcionApiKey: undefined }) }).activa, false)
    assert.equal(crearTranscriptor({ config: configVoz() }).activa, true)
  })

  it('baja el audio de Meta con el token de WhatsApp y lo manda al proveedor con su clave', async () => {
    const f = fetchFalso()
    const t = crearTranscriptor({ config: configVoz(), fetchImpl: f.impl })
    assert.equal(await t.transcribir('media-123'), 'hola, ¿cuánto debo del gasto común?')
    assert.equal(f.pedidos[0].opciones.headers.Authorization, 'Bearer tok-wa')
    assert.equal(f.pedidos[1].opciones.headers.Authorization, 'Bearer tok-wa')
    const stt = f.pedidos[2]
    assert.equal(stt.opciones.headers.Authorization, 'Bearer clave-stt')
    assert.equal(stt.opciones.body.get('model'), 'whisper-large-v3-turbo')
    assert.equal(stt.opciones.body.get('language'), 'es')
    assert.equal(stt.opciones.body.get('file').name, 'nota.ogg')
  })

  it('rechaza un audio muy grande sin bajarlo', async () => {
    const f = fetchFalso({ tamano: 6 * 1024 * 1024 })
    const t = crearTranscriptor({ config: configVoz(), fetchImpl: f.impl })
    await assert.rejects(t.transcribir('media-123'), (e) => e instanceof ErrorVoz && e.motivo === 'muy_grande')
    assert.equal(f.pedidos.length, 1)
  })

  it('un error del proveedor es un ErrorVoz de transcripción', async () => {
    const t = crearTranscriptor({ config: configVoz(), fetchImpl: fetchFalso({ statusStt: 429 }).impl })
    await assert.rejects(t.transcribir('media-123'), (e) => e instanceof ErrorVoz && e.motivo === 'transcripcion')
  })

  it('extensión según el tipo', () => {
    assert.equal(extensionDe('audio/ogg; codecs=opus'), 'ogg')
    assert.equal(extensionDe('audio/mpeg'), 'mp3')
    assert.equal(extensionDe('raro/x'), 'ogg')
  })
})

describe('webhook con notas de voz', () => {
  const SECRETO = 'secreto-de-meta'
  const NUMERO = '56912345678'
  const iaApagada = { maxTurnos: 3, responderConversacion: async () => null }
  let contador = 0
  const audio = () => ({ id: `wamid.voz${++contador}`, from: NUMERO, type: 'audio', audio: { id: 'media-123', mime_type: 'audio/ogg; codecs=opus', voice: true } })
  const evento = (...m) => ({ entry: [{ changes: [{ value: { messages: m } }] }] })
  const peticion = (body) => {
    const crudo = Buffer.from(JSON.stringify(body))
    const headers = { 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', SECRETO).update(crudo).digest('hex')}` }
    return { method: 'POST', body, rawBody: crudo, query: {}, headers, get: (h) => headers[h.toLowerCase()] }
  }
  const montar = ({ voz, extra = {} } = {}) => {
    const wa = waFalso()
    const w = crearWebhook({ db, wa, ia: iaApagada, voz, config: { urlBase: 'https://edificia.web.app', appSecret: SECRETO, vozMaxPorDia: 20, ...extra }, registro: silencio, ahora: () => Date.parse('2026-12-27T15:00:00Z') })
    return { wa, w }
  }

  beforeEach(async () => { await limpiar(projectId) })

  it('apagadas: avisa que no escucha audios y muestra el menú', async () => {
    const { wa, w } = montar({ voz: { activa: false, transcribir: async () => { throw new Error('no debe llamarse') } } })
    assert.equal((await w.manejar(peticion(evento(audio())))).codigo, 200)
    assert.equal(wa.textos[0].texto, R.TEXTO_AUDIO_APAGADO)
    assert.equal(wa.botones.length, 1)
  })

  it('encendidas: muestra lo que entendió y lo contesta como un mensaje escrito', async () => {
    const { wa, w } = montar({ voz: { activa: true, transcribir: async (id) => (id === 'media-123' ? 'quiero saber del 482 173' : '') } })
    await db.collection('tickets_condominio').doc('482173').set({ condominio_id: 'demo', categoria: 'Ascensor_detenido', estado: 'En Proceso', fecha_creacion: new Date() })
    await w.manejar(peticion(evento(audio())))
    assert.equal(wa.textos[0].texto, '🎤 Entendí: «quiero saber del 482 173»')
    assert.match(wa.textos[1].texto, /482/)
  })

  it('un audio sin palabras o que falla pide escribirlo', async () => {
    const vacio = montar({ voz: { activa: true, transcribir: async () => '' } })
    await vacio.w.manejar(peticion(evento(audio())))
    assert.equal(vacio.wa.textos[0].texto, R.TEXTO_AUDIO_VACIO)
    const largo = montar({ voz: { activa: true, transcribir: async () => { throw new ErrorVoz('muy_grande') } } })
    await largo.w.manejar(peticion(evento(audio())))
    assert.equal(largo.wa.textos[0].texto, R.TEXTO_AUDIO_LARGO)
  })

  it('tope de audios por número y por día', async () => {
    const { wa, w } = montar({ voz: { activa: true, transcribir: async () => 'hola' }, extra: { vozMaxPorDia: 1 } })
    await w.manejar(peticion(evento(audio())))
    await w.manejar(peticion(evento(audio())))
    assert.equal(wa.textos.at(-1).texto, R.TEXTO_AUDIO_TOPE)
  })
})
