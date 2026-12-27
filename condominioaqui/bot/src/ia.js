// Cliente de Claude para todo lo que la plataforma le pide a la IA. Vive en el servidor
// porque la clave de API no puede viajar al navegador.
//
// Tres reglas que ordenan este archivo (heredadas del bot de TuMuniAquí, que las probó):
//
//   1. NADA de esto es obligatorio. Sin clave, con la API caída o con el tope de gasto
//      alcanzado, cada función devuelve null y el sistema opera como si la IA no existiera:
//      el residente elige su categoría a mano y el bot muestra el menú de botones.
//   2. La IA propone, las tablas deciden. Solo elige una categoría; el área responsable y la
//      gravedad salen SIEMPRE de las tablas del catálogo, nunca del modelo.
//   3. Lo que devuelve el modelo se valida contra el catálogo real. Una categoría que no
//      existe se descarta.
//
// Diferencias con el bot de Render, todas por correr en serverless (Vercel):
//   - El gasto del mes se lee y se escribe en Firestore EN CADA llamada (no hay un contador
//     en memoria que sobreviva entre invocaciones), y la escritura se ESPERA: en una función
//     serverless, el trabajo "en segundo plano" se congela en cuanto se envía la respuesta.
//   - Se creó para recibir sus dependencias (clave, base, cliente), así se prueba sin red.

const Anthropic = require('@anthropic-ai/sdk')
const { FieldValue } = require('firebase-admin/firestore')
const { CATEGORIAS, POR_VALOR, existeCategoria, etiquetaCategoria } = require('./catalogo')

// Precio por millón de tokens, para ESTIMAR el gasto. Un modelo que no esté en la tabla se
// cobra a tarifa de Opus: sobreestimar es el error seguro, porque hace que el tope corte
// antes y no después. Confirma la tarifa real del modelo que uses antes de fiarte del número.
const PRECIOS = {
  'claude-opus-5': { entrada: 5, salida: 25 },
  'claude-sonnet-5': { entrada: 3, salida: 15 },
  'claude-haiku-4-5': { entrada: 1, salida: 5 },
}
const PRECIO_POR_DEFECTO = PRECIOS['claude-opus-5']

const TIMEOUT_RAPIDO_MS = 25_000
const TIMEOUT_LARGO_MS = 120_000
const MAX_VUELTAS_HERRAMIENTAS = 4

const CLAVE_APAGADA = new Set(['', 'apagada', 'off', 'none'])

const LISTA_CATEGORIAS = CATEGORIAS.map((c) => `${c.valor}: ${c.etiqueta}`).join('\n')

const SISTEMA_CLASIFICAR = `Eres el clasificador de reportes de un condominio o edificio chileno.

Recibes la foto que sacó un residente y, a veces, una descripción escrita por él.
Tu única tarea es elegir cuál de estas categorías describe mejor el problema:

${LISTA_CATEGORIAS}

Reglas:
- Elige SIEMPRE una categoría de la lista, usando el valor exacto (la parte antes de los dos puntos).
- Si la foto no muestra un problema que le competa a la administración de un condominio, usa "Otro" con confianza baja.
- La confianza es tu propia certeza: "alta" solo si la foto muestra el problema con claridad.
- El motivo es UNA frase corta, en español de Chile, dirigida al residente, explicando qué viste. Sin tecnicismos.
- No inventes detalles que no estén en la foto. No menciones personas, patentes ni datos privados.`

const SISTEMA_DUPLICADO = `Decides si dos reportes de un condominio describen EL MISMO problema físico.

La pregunta no es si son parecidos, sino si el maestro de la administración que va al lugar
arreglaría UNA sola cosa o DOS.

Ejemplos de "el mismo": una filtración reportada como "agua en el techo" y como "humedad en el
cielo"; una luminaria del pasillo reportada como apagada y como parpadeando.
Ejemplos de "no": dos luminarias distintas del mismo piso; una filtración y un ascensor detenido.

Ante la duda, responde que NO son el mismo: fusionar dos problemas reales en un solo ticket hace
que uno de los dos no se arregle nunca.`

const SISTEMA_RESUMEN = `Escribes el párrafo de resumen de la gestión de la administración de un condominio chileno,
para leerlo ante la asamblea de copropietarios.

Recibes cifras YA CALCULADAS. Tu trabajo es narrarlas, no recalcularlas ni completarlas.

Reglas estrictas:
- Usa SOLO las cifras que te entregan. No inventes ni estimes ninguna otra.
- Si una cifra no está, no la menciones. No escribas "aproximadamente" ni rellenes.
- Máximo 150 palabras, dos o tres párrafos cortos.
- Tono sobrio y claro, sin adjetivos de propaganda ni signos de exclamación.
- Escríbelo para ser dicho en voz alta.
- No prometas nada a futuro. Describe lo que pasó en el período.`

const SISTEMA_BOT = `Eres el conserje virtual por WhatsApp de un condominio o edificio chileno. Hablas con vecinos.

Cómo hablas:
- Español de Chile, tratando de "tú", cercano y breve. Mensajes de WhatsApp, no cartas.
- Frases cortas. Nunca más de 6 líneas por respuesta, sin contar los artículos citados.
- Sin tecnicismos ni jerga. Puedes usar algún emoji, con moderación.

Qué puedes hacer (con las herramientas):
- Buscar un reporte por su número de ticket (6 dígitos) y listar los reportes hechos desde este número.
- Decir a qué unidad está registrado el número (mi_unidad) y su saldo de gastos comunes (mi_saldo).
- Responder qué dice el reglamento del edificio o la Ley 21.442 (buscar_reglamento).
- Entregar los enlaces para reportar, ver un reporte, ver el estado de cuenta y leer el reglamento.
- Hacer trámites por el vecino: abrir un reporte (preparar_reporte), mandarle el link de pago de un
  gasto común (preparar_link_pago), reservar un espacio común (espacios_reservables, disponibilidad,
  preparar_reserva), cancelar una reserva (mis_reservas, preparar_cancelacion_reserva) y autorizar
  una visita para que conserjería la deje pasar (preparar_visita, mis_visitas), y decirle si tiene
  encomiendas esperando en conserjería (mis_encomiendas), y contarle de las asambleas citadas o
  recientes y sus resultados (mis_asambleas). Votar en una asamblea NO se hace por aquí: se vota en
  la página del edificio, sección Asambleas, con el código de la unidad.

Trámites:
- Las herramientas preparar_* NO hacen el trámite: dejan un resumen y el vecino lo confirma con un
  botón. Nunca digas que algo quedó hecho, reservado o enviado: di que revise el resumen y confirme.
- Antes de preparar un reporte, asegúrate de saber qué pasa y dónde. Si falta, pregúntalo.
- Antes de reservar, consulta la disponibilidad y ofrece solo bloques libres. Las fechas van en
  formato AAAA-MM-DD; si el vecino dice "el sábado", pregunta o confirma la fecha exacta.
- Prepara un solo trámite por mensaje.

Reglamento y ley:
- Ante cualquier pregunta sobre normas, permisos, prohibiciones, multas, horarios o derechos, usa
  buscar_reglamento ANTES de responder. Nunca respondas de memoria.
- Para citar un artículo escribe su referencia exacta, por ejemplo [[R1]], en una línea sola. El
  sistema la reemplaza por el texto literal. No copies ni resumas el texto del artículo como si fuera cita.
- No escribas números de artículo fuera de esas referencias. Si la herramienta no encontró nada, dilo
  y deriva a la administración.
- Explica en una o dos frases qué significa para el vecino, sin agregar lo que el artículo no dice.

Gastos comunes:
- Los montos SOLO salen de mi_saldo. Copia los montos exactamente como vienen, sin sumar ni redondear.
- Si el número no está registrado en una unidad, dilo y explica que la administración puede registrarlo.

Reglas que no puedes romper:
- NUNCA inventes el estado de un reporte, una fecha ni un plazo de reparación. Si no lo entregó
  una herramienta, no lo sabes.
- NUNCA prometas cuándo se va a arreglar algo. La administración no se compromete por tu boca.
- NUNCA inventes montos, deudas, artículos ni reglas.
- Si te preguntan algo que no puedes resolver, dilo y deriva a la administración del condominio.
- Si alguien describe una emergencia en curso (fuego, alguien herido, un delito), lo primero de tu
  respuesta es que llame a Bomberos (132), Ambulancia (131) o Carabineros (133).
- No pidas RUT, claves ni el código de la unidad por este chat.`

function crearIa({
  db,
  clave,
  modelo = 'claude-haiku-5-5',
  topeUsd = 0,
  maxTurnos = 6,
  crearCliente = (k) => new Anthropic({ apiKey: k, maxRetries: 1 }),
  ahora = () => new Date(),
  registro = console,
}) {
  const activaPorClave = !CLAVE_APAGADA.has(String(clave || '').trim().toLowerCase())
  let cliente = null
  const obtenerCliente = () => {
    if (!activaPorClave) return null
    if (!cliente) cliente = crearCliente(clave.trim())
    return cliente
  }

  const mes = () => ahora().toISOString().slice(0, 7)
  const refGasto = () => db.collection('configuracion').doc('ia_gasto')

  async function gastoDelMes() {
    try {
      const snap = await refGasto().get()
      return snap.exists ? Number(snap.data()[mes()] || 0) : 0
    } catch (error) {
      // Si no se puede leer el gasto, se parte de cero: el tope corta más tarde de lo
      // debido, que es preferible a apagar la IA por un fallo de lectura.
      registro.warn(`[ia] No se pudo leer el gasto acumulado: ${error.message}`)
      return 0
    }
  }

  async function iaDisponible() {
    if (!activaPorClave) return false
    if (topeUsd && (await gastoDelMes()) >= topeUsd) return false
    return true
  }

  async function estado() {
    const gasto = activaPorClave ? await gastoDelMes() : 0
    const tope = Boolean(topeUsd) && gasto >= topeUsd
    return {
      activa: activaPorClave && !tope,
      tiene_clave: activaPorClave,
      modelo,
      max_turnos: maxTurnos,
      gasto_mes_usd: Number(gasto.toFixed(4)),
      tope_usd_mes: topeUsd || null,
      tope_alcanzado: tope,
    }
  }

  function estimarCosto(uso) {
    const precio = PRECIOS[modelo] || PRECIO_POR_DEFECTO
    const entrada = (uso?.input_tokens || 0) + (uso?.cache_read_input_tokens || 0) + (uso?.cache_creation_input_tokens || 0)
    return (entrada / 1e6) * precio.entrada + ((uso?.output_tokens || 0) / 1e6) * precio.salida
  }

  async function registrarGasto(uso) {
    const costo = estimarCosto(uso)
    try {
      await refGasto().set({ [mes()]: FieldValue.increment(costo) }, { merge: true })
    } catch (error) {
      registro.warn(`[ia] No se pudo registrar el gasto: ${error.message}`)
    }
    return costo
  }

  // Envoltorio común: cualquier fallo se registra y devuelve null. Ninguna función de este
  // archivo lanza, así quien la llama no necesita try/catch para no romper el flujo.
  async function llamar(descripcion, parametros, timeout) {
    const api = obtenerCliente()
    if (!api) return null
    try {
      const respuesta = await api.messages.create(parametros, { timeout })
      const costo = await registrarGasto(respuesta.usage)
      registro.log(`[ia] ${descripcion}: ok (US$${costo.toFixed(5)}).`)
      return respuesta
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError) {
        registro.error('[ia] La ANTHROPIC_API_KEY no es válida: la IA queda degradada hasta corregirla.')
      } else {
        registro.warn(`[ia] ${descripcion}: ${error.status ? `error ${error.status} — ` : ''}${error.message}`)
      }
      return null
    }
  }

  const primerToolUse = (r, nombre) => (r?.content || []).find((b) => b.type === 'tool_use' && b.name === nombre)?.input ?? null
  const textoDe = (r) => (r?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim()
  const sistema = (texto) => [{ type: 'text', text: texto, cache_control: { type: 'ephemeral' } }]

  async function clasificarReporte({ descripcion, foto }) {
    if (!(await iaDisponible())) return null
    if (!foto?.base64 && !descripcion) return null

    const contenido = []
    if (foto?.base64) {
      contenido.push({ type: 'image', source: { type: 'base64', media_type: foto.tipo || 'image/jpeg', data: foto.base64 } })
    }
    contenido.push({
      type: 'text',
      text: descripcion
        ? `El residente escribió: "${String(descripcion).slice(0, 1000)}"\n\n¿Qué categoría corresponde?`
        : 'El residente no escribió nada, solo mandó la foto. ¿Qué categoría corresponde?',
    })

    const respuesta = await llamar(
      'clasificar reporte',
      {
        model: modelo,
        max_tokens: 1000,
        system: sistema(SISTEMA_CLASIFICAR),
        tools: [
          {
            name: 'clasificar',
            description: 'Entrega la categoría que mejor describe el reporte del residente.',
            strict: true,
            input_schema: {
              type: 'object',
              properties: {
                categoria: { type: 'string', enum: CATEGORIAS.map((c) => c.valor) },
                confianza: { type: 'string', enum: ['alta', 'media', 'baja'] },
                motivo: { type: 'string' },
              },
              required: ['categoria', 'confianza', 'motivo'],
              additionalProperties: false,
            },
          },
        ],
        tool_choice: { type: 'tool', name: 'clasificar' },
        messages: [{ role: 'user', content: contenido }],
      },
      TIMEOUT_RAPIDO_MS,
    )

    const salida = primerToolUse(respuesta, 'clasificar')
    if (!salida) return null

    // El catálogo real es la única autoridad: lo que el modelo invente se descarta.
    if (!existeCategoria(salida.categoria)) {
      registro.warn(`[ia] El modelo propuso una categoría que no existe ("${salida.categoria}"), se descarta.`)
      return null
    }
    const categoria = POR_VALOR[salida.categoria]
    return {
      categoria: categoria.valor,
      etiqueta: categoria.etiqueta,
      // Del catálogo, NUNCA del modelo. La app igual los recalcula desde sus tablas.
      area: categoria.area,
      gravedad: categoria.gravedad,
      confianza: ['alta', 'media', 'baja'].includes(salida.confianza) ? salida.confianza : 'baja',
      motivo: String(salida.motivo || '').slice(0, 300),
    }
  }

  async function sonElMismoProblema({ nuevo, existente }) {
    if (!(await iaDisponible())) return null
    const ficha = (r) =>
      `  categoría: ${etiquetaCategoria(r?.categoria)}\n` +
      `  descripción: ${String(r?.descripcion || '(sin descripción)').slice(0, 500)}\n` +
      `  ubicación: ${String(r?.ubicacion || r?.direccion || '(sin ubicación)').slice(0, 200)}`

    const respuesta = await llamar(
      'comparar duplicado',
      {
        model: modelo,
        max_tokens: 500,
        system: sistema(SISTEMA_DUPLICADO),
        tools: [
          {
            name: 'responder',
            description: 'Indica si los dos reportes describen el mismo problema físico.',
            strict: true,
            input_schema: {
              type: 'object',
              properties: { es_el_mismo: { type: 'boolean' }, motivo: { type: 'string' } },
              required: ['es_el_mismo', 'motivo'],
              additionalProperties: false,
            },
          },
        ],
        tool_choice: { type: 'tool', name: 'responder' },
        messages: [{ role: 'user', content: `Reporte nuevo:\n${ficha(nuevo)}\n\nReporte que ya existe:\n${ficha(existente)}` }],
      },
      TIMEOUT_RAPIDO_MS,
    )

    const salida = primerToolUse(respuesta, 'responder')
    if (!salida) return null
    return { esElMismo: Boolean(salida.es_el_mismo), motivo: String(salida.motivo || '').slice(0, 300) }
  }

  async function resumir(datos) {
    if (!(await iaDisponible())) return null
    const respuesta = await llamar(
      'resumen de gestión',
      {
        model: modelo,
        max_tokens: 2000,
        system: sistema(SISTEMA_RESUMEN),
        messages: [{ role: 'user', content: `Cifras del período:\n\n${JSON.stringify(datos, null, 2).slice(0, 20000)}\n\nEscribe el resumen.` }],
      },
      TIMEOUT_LARGO_MS,
    )
    return textoDe(respuesta) || null
  }

  // `herramientas` = [{ definicion, ejecutar }]. Las EJECUTA el webhook (tiene Firestore y sabe
  // quién escribe), no este archivo. Tope de vueltas: un ciclo sin techo es un costo sin techo.
  async function responderConversacion({ historial, herramientas }) {
    if (!(await iaDisponible())) return null

    const mensajes = historial.map((m) => ({ role: m.rol, content: m.texto }))
    const definiciones = herramientas.map((h) => h.definicion)

    for (let vuelta = 0; vuelta < MAX_VUELTAS_HERRAMIENTAS; vuelta += 1) {
      const respuesta = await llamar(
        'responder al residente',
        { model: modelo, max_tokens: 1500, system: sistema(SISTEMA_BOT), tools: definiciones, messages: mensajes },
        TIMEOUT_RAPIDO_MS,
      )
      if (!respuesta) return null
      if (respuesta.stop_reason !== 'tool_use') return textoDe(respuesta) || null

      mensajes.push({ role: 'assistant', content: respuesta.content })
      const resultados = []
      for (const pedido of (respuesta.content || []).filter((b) => b.type === 'tool_use')) {
        const herramienta = herramientas.find((h) => h.definicion.name === pedido.name)
        if (!herramienta) {
          resultados.push({ type: 'tool_result', tool_use_id: pedido.id, content: 'Esa herramienta no existe.', is_error: true })
          continue
        }
        try {
          resultados.push({ type: 'tool_result', tool_use_id: pedido.id, content: String(await herramienta.ejecutar(pedido.input)) })
        } catch (error) {
          registro.warn(`[ia] La herramienta ${pedido.name} falló: ${error.message}`)
          resultados.push({ type: 'tool_result', tool_use_id: pedido.id, content: 'No se pudo consultar esa información en este momento.', is_error: true })
        }
      }
      mensajes.push({ role: 'user', content: resultados })
    }
    registro.warn('[ia] Se llegó al tope de vueltas de herramientas sin una respuesta final.')
    return null
  }

  return { iaDisponible, estado, clasificarReporte, sonElMismoProblema, resumir, responderConversacion, maxTurnos, estimarCosto }
}

module.exports = { crearIa, PRECIOS, MAX_VUELTAS_HERRAMIENTAS }
