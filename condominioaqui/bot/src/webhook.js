// Webhook de WhatsApp (Meta): recibe lo que el residente ESCRIBE al número y le contesta.
//
// Protecciones que se mantienen del bot anterior, todas ahora sin memoria de proceso:
//   - firma HMAC-SHA256 de Meta sobre el cuerpo CRUDO (sin ella no se procesa nada: una URL
//     pública sin firma serviría para hacernos escribir a números arbitrarios)
//   - deduplicación de mensajes reenviados por Meta  (colección webhook_vistos)
//   - tope de mensajes por número y por minuto        (colección limites)
//   - respaldo en cascada: ticket → "mis reportes" → IA → menú de botones. Si la IA está
//     apagada, sin saldo o falla, el residente igual recibe respuesta (los botones).
//
// Responder con texto libre es gratis dentro de las 24 h siguientes a un mensaje del
// residente (ver whatsapp.js); como solo se contesta a quien acaba de escribir, una
// consulta no cuesta nada.

const crypto = require('crypto')
const { FieldValue, Timestamp } = require('firebase-admin/firestore')
const { primeraVez, consumirCupo } = require('./limites')
const { explicarError } = require('./whatsapp')
const { json } = require('./http')
const { variantesDeContacto, urls, aMillis } = require('./textos')
const R = require('./respuestas')
const { crearConserje } = require('./conserje')
const C = require('./citas')

const MAX_MENSAJES_POR_MINUTO = 6
const VIDA_CONVERSACION_MS = 2 * 3_600_000
const MAX_MENSAJES_EN_HISTORIAL = 12
// Lo que se recuerda entre turnos para poder verificar una respuesta que vuelve sobre algo ya
// dicho ("¿y cuánto era lo vencido?"): los artículos citables y los montos que dio una herramienta.
const MAX_CITABLES_GUARDADOS = 8
const MAX_MONTOS_GUARDADOS = 60
const MAX_TEXTO_CITABLE = 4000

// ───────────────────────── Piezas puras ─────────────────────────

// Reconoce un número de ticket dentro de una frase ("quiero saber del 482 173 por favor").
const RE_TICKET_6 = /\b(\d{3})[\s.-]?(\d{3})\b/
const RE_TICKET_ANTIGUO = /\bINC-\d{8}-[A-Z0-9]{4}\b/i

function extraerNumeroTicket(texto) {
  const limpio = String(texto || '').trim()
  const antiguo = limpio.match(RE_TICKET_ANTIGUO)
  if (antiguo) return antiguo[0].toUpperCase()
  const seis = limpio.match(RE_TICKET_6)
  return seis ? seis[1] + seis[2] : null
}

const normalizar = (t) =>
  String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').trim()

function pideSusReportes(texto) {
  const t = normalizar(texto)
  return /\bmis (reportes|solicitudes|tickets)\b/.test(t) || /\bperdi (mi |el )?(numero|ticket)\b/.test(t)
}

function firmaValida(cuerpoCrudo, cabecera, appSecret) {
  if (!appSecret || !cabecera || !String(cabecera).startsWith('sha256=') || !cuerpoCrudo) return false
  const esperada = crypto.createHmac('sha256', appSecret).update(cuerpoCrudo).digest()
  let recibida
  try {
    recibida = Buffer.from(String(cabecera).slice(7), 'hex')
  } catch {
    return false
  }
  return recibida.length === esperada.length && crypto.timingSafeEqual(recibida, esperada)
}

// ───────────────────────── Servicio ─────────────────────────

function crearWebhook({ db, wa, ia, config, conserje, registro = console, ahora = () => Date.now() }) {
  const cs = conserje || crearConserje({ db, config, registro, ahora })
  const baseUrls = (condominioId) => urls(config.urlBase, condominioId || '')
  // Sin condominio conocido, los enlaces apuntan a la portada del sitio.
  const urlsGenericas = () => ({ base: config.urlBase, estado: config.urlBase, reportar: config.urlBase, cuenta: config.urlBase, reglamento: config.urlBase })

  async function nombreDeCondominio(id) {
    if (!id) return null
    const snap = await db.collection('condominios').doc(id).get()
    return snap.exists ? snap.data().nombre || id : id
  }

  // Reportes hechos desde el número que escribe. Se ordenan acá y no en la consulta: así no
  // hace falta un índice compuesto (contacto + fecha) que habría que desplegar aparte.
  async function reportesDelNumero(numero) {
    const variantes = variantesDeContacto(numero)
    if (variantes.length === 0) return []
    const snap = await db.collection('solicitudes').where('contacto_residente', 'in', variantes).limit(30).get()
    return snap.docs
      .map((d) => d.data())
      .filter((s) => s.numero_ticket)
      .sort((a, b) => (aMillis(b.fecha_creacion) || 0) - (aMillis(a.fecha_creacion) || 0))
      .slice(0, 5)
  }

  async function responderTexto(para, texto) {
    try {
      await wa.enviarTexto({ para, texto })
    } catch (error) {
      // Un fallo al contestar no puede tirar abajo el webhook: Meta reintentaría el mensaje.
      registro.warn(`[webhook] no se pudo contestar a ***${String(para).slice(-4)}: ${explicarError(error)}`)
    }
  }

  async function mostrarMenu(para) {
    try {
      await wa.enviarBotones({
        para,
        texto: R.TEXTO_MENU,
        botones: [
          { id: 'op_ticket', titulo: 'Ver un reporte' },
          { id: 'op_mis', titulo: 'Mis reportes' },
          { id: 'op_reportar', titulo: 'Hacer un reporte' },
        ],
      })
    } catch (error) {
      registro.warn(`[webhook] no se pudo mostrar el menú: ${explicarError(error)}`)
    }
  }

  async function responderMisReportes(para) {
    const lista = await reportesDelNumero(para)
    const conNombre = await Promise.all(lista.map(async (s) => ({ ...s, condominio: await nombreDeCondominio(s.condominio_id) })))
    const u = lista[0] ? baseUrls(lista[0].condominio_id) : urlsGenericas()
    await responderTexto(para, R.armarListaDeReportes(conNombre, { urlEstado: u.estado }))
  }

  async function responderTicket(para, numeroTicket) {
    const snap = await db.collection('tickets_condominio').doc(numeroTicket).get()
    if (!snap.exists) return responderTexto(para, R.textoNoEncontrado(numeroTicket))
    const t = snap.data()
    const condominio = await nombreDeCondominio(t.condominio_id)
    return responderTexto(para, R.armarRespuestaTicket(numeroTicket, t, { condominio, urlEstado: baseUrls(t.condominio_id).estado }))
  }

  async function responderOpcion(para, opcion) {
    if (opcion === 'op_ticket') return responderTexto(para, R.TEXTO_PEDIR_TICKET)
    if (opcion === 'op_mis') return responderMisReportes(para)
    if (opcion === 'op_reportar') {
      const [ultimo] = await reportesDelNumero(para)
      return responderTexto(para, R.textoReportar(ultimo ? baseUrls(ultimo.condominio_id).reportar : urlsGenericas().reportar))
    }
    return mostrarMenu(para)
  }

  // ── IA conversacional, con la conversación guardada en Firestore (no en memoria) ──

  const refConversacion = (numero) => db.collection('conversaciones_whatsapp').doc(String(numero))

  async function cargarConversacion(numero) {
    const snap = await refConversacion(numero).get()
    const vacia = { turnos: [], usuario: 0, citables: [], montos: [] }
    if (!snap.exists) return vacia
    const d = snap.data()
    if (ahora() - (d.actualizado_ms || 0) > VIDA_CONVERSACION_MS) return vacia
    return { turnos: d.turnos || [], usuario: d.usuario || 0, citables: d.citables || [], montos: d.montos || [] }
  }

  // `vecino` = unidades registradas a este número; `turno` acumula lo que devolvieron las
  // herramientas para verificar la respuesta (citas.js).
  function herramientasPara(numero, { vecino = [], turno = { citables: [], salidas: [], saldos: [] } } = {}) {
    const condominioDelNumero = async () => {
      if (vecino[0]) return vecino[0].condominio_id
      const [ultimo] = await reportesDelNumero(numero)
      return ultimo?.condominio_id || null
    }
    const lista = [
      {
        definicion: {
          name: 'buscar_ticket',
          description: 'Busca un reporte por su número de ticket de 6 dígitos y devuelve su estado actual.',
          strict: true,
          input_schema: {
            type: 'object',
            properties: { numero_ticket: { type: 'string', description: 'Los 6 dígitos, sin espacios' } },
            required: ['numero_ticket'],
            additionalProperties: false,
          },
        },
        ejecutar: async ({ numero_ticket: n }) => {
          const limpio = String(n || '').replace(/\D/g, '')
          if (!/^\d{6}$/.test(limpio)) return 'Ese no es un número de ticket válido: son 6 dígitos.'
          const snap = await db.collection('tickets_condominio').doc(limpio).get()
          if (!snap.exists) return `No existe un reporte con el número ${limpio}.`
          const t = snap.data()
          return R.armarRespuestaTicket(limpio, t, { condominio: await nombreDeCondominio(t.condominio_id), urlEstado: baseUrls(t.condominio_id).estado })
        },
      },
      {
        definicion: {
          name: 'mis_reportes',
          description: 'Lista los últimos reportes hechos desde el número de WhatsApp que está escribiendo.',
          strict: true,
          input_schema: { type: 'object', properties: {}, additionalProperties: false },
        },
        ejecutar: async () => {
          const lista = await reportesDelNumero(numero)
          const conNombre = await Promise.all(lista.map(async (s) => ({ ...s, condominio: await nombreDeCondominio(s.condominio_id) })))
          return R.armarListaDeReportes(conNombre, { urlEstado: (lista[0] ? baseUrls(lista[0].condominio_id) : urlsGenericas()).estado })
        },
      },
      {
        definicion: {
          name: 'enlaces',
          description: 'Entrega los enlaces del condominio del residente: reportar, estado de un reporte, estado de cuenta de gastos comunes y reglamento.',
          strict: true,
          input_schema: { type: 'object', properties: {}, additionalProperties: false },
        },
        ejecutar: async () => {
          const [ultimo] = await reportesDelNumero(numero)
          if (!ultimo) return `No sé a qué condominio pertenece este número. Sitio general: ${config.urlBase}`
          const u = baseUrls(ultimo.condominio_id)
          return `Reportar: ${u.reportar}\nEstado de un reporte: ${u.estado}\nEstado de cuenta (gastos comunes): ${u.cuenta}\nReglamento: ${u.reglamento}`
        },
      },
      {
        definicion: {
          name: 'mi_unidad',
          description: 'Dice a qué unidad o unidades está registrado el número que escribe (lo registra la administración). Úsala si no sabes de qué departamento te hablan.',
          strict: true,
          input_schema: { type: 'object', properties: {}, additionalProperties: false },
        },
        ejecutar: async () => {
          if (vecino.length === 0) return R.TEXTO_NO_REGISTRADO
          const nombres = await Promise.all(vecino.map(async (u) => `• ${u.etiqueta} (${await nombreDeCondominio(u.condominio_id)})`))
          return ['Este número está registrado en:', ...nombres].join('\n')
        },
      },
      {
        definicion: {
          name: 'mi_saldo',
          description: 'Saldo de gastos comunes de la unidad del vecino: total por pagar, lo vencido y cada cobro pendiente. Solo funciona si la administración registró este número en la unidad.',
          strict: true,
          input_schema: {
            type: 'object',
            properties: { unidad: { type: 'string', description: 'Etiqueta de la unidad (p. ej. "Torre A · 402") si el número tiene varias; vacío para todas.' } },
            required: ['unidad'],
            additionalProperties: false,
          },
        },
        ejecutar: async ({ unidad }) => {
          if (vecino.length === 0) {
            const condominio = await condominioDelNumero()
            return `${R.TEXTO_NO_REGISTRADO}\nMientras tanto puede ver su cuenta aquí con el código de su unidad: ${condominio ? baseUrls(condominio).cuenta : config.urlBase}`
          }
          const elegida = String(unidad || '').trim() ? cs.elegirUnidad(vecino, unidad) : null
          const unidades = elegida ? [elegida] : vecino
          const textos = await Promise.all(unidades.map((u) => cs.saldo(u)))
          turno.saldos.push(...textos)
          return textos.join('\n\n')
        },
      },
      {
        definicion: {
          name: 'buscar_reglamento',
          description: 'Busca en el reglamento de copropiedad del edificio del vecino y en la Ley 21.442 los artículos que responden su pregunta (mascotas, ruidos, multas, estacionamientos, arriendos, obras, asambleas, etc.). Devuelve artículos con una referencia [[R1]] para citarlos.',
          strict: true,
          input_schema: {
            type: 'object',
            properties: { consulta: { type: 'string', description: 'La pregunta del vecino, en sus palabras' } },
            required: ['consulta'],
            additionalProperties: false,
          },
        },
        ejecutar: async ({ consulta }) => cs.consultarReglamento({ condominioId: await condominioDelNumero(), consulta, citables: turno.citables }),
      },
    ]
    // Todo lo que devuelve una herramienta queda anotado: de ahí salen los montos válidos.
    return lista.map((h) => ({
      definicion: h.definicion,
      ejecutar: async (entrada) => {
        const salida = await h.ejecutar(entrada)
        turno.salidas.push(String(salida))
        return salida
      },
    }))
  }

  // Pasa la respuesta del modelo por la verificación de citas y montos. Devuelve el texto que se
  // le manda al vecino, o null si no hay nada seguro que mandar (cae al menú).
  async function respuestaVerificada(numero, texto, turno, vecino) {
    const condominio = vecino[0]?.condominio_id || (await reportesDelNumero(numero))[0]?.condominio_id
    const urlReglamento = condominio ? baseUrls(condominio).reglamento : null
    const revision = C.verificar(texto, turno)
    if (revision.ok) return C.insertarCitas(texto, turno.citables, { urlReglamento: turno.citables.length ? urlReglamento : null })
    registro.warn(`[webhook] Respuesta de la IA descartada: ${revision.problemas.join('; ')}.`)
    return C.respuestaSegura({ citables: turno.citablesNuevos || [], saldos: turno.saldos, urlReglamento }) ||
      'No tengo ese dato confirmado. Para no darte información equivocada, consúltalo con la administración de tu condominio.'
  }

  async function responderConIa(numero, texto) {
    const conv = await cargarConversacion(numero)
    if (conv.usuario >= ia.maxTurnos) {
      await refConversacion(numero).delete() // vuelve a empezar la próxima vez
      return false // cae al menú
    }

    const historial = [...conv.turnos, { rol: 'user', texto: String(texto).slice(0, 1000) }]
    const vecino = await cs.unidadesDe(numero)
    // Lo citado en turnos anteriores sigue siendo citable (las referencias continúan la numeración),
    // y los montos que ya dio una herramienta se pueden repetir.
    const turno = { citables: [...conv.citables], salidas: [...conv.montos], saldos: [] }
    const herramientas = herramientasPara(numero, { vecino, turno })
    const bruta = await ia.responderConversacion({ historial, herramientas })
    if (!bruta) return false
    turno.citablesNuevos = turno.citables.slice(conv.citables.length)
    const respuesta = await respuestaVerificada(numero, bruta, turno, vecino)

    await responderTexto(numero, respuesta)
    const montos = [...new Set(turno.salidas.flatMap((t) => String(t).match(/\$\s?\d{1,3}(?:\.\d{3})+(?!\d)|\$\s?\d+(?![\d.])/g) || []))]
    await refConversacion(numero).set({
      // Al historial va lo que el modelo escribió (con sus [[Rn]]), no el texto ya expandido:
      // así no relee artículos enteros en cada turno y las referencias siguen valiendo.
      turnos: [...historial, { rol: 'assistant', texto: bruta.slice(0, 2000) }].slice(-MAX_MENSAJES_EN_HISTORIAL),
      citables: turno.citables.slice(-MAX_CITABLES_GUARDADOS).map((c) => ({ ...c, texto: String(c.texto).slice(0, MAX_TEXTO_CITABLE) })),
      montos: montos.slice(-MAX_MONTOS_GUARDADOS),
      usuario: conv.usuario + 1,
      actualizado_ms: ahora(),
      expira_en: Timestamp.fromMillis(ahora() + VIDA_CONVERSACION_MS + 3_600_000),
    })
    return true
  }

  async function responderConsulta(numero, texto) {
    const numeroTicket = extraerNumeroTicket(texto)
    if (numeroTicket) return responderTicket(numero, numeroTicket)
    if (pideSusReportes(texto)) return responderMisReportes(numero)

    try {
      if (await responderConIa(numero, texto)) return undefined
    } catch (error) {
      registro.warn(`[webhook] falló la respuesta con IA, se muestra el menú: ${error.message}`)
    }
    return mostrarMenu(numero)
  }

  // ── Estados de entrega: lo único que avisa que un mensaje NO llegó ──

  async function registrarEstados(estados) {
    for (const e of estados) {
      if (e.status !== 'failed') continue
      const error = e.errors?.[0]
      registro.warn(`[webhook] Meta no pudo entregar ${e.id}: [${error?.code}] ${error?.title || ''}`)
      const snap = await db.collection('avisos_whatsapp').where('wamid', '==', e.id).limit(1).get()
      if (!snap.empty) {
        await snap.docs[0].ref.update({
          estado: 'fallido_entrega',
          error: `[${error?.code}] ${String(error?.title || '').slice(0, 200)}`,
          actualizado_en: FieldValue.serverTimestamp(),
        })
      }
    }
  }

  async function procesarMensaje(mensaje) {
    const para = mensaje.from
    const cupo = await consumirCupo(db, `wa_${para}`, MAX_MENSAJES_POR_MINUTO, 60, ahora())
    if (!cupo.permitido) {
      registro.warn(`[webhook] ***${String(para).slice(-4)} superó ${MAX_MENSAJES_POR_MINUTO} mensajes por minuto, se ignora.`)
      return
    }

    if (mensaje.type === 'interactive') {
      const opcion = mensaje.interactive?.button_reply?.id || mensaje.interactive?.list_reply?.id || ''
      return responderOpcion(para, opcion)
    }
    // Fotos, audios, stickers: no hay nada que leer (la transcripción de audios no está
    // portada), pero tampoco se deja sin respuesta.
    if (mensaje.type !== 'text') return mostrarMenu(para)
    return responderConsulta(para, mensaje.text?.body || '')
  }

  async function procesarCuerpo(cuerpo) {
    for (const entrada of cuerpo?.entry || []) {
      for (const cambio of entrada.changes || []) {
        const valor = cambio.value || {}
        // Rastro mínimo de cada evento recibido: sin él, un mensaje bien procesado y uno que Meta
        // nunca entregó se ven igual en los registros. Nunca el texto ni el número del residente.
        registro.log(`[webhook] Evento ${cambio.field || '?'} para el número ${valor.metadata?.phone_number_id || 'sin metadata'}: ${(valor.messages || []).map((m) => m.type).join(',') || 'sin mensajes'}; ${(valor.statuses || []).map((e) => e.status).join(',') || 'sin estados'}.`)
        // La WABA puede tener más números que este (y la app queda suscrita a todos). Lo que
        // llega a otro número no es nuestro: no se procesa ni se contesta desde el nuestro.
        if (config.phoneNumberId && String(valor.metadata?.phone_number_id) !== String(config.phoneNumberId)) {
          registro.log('[webhook] Evento de otro número de la cuenta: se ignora.')
          continue
        }
        if (valor.statuses) await registrarEstados(valor.statuses)

        for (const mensaje of valor.messages || []) {
          const nuevo = await primeraVez(db, 'webhook_vistos', mensaje.id, 86_400, ahora())
          if (!nuevo) {
            registro.log(`[webhook] ${mensaje.id}: reintento de Meta, ya estaba procesado.`)
            continue
          }
          try {
            await procesarMensaje(mensaje)
          } catch (error) {
            // Fallo inesperado (p. ej. Firestore caído): se libera la marca para que el
            // reintento de Meta pueda procesarlo, y se propaga para devolver 500.
            await db.collection('webhook_vistos').doc(mensaje.id).delete().catch(() => {})
            throw error
          }
        }
      }
    }
  }

  // Manejador HTTP: recibe la petición plana (ver http.js) y devuelve { codigo, cuerpo }.
  async function manejar(peticion) {
    if (peticion.method === 'GET') {
      // El token configurado tiene que existir: con undefined === undefined cualquiera pasaría.
      const ok =
        Boolean(config.verifyToken) &&
        peticion.query['hub.mode'] === 'subscribe' &&
        peticion.query['hub.verify_token'] === config.verifyToken
      return ok ? json(200, String(peticion.query['hub.challenge'] ?? '')) : json(403, 'Token de verificación inválido')
    }
    if (peticion.method !== 'POST') return json(405, 'Método no permitido')

    if (!firmaValida(peticion.rawBody, peticion.get('x-hub-signature-256'), config.appSecret)) {
      registro.warn('[webhook] Firma inválida: se rechaza la petición.')
      return json(403, 'Firma inválida')
    }

    try {
      await procesarCuerpo(peticion.body)
      return json(200, 'ok')
    } catch (error) {
      registro.error(`[webhook] Error inesperado: ${error.message}`)
      return json(500, 'error')
    }
  }

  return { manejar, procesarCuerpo, responderConsulta }
}

module.exports = { crearWebhook, extraerNumeroTicket, pideSusReportes, firmaValida, MAX_MENSAJES_POR_MINUTO }
