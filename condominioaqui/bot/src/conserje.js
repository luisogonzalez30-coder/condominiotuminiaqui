// Conserje IA: lo que el bot de WhatsApp sabe del vecino que escribe y del edificio donde vive.
//
// Tres preguntas, y la regla que gobierna cada una:
//
//   ¿Quién escribe?  Un número es vecino de una unidad SOLO si la administración lo registró en
//                    cuentas_unidad/{código}.contacto_whatsapp. El número lo garantiza Meta (el
//                    webhook viene firmado), así que no hace falta pedirle nada al vecino: ni RUT,
//                    ni el código de 12 símbolos por chat. Un número no registrado no ve ningún
//                    saldo, aunque diga ser el dueño.
//
//   ¿Qué dice el reglamento?  Se busca con el MISMO motor de la web (reglamento-motor.js, copia
//                    generada de src/utils/reglamento.js). La herramienta entrega artículos con
//                    una referencia [[R1]]; el texto literal lo pone el código al final, nunca el
//                    modelo. Ver citas.js.
//
//   ¿Cuánto debo?    Se calcula acá, desde gastos_comunes, con las mismas reglas de estado que la
//                    web (Vencido se calcula, no se guarda). El modelo solo puede repetir montos
//                    que salieron de esta función, y citas.js lo comprueba.

const { construirIndice, buscar } = require('./reglamento-motor')
const { variantesDeContacto, formatearMonto, formatearFechaISO, etiquetaPeriodo, hoyEnChile, urls } = require('./textos')

const MAX_UNIDADES = 5
const MAX_COBROS = 36
const MAX_LARGO_ARTICULO_HERRAMIENTA = 1500
const VIDA_LEY_MS = 6 * 3_600_000

// ───────────────────────── Piezas puras ─────────────────────────

// Mismo criterio que estadoVisible() de src/utils/gastosComunes.js.
function estadoVisible(cobro, hoy) {
  if (cobro.estado === 'Pagado') return 'pagado'
  if (cobro.estado === 'Comprobante enviado') return 'en_revision'
  return cobro.vencimiento && cobro.vencimiento < hoy ? 'vencido' : 'por_pagar'
}

// Resumen de la cuenta de UNA unidad, en texto listo para WhatsApp. Lo que no está pagado se
// lista período por período: el vecino tiene que poder reconocer cada cobro.
function armarSaldo(unidad, cobros, { hoy, urlCuenta }) {
  const abiertos = cobros
    .filter((c) => estadoVisible(c, hoy) !== 'pagado')
    .sort((a, b) => String(a.periodo).localeCompare(String(b.periodo)))
  const sumar = (lista) => lista.reduce((s, c) => s + (Number.isInteger(c.monto) ? c.monto : 0), 0)
  const vencidos = abiertos.filter((c) => estadoVisible(c, hoy) === 'vencido')
  const enRevision = abiertos.filter((c) => estadoVisible(c, hoy) === 'en_revision')
  const ultimoPagado = cobros
    .filter((c) => c.estado === 'Pagado')
    .sort((a, b) => String(b.periodo).localeCompare(String(a.periodo)))[0]

  const lineas = [`🏠 *${unidad.etiqueta}*`]
  if (cobros.length === 0) {
    lineas.push('La administración todavía no ha cargado cobros para tu unidad.')
  } else if (abiertos.length === 0) {
    lineas.push('Estás al día: no tienes cobros pendientes ✅')
    if (ultimoPagado) lineas.push(`Último pagado: ${etiquetaPeriodo(ultimoPagado.periodo)}, ${formatearMonto(ultimoPagado.monto)}.`)
  } else {
    lineas.push(`Saldo por pagar: *${formatearMonto(sumar(abiertos))}*`)
    for (const c of abiertos) {
      const estado = {
        vencido: `vencido el ${formatearFechaISO(c.vencimiento)}`,
        por_pagar: `vence el ${formatearFechaISO(c.vencimiento)}`,
        en_revision: 'comprobante en revisión',
      }[estadoVisible(c, hoy)]
      lineas.push(`• ${etiquetaPeriodo(c.periodo)}: ${formatearMonto(c.monto)} (${estado})`)
    }
    if (vencidos.length > 0) lineas.push(`De eso, ${formatearMonto(sumar(vencidos))} está vencido.`)
    if (enRevision.length > 0) lineas.push('Lo que está en revisión no se descuenta hasta que la administración confirme el pago.')
  }
  lineas.push(`Detalle y comprobantes: ${urlCuenta} (se entra con el código de tu unidad).`)
  return lineas.join('\n')
}

// Lo que la herramienta del reglamento le entrega al modelo. El texto va recortado para no
// gastar tokens; la cita que ve el vecino sale del artículo COMPLETO (citas.js).
function articuloParaModelo(ref, fuente, articulo) {
  const texto = String(articulo.texto || '')
  return [
    `[[${ref}]] ${fuente}, ${articulo.etiqueta}${articulo.seccion ? ` (${articulo.seccion})` : ''}:`,
    texto.length > MAX_LARGO_ARTICULO_HERRAMIENTA ? `${texto.slice(0, MAX_LARGO_ARTICULO_HERRAMIENTA)}…` : texto,
  ].join('\n')
}

// Las referencias siguen numerándose a lo largo de la conversación, aunque se olviden las viejas.
const siguienteRef = (citables) => 1 + citables.reduce((m, c) => Math.max(m, Number(String(c.ref).slice(1)) || 0), 0)

// ───────────────────────── Servicio ─────────────────────────

function crearConserje({ db, config, http = fetch, ahora = () => Date.now(), registro = console }) {
  let ley = { datos: null, leidaMs: 0 }

  // Unidades activas cuyo WhatsApp registrado es este número.
  async function unidadesDe(numero) {
    const variantes = variantesDeContacto(numero)
    if (variantes.length === 0) return []
    const snap = await db.collection('cuentas_unidad').where('contacto_whatsapp', 'in', variantes).limit(MAX_UNIDADES * 2).get()
    return snap.docs
      .filter((d) => d.data().activa === true)
      .slice(0, MAX_UNIDADES)
      .map((d) => {
        const u = d.data()
        return { codigo: d.id, condominio_id: u.condominio_id, torre: u.torre, unidad: u.unidad, etiqueta: u.etiqueta || `${u.torre} · ${u.unidad}` }
      })
  }

  // Elige la unidad de la que se habla: la que nombra el modelo (por etiqueta) o la única.
  function elegirUnidad(unidades, pedida) {
    if (!pedida) return unidades.length === 1 ? unidades[0] : null
    const n = String(pedida).toLowerCase().replace(/\s+/g, ' ').trim()
    return unidades.find((u) => u.etiqueta.toLowerCase() === n) ||
      unidades.find((u) => u.etiqueta.toLowerCase().includes(n)) || null
  }

  async function saldo(unidad) {
    const snap = await db.collection('gastos_comunes').where('codigo_unidad', '==', unidad.codigo).limit(MAX_COBROS).get()
    const cobros = snap.docs.map((d) => d.data()).filter((c) => c.condominio_id === unidad.condominio_id)
    return armarSaldo(unidad, cobros, { hoy: hoyEnChile(new Date(ahora())), urlCuenta: urls(config.urlBase, unidad.condominio_id).cuenta })
  }

  // Reglamento del edificio. Solo si la administración lo publicó: uno privado (borrador o
  // reservado al personal) tampoco se lee en la web.
  async function reglamentoDe(condominioId) {
    if (!condominioId) return null
    const snap = await db.collection('condominios').doc(condominioId).collection('documentos').doc('reglamento').get()
    const d = snap.data()
    if (!d || d.publico !== true || !Array.isArray(d.articulos) || d.articulos.length === 0) return null
    return d.articulos
  }

  // La Ley 21.442 no vive en Firestore: es el mismo archivo que usa la web. Se guarda unas horas
  // en memoria de la instancia; si no se puede bajar, se sigue solo con el reglamento.
  async function leyCopropiedad() {
    if (ley.datos && ahora() - ley.leidaMs < VIDA_LEY_MS) return ley.datos
    try {
      const r = await http(`${String(config.urlBase).replace(/\/+$/, '')}/ley-21442.json`, { signal: AbortSignal.timeout(5000) })
      const datos = r.ok ? await r.json() : null
      if (datos?.cargada && Array.isArray(datos.articulos) && datos.articulos.length > 0) {
        ley = { datos: datos.articulos, leidaMs: ahora() }
      }
    } catch (error) {
      registro.warn(`[conserje] No se pudo leer la Ley 21.442: ${error.message}`)
    }
    return ley.datos
  }

  // Busca en el reglamento y, si no hay nada claro, en la ley. Anota en `citables` cada artículo
  // devuelto: es la lista contra la que citas.js verifica la respuesta final.
  async function consultarReglamento({ condominioId, consulta, citables }) {
    const fuentes = []
    const reglamento = await reglamentoDe(condominioId)
    if (reglamento) fuentes.push({ nombre: 'Reglamento de copropiedad', articulos: reglamento })
    const delaLey = await leyCopropiedad()
    if (delaLey) fuentes.push({ nombre: 'Ley 21.442', articulos: delaLey })
    if (fuentes.length === 0) return 'Este edificio todavía no tiene el reglamento publicado y no pude leer la Ley 21.442. Deriva a la administración.'

    const partes = []
    for (const f of fuentes) {
      const { resultados } = buscar(construirIndice(f.articulos), String(consulta || '').slice(0, 300), { max: 2 })
      for (const r of resultados) {
        const ref = `R${siguienteRef(citables)}`
        citables.push({ ref, fuente: f.nombre, etiqueta: r.articulo.etiqueta, texto: r.articulo.texto })
        partes.push(articuloParaModelo(ref, f.nombre, r.articulo))
      }
      // El reglamento del edificio manda sobre la ley en lo que regula; si ya contestó, no se
      // agrega la ley para no mezclar.
      if (f.nombre !== 'Ley 21.442' && resultados.length > 0) break
    }
    if (partes.length === 0) {
      return reglamento
        ? 'No encontré un artículo que hable de eso en el reglamento ni en la Ley 21.442. No respondas de memoria: deriva a la administración.'
        : 'Este edificio no tiene su reglamento publicado y la Ley 21.442 no habla de eso. Deriva a la administración.'
    }
    return [
      'Artículos encontrados. Para citar uno, escribe su referencia tal cual (por ejemplo [[R1]]) en una línea sola: el texto exacto lo agrega el sistema.',
      'Puedes explicar con tus palabras, pero NO escribas números de artículo fuera de esas referencias.',
      '',
      ...partes,
    ].join('\n\n')
  }

  return { unidadesDe, elegirUnidad, saldo, reglamentoDe, leyCopropiedad, consultarReglamento }
}

module.exports = { crearConserje, armarSaldo, estadoVisible, articuloParaModelo }
