// Notas de voz: el vecino manda un audio por WhatsApp y el bot lo pasa a texto para que el
// conserje IA lo conteste igual que si lo hubiera escrito.
//
// Dos pasos, los dos con fetch y sin dependencias:
//   1. Bajar el audio desde Meta: GET /{version}/{media_id} entrega una URL temporal, y esa URL
//      se baja con el mismo token de WhatsApp (ver la documentación de la Cloud API).
//   2. Transcribirlo con una API compatible con /v1/audio/transcriptions de OpenAI (multipart:
//      file, model, language). Por defecto la de Groq con whisper-large-v3-turbo, que acepta OGG
//      (el formato de las notas de voz de WhatsApp) y cobra por hora de audio, con un mínimo de
//      10 segundos por audio. Cambiar de proveedor es cambiar TRANSCRIPCION_URL y TRANSCRIPCION_MODELO.
//
// APAGADO por defecto: se enciende con NOTAS_DE_VOZ=on y TRANSCRIPCION_API_KEY en Vercel. Sin
// eso el bot contesta que todavía no escucha audios y muestra el menú.
//
// El audio no se guarda en ninguna parte y el texto nunca va al registro: solo su largo.

class ErrorVoz extends Error {
  constructor(motivo, mensaje) {
    super(mensaje || motivo)
    this.name = 'ErrorVoz'
    this.motivo = motivo // 'muy_grande' | 'descarga' | 'transcripcion'
  }
}

const EXTENSION = { 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'm4a', 'audio/amr': 'amr', 'audio/webm': 'webm', 'audio/wav': 'wav' }

function extensionDe(mime) {
  const base = String(mime || '').split(';')[0].trim().toLowerCase()
  return EXTENSION[base] || 'ogg'
}

function crearTranscriptor({ config, fetchImpl = globalThis.fetch, timeoutMs = 30_000 }) {
  const activa = Boolean(config.notasDeVoz && config.transcripcionApiKey)

  async function bajarAudio(mediaId) {
    const base = `${config.apiBase}/${config.apiVersion}`
    let meta
    try {
      const r = await fetchImpl(`${base}/${encodeURIComponent(mediaId)}`, {
        headers: { Authorization: `Bearer ${config.token}` },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!r.ok) throw new ErrorVoz('descarga', `Meta respondió ${r.status} al pedir el audio`)
      meta = await r.json()
    } catch (error) {
      if (error instanceof ErrorVoz) throw error
      throw new ErrorVoz('descarga', `Sin respuesta de Meta al pedir el audio: ${error.message}`)
    }
    if (!meta?.url) throw new ErrorVoz('descarga', 'Meta no entregó la URL del audio')
    if (Number(meta.file_size) > config.vozMaxBytes) throw new ErrorVoz('muy_grande', 'El audio pasa del tamaño máximo')

    let bytes
    try {
      const r = await fetchImpl(meta.url, { headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(timeoutMs) })
      if (!r.ok) throw new ErrorVoz('descarga', `Meta respondió ${r.status} al bajar el audio`)
      bytes = Buffer.from(await r.arrayBuffer())
    } catch (error) {
      if (error instanceof ErrorVoz) throw error
      throw new ErrorVoz('descarga', `No se pudo bajar el audio: ${error.message}`)
    }
    if (bytes.length > config.vozMaxBytes) throw new ErrorVoz('muy_grande', 'El audio pasa del tamaño máximo')
    return { bytes, mime: meta.mime_type || 'audio/ogg' }
  }

  async function transcribirBytes({ bytes, mime }) {
    const form = new FormData()
    form.append('file', new Blob([bytes], { type: mime.split(';')[0] }), `nota.${extensionDe(mime)}`)
    form.append('model', config.transcripcionModelo)
    form.append('language', 'es')
    form.append('response_format', 'json')
    let r
    try {
      r = await fetchImpl(config.transcripcionUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.transcripcionApiKey}` },
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new ErrorVoz('transcripcion', `Sin respuesta del servicio de transcripción: ${error.message}`)
    }
    const datos = await r.json().catch(() => ({}))
    if (!r.ok) throw new ErrorVoz('transcripcion', `El servicio de transcripción respondió ${r.status}: ${datos?.error?.message || ''}`.trim())
    return String(datos?.text || '').replace(/\s+/g, ' ').trim()
  }

  return {
    activa,
    // Devuelve el texto (puede ser '' si el audio no tenía palabras). Lanza ErrorVoz.
    async transcribir(mediaId) {
      if (!activa) throw new ErrorVoz('transcripcion', 'Notas de voz apagadas')
      if (!mediaId) throw new ErrorVoz('descarga', 'El mensaje no trae el audio')
      const audio = await bajarAudio(mediaId)
      return transcribirBytes(audio)
    },
  }
}

module.exports = { crearTranscriptor, ErrorVoz, extensionDe }
