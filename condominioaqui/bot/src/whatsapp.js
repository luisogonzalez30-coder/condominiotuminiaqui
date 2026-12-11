// Cliente de la Graph API de Meta (WhatsApp Cloud API). Sin estado: el token y el ID del
// número llegan por parámetro, así que no depende de variables globales ni de un proceso
// que viva entre una invocación y otra.
//
// Plata: enviarTemplate se cobra (sale sin que el residente haya escrito); enviarTexto y
// enviarBotones son gratis pero solo dentro de las 24 h siguientes a un mensaje del
// residente (fuera de eso Meta responde 131047). Por eso el webhook solo contesta a quien
// acaba de escribir y los avisos salen siempre como plantilla.

const AYUDA_POR_CODIGO = {
  132001: 'La plantilla no existe en ese idioma. El idioma tiene que coincidir EXACTO con Meta (Spanish (CHL) = es_CL).',
  132000: 'La cantidad de variables no calza con la plantilla aprobada. Compara plantillas.js con lo aprobado en Meta.',
  132005: 'La plantilla no está aprobada todavía (o quedó rechazada o en revisión). Revísala en WhatsApp Manager.',
  132018: 'Un parámetro trae saltos de línea, tabuladores o muchos espacios seguidos.',
  131030: 'El número de destino no está en la lista de destinatarios permitidos (cuenta en modo de prueba).',
  131026: 'El número no tiene WhatsApp o no puede recibir mensajes.',
  131047: 'Pasaron más de 24 h desde el último mensaje del residente: solo se pueden mandar plantillas aprobadas.',
  131056: 'Demasiados mensajes a ese mismo número en poco rato.',
  190: 'El token venció o fue revocado. Hay que usar un token permanente de usuario del sistema.',
  100: 'Parámetro inválido. Suele ser el WHATSAPP_PHONE_NUMBER_ID equivocado (es el ID del número, no el número).',
  80007: 'Se alcanzó el límite de mensajes de la cuenta.',
}

// Códigos de Meta que se arreglan solos esperando: vale la pena reintentar.
const CODIGOS_TRANSITORIOS = new Set([4, 17, 32, 613, 80007, 130429, 131048, 131056])

class ErrorWhatsapp extends Error {
  constructor(mensaje, { status = null, codigo = null, detalle = null } = {}) {
    super(mensaje)
    this.name = 'ErrorWhatsapp'
    this.status = status
    this.codigo = codigo
    this.detalle = detalle
  }
}

// ¿Reintentar sirve de algo? Un número sin WhatsApp o una plantilla sin aprobar fallarán
// igual mañana; un corte de red, un 5xx o un límite de ritmo no.
function esErrorTransitorio(error) {
  if (!(error instanceof ErrorWhatsapp)) return true // fallo de red u otro inesperado
  if (error.status === null) return true
  if (error.status === 429 || error.status >= 500) return true
  return CODIGOS_TRANSITORIOS.has(error.codigo)
}

function explicarError(error) {
  const ayuda = AYUDA_POR_CODIGO[error?.codigo]
  return [error?.message, error?.detalle ? `detalle: ${error.detalle}` : null, ayuda ? `→ ${ayuda}` : null]
    .filter(Boolean)
    .join(' | ')
}

function crearCliente({
  token,
  phoneNumberId,
  apiBase = 'https://graph.facebook.com',
  version = 'v23.0',
  idioma = 'es_CL',
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
}) {
  async function enviar(cuerpo) {
    let respuesta
    try {
      respuesta = await fetchImpl(`${apiBase}/${version}/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', ...cuerpo }),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new ErrorWhatsapp(`Sin respuesta de la Graph API: ${error.message}`)
    }

    const datos = await respuesta.json().catch(() => ({}))
    if (!respuesta.ok) {
      const e = datos?.error || {}
      throw new ErrorWhatsapp(`[${e.code ?? respuesta.status}] ${e.message || 'Error de la Graph API'}`, {
        status: respuesta.status,
        codigo: e.code ?? null,
        detalle: e.error_data?.details ?? null,
      })
    }
    return datos?.messages?.[0]?.id || null // wamid: sirve para cruzar el estado de entrega
  }

  return {
    enviarTemplate: ({ para, template, parametrosBody }) =>
      enviar({
        to: para,
        type: 'template',
        template: {
          name: template,
          language: { code: idioma },
          components: [{ type: 'body', parameters: parametrosBody.map((text) => ({ type: 'text', text })) }],
        },
      }),

    enviarTexto: ({ para, texto }) =>
      enviar({ to: para, type: 'text', text: { body: texto, preview_url: false } }),

    // Máximo 3 botones, título de hasta 20 caracteres (límites de Meta).
    enviarBotones: ({ para, texto, botones }) =>
      enviar({
        to: para,
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: texto },
          action: {
            buttons: botones.slice(0, 3).map((b) => ({
              type: 'reply',
              reply: { id: b.id, title: b.titulo.slice(0, 20) },
            })),
          },
        },
      }),
  }
}

module.exports = { crearCliente, ErrorWhatsapp, esErrorTransitorio, explicarError }
