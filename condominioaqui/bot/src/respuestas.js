// Textos que el bot le escribe al residente. Puros: reciben datos ya leídos y devuelven
// strings, así se prueban sin red. Nada de lo que sale de acá lo inventa un modelo.

const { etiquetaCategoria } = require('./catalogo')
const { aMillis, formatearNumeroTicket, hoyEnChile } = require('./textos')

const ESTADO_LEGIBLE = {
  Pendiente: 'Recibido, pendiente de asignar',
  'En Proceso': 'En proceso: ya hay alguien a cargo',
  Resuelto: 'Resuelto ✅',
}

function fechaCorta(valor) {
  const ms = aMillis(valor)
  if (!ms) return null
  const [a, m, d] = hoyEnChile(new Date(ms)).split('-')
  return `${d}-${m}-${a}`
}

function armarRespuestaTicket(numeroTicket, ticket, { condominio, urlEstado }) {
  const lineas = [
    `📋 *Reporte ${formatearNumeroTicket(numeroTicket)}*`,
    condominio ? `Condominio: ${condominio}` : null,
    `Tipo: ${etiquetaCategoria(ticket.categoria)}`,
    `Estado: ${ESTADO_LEGIBLE[ticket.estado] || ticket.estado || 'sin información'}`,
    fechaCorta(ticket.fecha_creacion) ? `Recibido el ${fechaCorta(ticket.fecha_creacion)}` : null,
    ticket.estado === 'Resuelto' && fechaCorta(ticket.fecha_cierre) ? `Resuelto el ${fechaCorta(ticket.fecha_cierre)}` : null,
    '',
    `Más detalle en ${urlEstado}`,
  ]
  return lineas.filter((l) => l !== null).join('\n')
}

const textoNoEncontrado = (numero) =>
  `No encontré ningún reporte con el número ${formatearNumeroTicket(numero)}. ` +
  'Revisa que sean los 6 dígitos que te dieron al reportar. Si lo perdiste, escribe "mis reportes".'

// reportes: [{ numero_ticket, categoria, estado, fecha_creacion, condominio }] ya ordenados.
function armarListaDeReportes(reportes, { urlEstado }) {
  if (reportes.length === 0) {
    return 'No encontré reportes hechos desde este número. Si reportaste con otro teléfono, ' +
      'escríbeme el número de seguimiento de 6 dígitos.'
  }
  const variosCondominios = new Set(reportes.map((r) => r.condominio)).size > 1
  const filas = reportes.map((r) => {
    const sufijo = variosCondominios && r.condominio ? ` (${r.condominio})` : ''
    return `• ${formatearNumeroTicket(r.numero_ticket)} — ${etiquetaCategoria(r.categoria)}${sufijo}: ${ESTADO_LEGIBLE[r.estado] || r.estado}`
  })
  return ['Tus últimos reportes:', ...filas, '', `Detalle en ${urlEstado}`].join('\n')
}

const TEXTO_MENU = 'Hola 👋 Soy el asistente de tu condominio. ¿Qué necesitas?'
const TEXTO_PEDIR_TICKET = 'Escríbeme el número de seguimiento de tu reporte (son 6 dígitos) y te cuento cómo va.'
const textoReportar = (url) => `Puedes hacer un reporte nuevo aquí, sin crear cuenta: ${url}`
const TEXTO_NO_REGISTRADO =
  'Este número de WhatsApp no está registrado en ninguna unidad. Para ver saldos y hacer trámites por aquí, ' +
  'pide a la administración que registre tu número en tu departamento.'
const TEXTO_EMERGENCIA =
  'Si es una emergencia en este momento, llama a Bomberos (132), Ambulancia (131) o Carabineros (133).'

// Notas de voz (ver src/voz.js).
const TEXTO_AUDIO_APAGADO = 'Por ahora no puedo escuchar audios 🙏 Escríbeme tu consulta y te ayudo.'
const TEXTO_AUDIO_TOPE = 'Hoy ya recibí muchos audios tuyos. ¿Me escribes tu consulta, por favor?'
const TEXTO_AUDIO_LARGO = 'El audio es muy largo para mí. ¿Me lo mandas más corto o por escrito?'
const TEXTO_AUDIO_FALLO = 'No pude escuchar tu audio. ¿Me lo escribes, por favor?'
const TEXTO_AUDIO_VACIO = 'No alcancé a entender el audio. ¿Me lo escribes, por favor?'
const MAX_ENTENDIDO = 300
const textoAudioEntendido = (texto) => {
  const corto = texto.length > MAX_ENTENDIDO ? `${texto.slice(0, MAX_ENTENDIDO).trimEnd()}…` : texto
  return `🎤 Entendí: «${corto}»`
}

module.exports = {
  TEXTO_AUDIO_APAGADO,
  TEXTO_AUDIO_TOPE,
  TEXTO_AUDIO_LARGO,
  TEXTO_AUDIO_FALLO,
  TEXTO_AUDIO_VACIO,
  textoAudioEntendido,
  ESTADO_LEGIBLE,
  armarRespuestaTicket,
  textoNoEncontrado,
  armarListaDeReportes,
  TEXTO_MENU,
  TEXTO_PEDIR_TICKET,
  textoReportar,
  TEXTO_NO_REGISTRADO,
  TEXTO_EMERGENCIA,
}
