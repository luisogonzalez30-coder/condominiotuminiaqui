// Acciones que el conserje IA hace POR el vecino: abrir un reporte, darle el link de pago de un
// gasto común, reservar un espacio o cancelar una reserva.
//
// La regla que gobierna este archivo: **la IA propone, el vecino confirma, el código ejecuta.**
//
//   1. Una herramienta de la IA solo PROPONE: valida los datos, arma un resumen (lo escribe el
//      código, no el modelo) y lo guarda en acciones_whatsapp/{id} con vencimiento.
//   2. El webhook le manda al vecino ese resumen con dos botones: Confirmar / Cancelar.
//   3. Solo al tocar Confirmar se ejecuta, desde el documento guardado. El modelo nunca llama a
//      la ejecución: aunque "alucine" que ya reservó, no hay reserva sin el toque del vecino.
//
// Permisos: todo exige que el número esté registrado en la unidad (cuentas_unidad.contacto_whatsapp,
// activa). La acción se ata al número que la propuso: el botón tocado desde otro número no hace nada.
// Confirmar dos veces (Meta reenvía, el vecino toca dos veces) ejecuta una sola.

const crypto = require('crypto')
const { FieldValue, Timestamp } = require('firebase-admin/firestore')
const { consumirCupo } = require('./limites')
const { normalizarPatente, RE_PATENTE } = require('./comunidad')
const { POR_VALOR, etiquetaCategoria } = require('./catalogo')
const { formatearMonto, formatearFechaISO, etiquetaPeriodo, formatearNumeroTicket, urls } = require('./textos')

const VIDA_PROPUESTA_MS = 15 * 60_000
const REPORTES_POR_DIA_POR_NUMERO = 3
const MAX_INTENTOS_TICKET = 5
const COLOR_POR_GRAVEDAD = { Alta: '#d03b3b', Media: '#fab219', Baja: '#0ca30c' }
const RE_ID_ACCION = /^[a-f0-9]{16}$/

const TIPOS = ['reporte', 'pago', 'reserva', 'cancelar_reserva']

const huella = (texto) => crypto.createHash('sha256').update(String(texto)).digest('hex').slice(0, 24)
const nuevoTicket = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')


const NOMBRE_PROVEEDOR = { mercadopago: 'Mercado Pago', khipu: 'Khipu' }
function crearAcciones({ db, config, pagos = null, reservas = null, comunidad = null, ahora = () => Date.now(), registro = console }) {
  const ref = (id) => db.collection('acciones_whatsapp').doc(id)

  // ── Proponer ──

  async function guardar(numero, tipo, datos, resumen) {
    const id = crypto.randomBytes(8).toString('hex')
    // Una propuesta nueva reemplaza a las anteriores del mismo número: los botones viejos dejan
    // de servir y no hay dos acciones colgando a la vez.
    const previas = await db.collection('acciones_whatsapp').where('numero', '==', String(numero)).where('estado', '==', 'propuesta').limit(10).get()
    const lote = db.batch()
    for (const d of previas.docs) lote.update(d.ref, { estado: 'reemplazada' })
    lote.set(ref(id), {
      numero: String(numero),
      tipo,
      datos,
      resumen,
      estado: 'propuesta',
      creada_ms: ahora(),
      expira_ms: ahora() + VIDA_PROPUESTA_MS,
      expira_en: Timestamp.fromMillis(ahora() + VIDA_PROPUESTA_MS + 86_400_000),
    })
    await lote.commit()
    return { id, resumen }
  }

  // Cada proponer* devuelve { id, resumen } o { error } (texto para el modelo).
  async function proponerReporte(numero, unidad, { categoria, descripcion, lugar }) {
    if (!POR_VALOR[categoria]) return { error: `La categoría "${categoria}" no existe. Elige una de la lista.` }
    const detalle = String(descripcion || '').replace(/\s+/g, ' ').trim().slice(0, 1000)
    if (detalle.length < 5) return { error: 'Falta una descripción del problema: pídesela al vecino.' }
    const espacio = String(lugar || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    const ubicacion = espacio
      ? { tipo: 'espacio_comun', espacio_comun: espacio, etiqueta: espacio }
      : { tipo: 'unidad', torre: unidad.torre, unidad: unidad.unidad, etiqueta: unidad.etiqueta }
    const resumen = [
      '📝 *Nuevo reporte*',
      `Tipo: ${etiquetaCategoria(categoria)}`,
      `Dónde: ${ubicacion.etiqueta}`,
      `Detalle: ${detalle.slice(0, 300)}`,
      '',
      '¿Lo envío a la administración?',
    ].join('\n')
    return guardar(numero, 'reporte', { condominio_id: unidad.condominio_id, categoria, detalle, ubicacion }, resumen)
  }

  async function proponerPago(numero, unidad, { periodo }) {
    if (!pagos) return { error: 'El pago en línea no está habilitado. Entrega el enlace del estado de cuenta.' }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(periodo || ''))) return { error: 'El período tiene que ser AAAA-MM (por ejemplo 2026-11).' }
    const condominio = (await db.collection('condominios').doc(unidad.condominio_id).get()).data() || {}
    if (condominio.pagos_en_linea !== true) {
      return { error: `Este edificio todavía no recibe pagos en línea. Entrega el estado de cuenta: ${urls(config.urlBase, unidad.condominio_id).cuenta}` }
    }
    const cobro = (await db.collection('gastos_comunes').doc(`${unidad.codigo}_${periodo}`).get()).data()
    if (!cobro || cobro.condominio_id !== unidad.condominio_id) return { error: `No hay cobro de ${etiquetaPeriodo(periodo)} para ${unidad.etiqueta}.` }
    if (cobro.estado === 'Pagado') return { error: `El cobro de ${etiquetaPeriodo(periodo)} ya está pagado.` }
    if (cobro.estado === 'Comprobante enviado') return { error: `El cobro de ${etiquetaPeriodo(periodo)} tiene un comprobante en revisión: no hay que pagarlo de nuevo.` }
    const resumen = [
      '💳 *Pago en línea*',
      `${unidad.etiqueta} · ${etiquetaPeriodo(periodo)}`,
      `Monto: ${formatearMonto(cobro.monto)} (vence el ${formatearFechaISO(cobro.vencimiento)})`,
      '',
      `Te mando el link de ${NOMBRE_PROVEEDOR[pagos.proveedores[0]] || 'pago'}. Pagas allá; el cobro queda pagado cuando se confirme el pago.`,
    ].join('\n')
    return guardar(numero, 'pago', { codigo: unidad.codigo, periodo }, resumen)
  }

  async function proponerVisita(numero, unidad, { nombre, fecha, patente }) {
    if (!comunidad) return { error: 'Las visitas no están disponibles por aquí. Que el vecino avise directo a conserjería.' }
    const quien = String(nombre || '').replace(/\s+/g, ' ').trim().slice(0, 60)
    if (quien.length < 2) return { error: 'Falta el nombre de la visita: pídeselo al vecino.' }
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(fecha || ''))) return { error: 'La fecha tiene que ser AAAA-MM-DD.' }
    const placa = normalizarPatente(patente)
    if (placa && !RE_PATENTE.test(placa)) return { error: 'Esa patente no tiene un formato chileno válido (por ejemplo BCDF12 o AB1234). Pídesela de nuevo al vecino.' }
    const resumen = [
      '🚪 *Visita autorizada*',
      `${quien} · ${formatearFechaISO(fecha)}`,
      placa ? `Patente: ${placa}` : 'Sin auto',
      `Para: ${unidad.etiqueta}`,
      '',
      '¿Le aviso a conserjería?',
    ].join('\n')
    return guardar(numero, 'visita', { condominio: unidad.condominio_id, codigo: unidad.codigo, nombre: quien, fecha, patente: placa }, resumen)
  }

  async function proponerReserva(numero, unidad, { espacio, fecha, bloque }) {
    if (!reservas) return { error: 'Las reservas no están disponibles.' }
    const [codigo, disp] = await reservas.acciones.disponibilidad({ condominio: unidad.condominio_id, espacio, fecha })
    if (codigo !== 200) return { error: disp.error }
    const b = disp.bloques.find((x) => x.bloque === bloque)
    if (!b) return { error: 'Ese horario no existe para ese espacio. Usa disponibilidad para ver los bloques.' }
    if (!b.libre) return { error: 'Ese horario ya está tomado. Ofrece otro bloque libre.' }
    const resumen = [
      '📅 *Reserva*',
      `${disp.espacio} · ${formatearFechaISO(fecha)} de ${b.inicio} a ${b.fin}`,
      `Para: ${unidad.etiqueta}`,
      '',
      '¿La confirmo?',
    ].join('\n')
    return guardar(numero, 'reserva', { condominio: unidad.condominio_id, codigo: unidad.codigo, espacio, fecha, bloque }, resumen)
  }

  async function proponerCancelacion(numero, unidad, { reserva }) {
    if (!reservas) return { error: 'Las reservas no están disponibles.' }
    const [codigo, r] = await reservas.acciones.mias({ condominio: unidad.condominio_id, codigo: unidad.codigo })
    if (codigo !== 200) return { error: r.error }
    const encontrada = r.reservas.find((x) => x.id === reserva && x.estado === 'Confirmada')
    if (!encontrada) return { error: 'No encontré esa reserva vigente. Usa mis_reservas para ver las que tiene.' }
    const resumen = [
      '❌ *Cancelar reserva*',
      `${encontrada.espacio_nombre} · ${formatearFechaISO(encontrada.fecha)} de ${encontrada.inicio} a ${encontrada.fin}`,
      '',
      '¿La cancelo?',
    ].join('\n')
    return guardar(numero, 'cancelar_reserva', { condominio: unidad.condominio_id, codigo: unidad.codigo, reserva }, resumen)
  }

  // ── Ejecutar ──

  // Mismo documento que arma crearSolicitud() en la app, escrito con el Admin SDK. El ticket
  // público lleva solo el espacio común (nunca la unidad), igual que en la web.
  async function crearReporte(numero, { condominio_id: condominio, categoria, detalle, ubicacion }) {
    const cupo = await consumirCupo(db, `reportes_wa_${huella(numero)}`, REPORTES_POR_DIA_POR_NUMERO, 86_400, ahora())
    if (!cupo.permitido) return `Ya hiciste ${REPORTES_POR_DIA_POR_NUMERO} reportes hoy por WhatsApp. Si es urgente, llama a conserjería.`
    const cat = POR_VALOR[categoria]
    const solicitud = db.collection('solicitudes').doc()
    for (let intento = 1; intento <= MAX_INTENTOS_TICKET; intento++) {
      const numeroTicket = nuevoTicket()
      const ticket = db.collection('tickets_condominio').doc(numeroTicket)
      const creado = await db.runTransaction(async (tx) => {
        if ((await tx.get(ticket)).exists) return false
        tx.set(ticket, {
          solicitud_id: solicitud.id,
          condominio_id: condominio,
          categoria,
          nivel_gravedad: cat.gravedad,
          ...(ubicacion.tipo === 'espacio_comun' ? { ubicacion_publica: ubicacion.espacio_comun } : {}),
          upvotes: 1,
          fotos_antes_urls: [],
          estado: 'Pendiente',
          calificacion_residente: null,
          fecha_creacion: FieldValue.serverTimestamp(),
          fecha_cierre: null,
        })
        tx.set(solicitud, {
          categoria,
          ubicacion,
          direccion_texto: '',
          detalles_adicionales: detalle,
          numero_ticket: numeroTicket,
          condominio_id: condominio,
          nivel_gravedad: cat.gravedad,
          color_pin: COLOR_POR_GRAVEDAD[cat.gravedad] || COLOR_POR_GRAVEDAD.Media,
          area: cat.area,
          nombre_residente: '',
          contacto_residente: `+${String(numero).replace(/\D/g, '')}`,
          es_anonimo: false,
          origen: 'whatsapp',
          fotos_antes_urls: [],
          foto_despues_url: '',
          estado: 'Pendiente',
          equipo_asignado: '',
          upvotes: 1,
          usuarios_afectados: [],
          presupuesto_estimado: null,
          gasto_real: null,
          calificacion_residente: null,
          // El número de seguimiento ya se le contestó por el chat: el aviso por plantilla sobra.
          notificado_whatsapp_creacion: true,
          notificado_whatsapp_asignacion: false,
          notificado_whatsapp: false,
          alertado_administracion: false,
          dispositivo_id: `whatsapp_${huella(numero)}`,
          fecha_creacion: FieldValue.serverTimestamp(),
          fecha_asignacion: null,
          fecha_cierre: null,
        })
        return true
      })
      if (creado) {
        return [
          `✅ Reporte enviado. Tu número de seguimiento es *${formatearNumeroTicket(numeroTicket)}*.`,
          'Escríbeme ese número cuando quieras saber cómo va.',
          `Si quieres agregar una foto: ${urls(config.urlBase, condominio).estado}`,
        ].join('\n')
      }
    }
    throw new Error('no se encontró un número de ticket libre')
  }

  async function ejecutar(accion) {
    const d = accion.datos
    if (accion.tipo === 'reporte') return crearReporte(accion.numero, d)
    if (accion.tipo === 'pago') {
      const [codigo, cuerpo] = await pagos.prepararPago({ codigo: d.codigo, periodo: d.periodo })
      if (codigo !== 200) return `No pude generar el link: ${cuerpo.error}.`
      const nombre = NOMBRE_PROVEEDOR[cuerpo.proveedor] || 'pago en línea'
      return `Aquí está tu link de ${nombre}:\n${cuerpo.url}\n\nCuando ${nombre} confirme el pago, tu cobro queda pagado solo.`
    }
    if (accion.tipo === 'visita') {
      const [codigo, r] = await comunidad.acciones.autorizar_visita({ ...d, origen: 'whatsapp' })
      if (codigo !== 201) return `No pude autorizar la visita: ${r.error}.`
      return `✅ Listo: conserjería ya ve a ${r.visita.nombre} autorizada para el ${formatearFechaISO(r.visita.fecha)}${r.visita.patente ? ` (patente ${r.visita.patente})` : ''}.`
    }
    if (accion.tipo === 'reserva') {
      const [codigo, r] = await reservas.acciones.crear(d)
      if (codigo !== 201) return `No pude reservar: ${r.error}.`
      return `✅ Reservado: ${r.reserva.espacio_nombre}, ${formatearFechaISO(r.reserva.fecha)} de ${r.reserva.inicio} a ${r.reserva.fin}.`
    }
    if (accion.tipo === 'cancelar_reserva') {
      const [codigo, r] = await reservas.acciones.cancelar(d)
      if (codigo !== 200) return `No pude cancelar: ${r.error}.`
      return `Listo, cancelé la reserva de ${r.reserva.espacio_nombre} del ${formatearFechaISO(r.reserva.fecha)}.`
    }
    throw new Error(`tipo de acción desconocido: ${accion.tipo}`)
  }

  // El vecino tocó Confirmar. Se toma la acción en una transacción (propuesta → ejecutando): dos
  // toques seguidos no ejecutan dos veces. Devuelve el texto para el vecino.
  async function confirmar(numero, id) {
    if (!RE_ID_ACCION.test(String(id))) return 'Ese botón ya no sirve. Escríbeme de nuevo lo que necesitas.'
    const tomada = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref(id))
      const a = snap.data()
      if (!a || a.numero !== String(numero)) return { texto: 'Ese botón ya no sirve. Escríbeme de nuevo lo que necesitas.' }
      if (a.estado === 'hecha') return { texto: a.resultado || 'Eso ya quedó hecho.' }
      if (a.estado === 'ejecutando') return { texto: 'Lo estoy procesando, dame un momento.' }
      if (a.estado !== 'propuesta') return { texto: 'Esa solicitud ya no está vigente. Escríbeme de nuevo lo que necesitas.' }
      if (ahora() > a.expira_ms) {
        tx.update(ref(id), { estado: 'vencida' })
        return { texto: 'Pasó mucho rato desde que lo preparé, así que no lo hice. Escríbeme de nuevo y lo armamos.' }
      }
      tx.update(ref(id), { estado: 'ejecutando', confirmada_ms: ahora() })
      return { accion: a }
    })
    if (!tomada.accion) return tomada.texto

    try {
      const resultado = await ejecutar(tomada.accion)
      await ref(id).update({ estado: 'hecha', resultado: String(resultado).slice(0, 1500), hecha_ms: ahora() })
      registro.log(`[acciones] ${tomada.accion.tipo} ${id}: hecha.`)
      return resultado
    } catch (error) {
      registro.error(`[acciones] ${tomada.accion.tipo} ${id} falló: ${error.message}`)
      await ref(id).update({ estado: 'fallida', error: String(error.message).slice(0, 300) }).catch(() => {})
      return 'No pude completarlo por un problema técnico. Inténtalo de nuevo en unos minutos o avisa a la administración.'
    }
  }

  async function cancelar(numero, id) {
    if (RE_ID_ACCION.test(String(id))) {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref(id))
        const a = snap.data()
        if (a && a.numero === String(numero) && a.estado === 'propuesta') tx.update(ref(id), { estado: 'cancelada' })
      })
    }
    return 'Ok, no hice nada. ¿Te ayudo con otra cosa?'
  }

  return { proponerReporte, proponerPago, proponerReserva, proponerCancelacion, proponerVisita, confirmar, cancelar }
}

module.exports = { crearAcciones, TIPOS, VIDA_PROPUESTA_MS, REPORTES_POR_DIA_POR_NUMERO }
