// POST /api/pagos — pago en línea del gasto común con Mercado Pago (Checkout Pro).
//
// Dos caminos en el mismo endpoint:
//
//   { accion: 'crear', codigo, periodo }   (el residente, desde su estado de cuenta)
//     Comprueba el código de la unidad y el cobro en Firestore, crea una "preferencia" en
//     Mercado Pago por el monto que dice Firestore (nunca el que mande el navegador) y devuelve
//     el enlace de pago. El residente paga en el sitio de Mercado Pago, no aquí.
//
//   ?evento=mp                             (Mercado Pago, cuando cambia un pago)
//     Verifica la firma (x-signature) con la clave secreta del webhook, consulta el pago a la
//     API de Mercado Pago (no se confía en lo que trae la notificación) y, si está aprobado,
//     por el monto y la moneda exactos del cobro, lo marca Pagado. Idempotente.
//
// El código de la unidad es una credencial: NO viaja a Mercado Pago. La referencia externa es
// una huella aleatoria guardada en pagos_mp/{referencia}, que apunta al cobro.
//
// Apagado mientras falten MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET o URL_BOT: el endpoint responde
// 503 y la app no muestra el botón (VITE_PAGOS_EN_LINEA). Y aun encendido, solo cobra en los
// edificios con condominios/{id}.pagos_en_linea == true: hay UNA cuenta de Mercado Pago, y
// el dinero de un edificio no puede caer en ella sin que ese edificio lo haya acordado.

const crypto = require('crypto')
const { FieldValue } = require('firebase-admin/firestore')
const { consumirCupo } = require('./limites')
const { cabecerasCors } = require('./rutas-ia')
const { json } = require('./http')
const { hoyEnChile } = require('./textos')

const RE_CODIGO = /^[2-9A-HJKMNP-Z]{12}$/
const RE_PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/
const RE_PAGO_ID = /^[0-9]{1,20}$/
const LLAMADAS_POR_HORA_POR_IP = 60
const TIMEOUT_MS = 10_000
const VENTANA_FIRMA_MS = 15 * 60_000 // una notificación más vieja que esto se rechaza (repetición)

const huellaIp = (ip) => crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16)

function etiquetaPeriodo(periodo) {
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
  const [a, m] = periodo.split('-').map(Number)
  return `${meses[m - 1]} ${a}`
}

// Firma de Mercado Pago: x-signature = "ts=<ms>,v1=<hex>", donde v1 es HMAC-SHA256 con la clave
// secreta del webhook sobre "id:<data.id>;request-id:<x-request-id>;ts:<ts>;".
function firmaValida({ firma, requestId, dataId, secreto, ahoraMs }) {
  if (!firma || !secreto || !dataId) return false
  const partes = Object.fromEntries(String(firma).split(',').map((p) => p.trim().split('=').map((x) => x.trim())))
  const ts = partes.ts
  const v1 = partes.v1
  if (!ts || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) return false
  const tsMs = Number(ts) < 1e12 ? Number(ts) * 1000 : Number(ts)
  if (!Number.isFinite(tsMs) || Math.abs(ahoraMs - tsMs) > VENTANA_FIRMA_MS) return false
  let manifiesto = `id:${String(dataId).toLowerCase()};`
  if (requestId) manifiesto += `request-id:${requestId};`
  manifiesto += `ts:${ts};`
  const esperado = crypto.createHmac('sha256', secreto).update(manifiesto).digest()
  const recibido = Buffer.from(v1, 'hex')
  return recibido.length === esperado.length && crypto.timingSafeEqual(recibido, esperado)
}

// ¿Este pago de Mercado Pago salda este cobro? Pura: sin red ni base de datos.
function pagoSaldaCobro(pago, registro) {
  if (!pago || !registro) return { ok: false, motivo: 'sin datos' }
  if (pago.status !== 'approved') return { ok: false, motivo: `estado ${pago.status}` }
  if (pago.external_reference !== registro.referencia) return { ok: false, motivo: 'otra referencia' }
  if (pago.currency_id !== 'CLP') return { ok: false, motivo: `moneda ${pago.currency_id}` }
  if (Math.round(Number(pago.transaction_amount)) !== registro.monto) return { ok: false, motivo: 'otro monto' }
  return { ok: true }
}

// El estado del pago en línea que ven la administración y el residente en el cobro
// (gastos_comunes/{id}.pago_en_linea.estado). Mercado Pago tiene más estados; acá se reducen a tres:
//   pendiente  el pago existe pero todavía no se acredita (pending, in_process, in_mediation, authorized)
//   aprobado   acreditado
//   rechazado  rejected o cancelled
// Una devolución o un contracargo (refunded, charged_back) NO se refleja solo: un cobro Pagado no
// se reabre sin que una persona lo decida. Queda anotado en pagos_mp para revisarlo.
function estadoPagoEnLinea(statusMp) {
  if (statusMp === 'approved') return 'aprobado'
  if (statusMp === 'rejected' || statusMp === 'cancelled') return 'rechazado'
  if (['pending', 'in_process', 'in_mediation', 'authorized'].includes(statusMp)) return 'pendiente'
  return null
}

function crearPagos({ db, config, permitidos, http = fetch, ahora = () => Date.now(), registro = console }) {
  const base = String(config.mpApiBase || 'https://api.mercadopago.com').replace(/\/+$/, '')
  const urlBot = String(config.urlBot || '').replace(/\/+$/, '')
  const urlApp = String(config.urlBase || '').replace(/\/+$/, '')

  async function mp(ruta, { method = 'GET', cuerpo, idempotencia } = {}) {
    const abortador = new AbortController()
    const reloj = setTimeout(() => abortador.abort(), TIMEOUT_MS)
    try {
      const r = await http(`${base}${ruta}`, {
        method,
        headers: {
          Authorization: `Bearer ${config.mpAccessToken}`,
          'Content-Type': 'application/json',
          ...(idempotencia ? { 'X-Idempotency-Key': idempotencia } : {}),
        },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        signal: abortador.signal,
      })
      const datos = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(`Mercado Pago respondió ${r.status}`)
      return datos
    } finally {
      clearTimeout(reloj)
    }
  }

  // Lo mismo que pide la web, sin HTTP: [código, cuerpo]. Lo usa también el conserje de
  // WhatsApp, que ya sabe de qué unidad se trata (ver acciones.js).
  async function prepararPago({ codigo, periodo }) {
    const r = await crear({ codigo, periodo }, {})
    return [r.codigo, r.cuerpo]
  }

  async function crear(cuerpo, cabeceras) {
    const { codigo, periodo } = cuerpo
    if (typeof codigo !== 'string' || !RE_CODIGO.test(codigo) || typeof periodo !== 'string' || !RE_PERIODO.test(periodo)) {
      return json(400, { error: 'Datos inválidos' }, cabeceras)
    }
    const unidad = (await db.collection('cuentas_unidad').doc(codigo).get()).data()
    if (!unidad || unidad.activa !== true) return json(404, { error: 'No encontramos ese cobro' }, cabeceras)
    const cobroId = `${codigo}_${periodo}`
    const cobro = (await db.collection('gastos_comunes').doc(cobroId).get()).data()
    if (!cobro || cobro.condominio_id !== unidad.condominio_id) return json(404, { error: 'No encontramos ese cobro' }, cabeceras)
    if (cobro.estado === 'Pagado') return json(409, { error: 'Este cobro ya está pagado' }, cabeceras)
    if (cobro.estado === 'Comprobante enviado') return json(409, { error: 'Ya subiste un comprobante de este cobro: espera a que la administración lo revise' }, cabeceras)
    if (!Number.isInteger(cobro.monto) || cobro.monto <= 0) return json(422, { error: 'Este cobro no tiene un monto válido' }, cabeceras)

    const condominio = (await db.collection('condominios').doc(cobro.condominio_id).get()).data() || {}
    // Opt-in por edificio: el dinero entra a la cuenta de Mercado Pago de MP_ACCESS_TOKEN, así que
    // solo se cobra a los edificios que lo acordaron (condominios/{id}.pagos_en_linea == true).
    if (condominio.pagos_en_linea !== true) return json(403, { error: 'Este edificio todavía no recibe pagos en línea' }, cabeceras)

    // Una referencia nueva por intento: si el residente cierra la pestaña y vuelve, no se
    // reutiliza una preferencia de otro monto (por ejemplo, si la administración lo corrigió).
    const referencia = `${cobro.condominio_id}-${crypto.randomBytes(12).toString('hex')}`
    await db.collection('pagos_mp').doc(referencia).set({
      referencia,
      cobro_id: cobroId,
      condominio_id: cobro.condominio_id,
      monto: cobro.monto,
      estado: 'creado',
      creado_en: FieldValue.serverTimestamp(),
    })

    const volver = (estado) => `${urlApp}/${cobro.condominio_id}/cuenta?pago=${estado}`
    const preferencia = await mp('/checkout/preferences', {
      method: 'POST',
      idempotencia: referencia,
      cuerpo: {
        items: [{
          id: periodo,
          title: `Gasto común ${etiquetaPeriodo(periodo)} · ${String(cobro.unidad_etiqueta || '').slice(0, 80)}`,
          quantity: 1,
          currency_id: 'CLP',
          unit_price: cobro.monto,
        }],
        external_reference: referencia,
        notification_url: `${urlBot}/api/pagos?evento=mp`,
        back_urls: { success: volver('ok'), pending: volver('pendiente'), failure: volver('error') },
        auto_return: 'approved',
        statement_descriptor: 'EDIFICIA',
      },
    })
    if (!preferencia.init_point) throw new Error('Mercado Pago no devolvió el enlace de pago')
    await db.collection('pagos_mp').doc(referencia).update({ preferencia_id: String(preferencia.id || '') })
    return json(200, { url: preferencia.init_point }, cabeceras)
  }

  async function notificacion(peticion) {
    const tipo = peticion.query.type || peticion.query.topic || peticion.body?.type
    const dataId = String(peticion.query['data.id'] || peticion.body?.data?.id || '')
    // Mercado Pago avisa de otras cosas (órdenes, contracargos): se acusan y no se tocan.
    if (tipo !== 'payment') return json(200, { ok: true, ignorado: true })
    if (!RE_PAGO_ID.test(dataId)) return json(400, { error: 'Notificación inválida' })
    if (!firmaValida({
      firma: peticion.get('x-signature'),
      requestId: peticion.get('x-request-id'),
      dataId,
      secreto: config.mpWebhookSecret,
      ahoraMs: ahora(),
    })) {
      registro.warn('[pagos] notificación con firma inválida: descartada')
      return json(401, { error: 'Firma inválida' })
    }

    const pago = await mp(`/v1/payments/${dataId}`)
    const referencia = String(pago.external_reference || '')
    if (!referencia) return json(200, { ok: true, ignorado: true })
    const refPago = db.collection('pagos_mp').doc(referencia)

    const resultado = await db.runTransaction(async (tx) => {
      const snap = await tx.get(refPago)
      const reg = snap.data()
      if (!reg) return 'sin_registro'
      const refCobro = db.collection('gastos_comunes').doc(reg.cobro_id)
      const cobro = (await tx.get(refCobro)).data()
      const veredicto = pagoSaldaCobro(pago, reg)
      if (!veredicto.ok) {
        tx.update(refPago, { ultimo_estado_mp: String(pago.status || ''), ultimo_pago_id: dataId })
        // Pendiente o rechazado: queda a la vista en el cobro (nunca sobre uno ya Pagado).
        const estadoPago = estadoPagoEnLinea(pago.status)
        if (estadoPago && estadoPago !== 'aprobado' && cobro && cobro.estado !== 'Pagado' && cobro.condominio_id === reg.condominio_id) {
          tx.update(refCobro, { pago_en_linea: { proveedor: 'mercadopago', pago_id: dataId, estado: estadoPago } })
        }
        return veredicto.motivo
      }
      if (reg.estado === 'aprobado') return 'ya_aplicado'
      tx.update(refPago, { estado: 'aprobado', pago_id: dataId, aprobado_en: FieldValue.serverTimestamp() })
      // Si el cobro ya estaba pagado (por ejemplo, la administración registró una
      // transferencia), el pago queda anotado para devolverlo, sin pisar el cobro.
      if (!cobro || cobro.estado === 'Pagado' || cobro.monto !== reg.monto) {
        tx.update(refPago, { revisar: 'cobro ya pagado o con otro monto: revisar devolución' })
        return 'revisar'
      }
      tx.update(refCobro, {
        estado: 'Pagado',
        pagado_el: hoyEnChile(new Date(ahora())),
        pago_en_linea: { proveedor: 'mercadopago', pago_id: dataId, estado: 'aprobado' },
        comprobante_url: FieldValue.delete(),
        comprobante_fecha: FieldValue.delete(),
        motivo_rechazo: FieldValue.delete(),
        actualizado_en: FieldValue.serverTimestamp(),
        actualizado_por: 'mercadopago',
      })
      return 'pagado'
    })
    registro.log(`[pagos] pago ${dataId}: ${resultado}`)
    return json(200, { ok: true })
  }

  async function manejar(peticion) {
    if (peticion.query.evento === 'mp') {
      if (peticion.method !== 'POST') return json(405, { error: 'Método no permitido' })
      return notificacion(peticion)
    }

    const cabeceras = cabecerasCors(peticion.get('origin'), permitidos)
    if (peticion.method === 'OPTIONS') return json(204, '', cabeceras)
    if (peticion.method !== 'POST') return json(405, { error: 'Método no permitido' }, cabeceras)
    const cuerpo = peticion.body
    if (!cuerpo || typeof cuerpo !== 'object' || cuerpo.accion !== 'crear') return json(400, { error: 'Acción desconocida' }, cabeceras)
    const cupo = await consumirCupo(db, `pagos_ip_${huellaIp(peticion.ip)}`, LLAMADAS_POR_HORA_POR_IP, 3600, ahora())
    if (!cupo.permitido) return json(429, { error: 'Demasiados intentos. Prueba más tarde.' }, cabeceras)
    try {
      return await crear(cuerpo, cabeceras)
    } catch (error) {
      registro.error(`[pagos] no se pudo crear el pago: ${error.message}`)
      return json(502, { error: 'No pudimos conectar con Mercado Pago. Intenta de nuevo en unos minutos.' }, cabeceras)
    }
  }
  manejar.prepararPago = prepararPago
  return manejar
}

module.exports = { crearPagos, estadoPagoEnLinea, firmaValida, pagoSaldaCobro }
