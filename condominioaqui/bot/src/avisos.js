// Avisos automáticos por WhatsApp. Se activan con cambios en Firestore (ver index.js):
//
//   solicitudes (creada)                      → "recibimos tu reporte"
//   solicitudes (pasa a Resuelto)             → "tu reporte quedó resuelto"
//   gastos_comunes (cobro creado)             → "nuevo gasto común"
//   gastos_comunes (comprobante aprobado)     → "tu pago fue confirmado"
//   gastos_comunes (comprobante rechazado)    → "no pudimos validar tu comprobante"
//   gastos_comunes (barrido diario)           → "tu gasto común vence el…" / "venció el…"
//                                               (solo con AVISOS_RECORDATORIOS=on)
//
// Se separan dos cosas a propósito:
//   - las DECISIONES (¿se avisa? ¿a quién? ¿por qué no?) son funciones puras, probadas
//     sin red ni base de datos;
//   - la ENTREGA (reservar en el libro, enviar, registrar el resultado) es una sola función
//     que comparten los cinco avisos, así la idempotencia y los reintentos no se repiten
//     ni se olvidan en ninguno.

const libro = require('./libro')
const { PLANTILLAS } = require('./plantillas')
const { etiquetaCategoria } = require('./catalogo')
const { esErrorTransitorio, explicarError } = require('./whatsapp')
const {
  avisoVencido,
  etiquetaPeriodo,
  formatearFechaISO,
  formatearMonto,
  formatearNumeroTicket,
  formatearParaGraphApi,
  hoyEnChile,
  limpiarParametro,
  aMillis,
  urls,
} = require('./textos')

// ───────────────────────── Decisiones (puras) ─────────────────────────

const crypto = require('crypto')
const { consumirCupo } = require('./limites')

const omitir = (motivo) => ({ accion: 'omitir', motivo })
const enviar = (para) => ({ accion: 'enviar', para })

function decidirCreacion(solicitud, { ahoraMs, topeHoras }) {
  const para = formatearParaGraphApi(solicitud.contacto_residente)
  if (!para) return omitir('sin WhatsApp válido')
  const { vencido, horas } = avisoVencido(solicitud.fecha_creacion, ahoraMs, topeHoras)
  if (vencido) return omitir(`reporte de hace ${Math.round(horas)} h, sobre el tope de ${topeHoras} h`)
  return enviar(para)
}

// null = este cambio no es una resolución (no hay evento que registrar).
function decidirResuelto(antes, despues) {
  if (!antes || !despues) return null
  if (antes.estado === 'Resuelto' || despues.estado !== 'Resuelto') return null
  const para = formatearParaGraphApi(despues.contacto_residente)
  return para ? enviar(para) : omitir('sin WhatsApp válido')
}

// El teléfono de una unidad vive en cuentas_unidad/{código}.contacto_whatsapp (opcional).
// No está en el cobro a propósito: el cobro lo lee cualquiera que conozca el código.
function decidirContactoDeUnidad(unidad) {
  if (!unidad) return omitir('la unidad no existe')
  if (unidad.activa !== true) return omitir('la unidad está desactivada')
  const para = formatearParaGraphApi(unidad.contacto_whatsapp)
  return para ? enviar(para) : omitir('la unidad no tiene contacto_whatsapp')
}

function decidirCobroEmitido(cobro, unidad, { hoy }) {
  if (cobro.estado !== 'Pendiente') return omitir(`el cobro nació ${cobro.estado}`)
  // Cargas de meses pasados (regularizaciones, migraciones): avisar "ya está disponible"
  // un cobro que venció hace semanas confunde y no ayuda a cobrar.
  if (cobro.vencimiento && cobro.vencimiento < hoy) return omitir('el cobro ya estaba vencido al emitirse')
  return decidirContactoDeUnidad(unidad)
}

// → { tipo: 'aprobado'|'rechazado', decision } o null si el cambio no es una revisión.
function decidirComprobante(antes, despues, unidad) {
  if (!antes || !despues || antes.estado !== 'Comprobante enviado') return null
  let tipo = null
  if (despues.estado === 'Pagado') tipo = 'aprobado'
  else if (despues.estado === 'Pendiente') tipo = 'rechazado'
  if (!tipo) return null
  return { tipo, decision: decidirContactoDeUnidad(unidad) }
}

// Días de `desde` a `hasta` (fechas AAAA-MM-DD): positivo si `hasta` es después.
function diasEntre(desde, hasta) {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000)
}

// Recordatorio de vencimiento de un cobro, o null si hoy no toca ninguno.
//   por_vencer: faltan entre 0 y `diasAntes` días. No si el cobro se emitió hace menos de
//               2 días: el vecino acaba de recibir "se emitió el cobro" con la misma fecha.
//   vencido:    venció hace entre 1 y `diasDespues` días. Un solo aviso: insistir todos los
//               días es cobranza, y eso lo decide la administración, no un robot.
// Cada uno sale una vez por cobro (la clave del libro no lleva fecha).
function decidirRecordatorio(cobro, unidad, { hoy, ahoraMs, diasAntes = 3, diasDespues = 3 }) {
  if (!cobro || cobro.estado !== 'Pendiente' || !/^\d{4}-\d{2}-\d{2}$/.test(String(cobro.vencimiento || ''))) return null
  const faltan = diasEntre(hoy, cobro.vencimiento)
  let tipo = null
  if (faltan >= 0 && faltan <= diasAntes) {
    const creado = aMillis(cobro.fecha_creacion)
    if (creado != null && ahoraMs - creado < 2 * 86_400_000) return null
    tipo = 'por_vencer'
  } else if (faltan < 0 && -faltan <= diasDespues) {
    tipo = 'vencido'
  }
  return tipo ? { tipo, decision: decidirContactoDeUnidad(unidad) } : null
}

// ───────────────────────── Entrega ─────────────────────────

async function omitirPorTope(db, clave, motivo, registro) {
  await libro.marcar(db, clave, 'omitido', { motivo })
  registro.warn(`[avisos] ${clave}: omitido (${motivo}).`)
  return { resultado: 'omitido', motivo }
}

async function entregar({ db, wa, ahoraMs, registro = console, topes = null }, aviso) {
  const { clave, tipo, ref, condominioId, decision, plantilla, parametros } = aviso

  const reserva = await libro.reservar(
    db,
    clave,
    {
      tipo,
      ref,
      condominio_id: condominioId || null,
      para_fin: decision.para ? libro.ultimosDigitos(decision.para) : null,
    },
    ahoraMs,
  )
  if (!reserva.puede) {
    registro.log(`[avisos] ${clave}: no se envía (${reserva.motivo}).`)
    return { resultado: 'saltado', motivo: reserva.motivo }
  }

  if (decision.accion === 'omitir') {
    await libro.marcar(db, clave, 'omitido', { motivo: decision.motivo })
    registro.log(`[avisos] ${clave}: omitido (${decision.motivo}).`)
    return { resultado: 'omitido', motivo: decision.motivo }
  }

  // Tope anti-abuso SOLO para el aviso que dispara un anónimo (reporte_creado): cualquiera puede
  // escribir el teléfono de otra persona en el formulario, así que sin esto el bot sería un
  // generador de mensajes no pedidos (costo y riesgo de que Meta baje la calidad del número).
  // Los avisos de cobranza y resolución nacen de acciones del personal autenticado.
  // Se cuenta una vez por reporte (primer intento), no por cada reintento de un mismo envío.
  if (tipo === 'reporte_creado' && topes && reserva.intento === 1) {
    const hash = crypto.createHash('sha256').update(String(decision.para)).digest('hex').slice(0, 24)
    const porNumero = topes.porNumeroDia > 0 ? await consumirCupo(db, `aviso_num_${hash}`, topes.porNumeroDia, 86_400, ahoraMs) : { permitido: true }
    if (!porNumero.permitido) return omitirPorTope(db, clave, 'tope diario de avisos para este número', registro)
    const porCondominio = topes.porCondominioDia > 0 && condominioId
      ? await consumirCupo(db, `aviso_cond_${condominioId}`, topes.porCondominioDia, 86_400, ahoraMs)
      : { permitido: true }
    if (!porCondominio.permitido) return omitirPorTope(db, clave, 'tope diario de avisos del condominio', registro)
  }

  try {
    const wamid = await wa.enviarTemplate({
      para: decision.para,
      template: plantilla.nombre,
      parametrosBody: parametros().map((p) => limpiarParametro(p)),
    })
    await libro.marcar(db, clave, 'enviado', { wamid })
    registro.log(`[avisos] ${clave}: enviado.`)
    return { resultado: 'enviado', wamid }
  } catch (error) {
    const detalle = explicarError(error).slice(0, 400)
    const quedanIntentos = reserva.intento < libro.MAX_INTENTOS

    if (esErrorTransitorio(error) && quedanIntentos) {
      await libro.marcar(db, clave, 'fallido_transitorio', { error: detalle })
      registro.warn(`[avisos] ${clave}: falló (${detalle}). Se reintenta.`)
      throw error // quien llama (la app o el barrido) reintentará: el libro lo deja pasar de nuevo
    }

    await libro.marcar(db, clave, 'fallido', { error: detalle })
    registro.error(`[avisos] ${clave}: falló sin remedio (${detalle}).`)
    return { resultado: 'fallido', motivo: detalle }
  }
}

// ───────────────────────── Manejadores por evento ─────────────────────────

// `leer` = { condominio(id), unidad(codigo) }: lecturas a Firestore, inyectadas para poder
// probar la lógica sin una base de datos.
function crearManejadores({ db, wa, config, leer, ahora = () => Date.now(), registro = console }) {
  const topes = { porNumeroDia: config.avisosMaxPorNumeroDia ?? 3, porCondominioDia: config.avisosMaxPorCondominioDia ?? 150 }
  const ctx = () => ({ db, wa, ahoraMs: ahora(), registro, topes })
  const nombreDe = async (id) => (await leer.condominio(id))?.nombre || id

  return {
    async alCrearSolicitud(id, s) {
      const decision = decidirCreacion(s, { ahoraMs: ahora(), topeHoras: config.topeHorasAvisoCreacion })
      const nombre = decision.accion === 'enviar' ? await nombreDe(s.condominio_id) : ''
      const u = urls(config.urlBase, s.condominio_id)
      return entregar(ctx(), {
        clave: `reporte_creado_${id}`,
        tipo: 'reporte_creado',
        ref: `solicitudes/${id}`,
        condominioId: s.condominio_id,
        decision,
        plantilla: PLANTILLAS.reporteRecibido,
        parametros: () => [etiquetaCategoria(s.categoria), nombre, formatearNumeroTicket(s.numero_ticket) || id, u.estado],
      })
    },

    async alActualizarSolicitud(id, antes, despues) {
      const decision = decidirResuelto(antes, despues)
      if (!decision) return null
      const nombre = decision.accion === 'enviar' ? await nombreDe(despues.condominio_id) : ''
      const u = urls(config.urlBase, despues.condominio_id)
      return entregar(ctx(), {
        clave: `reporte_resuelto_${id}`,
        tipo: 'reporte_resuelto',
        ref: `solicitudes/${id}`,
        condominioId: despues.condominio_id,
        decision,
        plantilla: PLANTILLAS.reporteResuelto,
        parametros: () => [
          formatearNumeroTicket(despues.numero_ticket) || id,
          etiquetaCategoria(despues.categoria),
          nombre,
          u.estado,
        ],
      })
    },

    async alCrearCobro(id, c) {
      const unidad = await leer.unidad(c.codigo_unidad)
      const decision = decidirCobroEmitido(c, unidad, { hoy: hoyEnChile(new Date(ahora())) })
      const nombre = decision.accion === 'enviar' ? await nombreDe(c.condominio_id) : ''
      const u = urls(config.urlBase, c.condominio_id)
      return entregar(ctx(), {
        clave: `cobro_emitido_${id}`,
        tipo: 'cobro_emitido',
        ref: `gastos_comunes/${id}`,
        condominioId: c.condominio_id,
        decision,
        plantilla: PLANTILLAS.cobroEmitido,
        parametros: () => [
          nombre,
          etiquetaPeriodo(c.periodo),
          c.unidad_etiqueta,
          formatearMonto(c.monto),
          formatearFechaISO(c.vencimiento),
          u.cuenta,
        ],
      })
    },

    async alRecordarCobro(id, c) {
      const ahoraMs = ahora()
      const r = decidirRecordatorio(c, null, {
        hoy: hoyEnChile(new Date(ahoraMs)),
        ahoraMs,
        diasAntes: config.recordatorioDiasAntes ?? 3,
        diasDespues: config.recordatorioDiasDespues ?? 3,
      })
      if (!r) return null
      const unidad = await leer.unidad(c.codigo_unidad)
      const decision = decidirContactoDeUnidad(unidad)
      const nombre = decision.accion === 'enviar' ? await nombreDe(c.condominio_id) : ''
      const u = urls(config.urlBase, c.condominio_id)
      return entregar(ctx(), {
        clave: `cobro_${r.tipo}_${id}`,
        tipo: `cobro_${r.tipo}`,
        ref: `gastos_comunes/${id}`,
        condominioId: c.condominio_id,
        decision,
        plantilla: r.tipo === 'por_vencer' ? PLANTILLAS.cobroPorVencer : PLANTILLAS.cobroVencido,
        parametros: () => [
          nombre,
          etiquetaPeriodo(c.periodo),
          c.unidad_etiqueta,
          formatearMonto(c.monto),
          formatearFechaISO(c.vencimiento),
          u.cuenta,
        ],
      })
    },

    // Llegó una encomienda a conserjería. La unidad se busca por su etiqueta (conserjería no
    // conoce los códigos); si hay más de una con la misma etiqueta, no se adivina: se omite.
    async alRecibirEncomienda(id, e) {
      if (!config.avisosEncomiendas) return { resultado: 'apagado' }
      if (!e || e.estado !== 'En conserjería') return null
      const unidades = leer.unidadesPorEtiqueta ? await leer.unidadesPorEtiqueta(e.condominio_id, e.unidad_etiqueta) : []
      const decision = unidades.length === 1
        ? decidirContactoDeUnidad(unidades[0])
        : omitir(unidades.length === 0 ? 'no hay una unidad con esa etiqueta' : 'hay más de una unidad con esa etiqueta')
      const nombre = decision.accion === 'enviar' ? await nombreDe(e.condominio_id) : ''
      return entregar(ctx(), {
        clave: `encomienda_recibida_${id}`,
        tipo: 'encomienda_recibida',
        ref: `encomiendas/${id}`,
        condominioId: e.condominio_id,
        decision,
        plantilla: PLANTILLAS.encomiendaRecibida,
        parametros: () => [nombre, e.unidad_etiqueta, e.descripcion || 'paquete'],
      })
    },

    async alActualizarCobro(id, antes, despues) {
      if (!antes || antes.estado !== 'Comprobante enviado' || despues.estado === 'Comprobante enviado') return null
      const unidad = await leer.unidad(despues.codigo_unidad)
      const revision = decidirComprobante(antes, despues, unidad)
      if (!revision) return null

      const nombre = revision.decision.accion === 'enviar' ? await nombreDe(despues.condominio_id) : ''
      const u = urls(config.urlBase, despues.condominio_id)
      // Un mismo cobro puede rechazarse y luego aprobarse: la clave lleva el instante del
      // cambio para que cada revisión tenga su propio aviso, y un reintento del MISMO
      // evento no lo duplique.
      const instante = aMillis(despues.actualizado_en) ?? ahora()
      const base = { tipo: `comprobante_${revision.tipo}`, ref: `gastos_comunes/${id}`, condominioId: despues.condominio_id, decision: revision.decision }

      if (revision.tipo === 'aprobado') {
        return entregar(ctx(), {
          ...base,
          clave: `comprobante_aprobado_${id}_${instante}`,
          plantilla: PLANTILLAS.comprobanteAprobado,
          parametros: () => [nombre, etiquetaPeriodo(despues.periodo), despues.unidad_etiqueta],
        })
      }
      return entregar(ctx(), {
        ...base,
        clave: `comprobante_rechazado_${id}_${instante}`,
        plantilla: PLANTILLAS.comprobanteRechazado,
        parametros: () => [
          nombre,
          etiquetaPeriodo(despues.periodo),
          despues.unidad_etiqueta,
          despues.motivo_rechazo || 'sin detalle',
          u.cuenta,
        ],
      })
    },
  }
}

module.exports = {
  decidirCreacion,
  decidirResuelto,
  decidirContactoDeUnidad,
  decidirCobroEmitido,
  decidirComprobante,
  decidirRecordatorio,
  diasEntre,
  entregar,
  crearManejadores,
}
