// POST /api/pagos — pago en línea del gasto común. Dos proveedores, el mismo flujo:
//
//   Mercado Pago (Checkout Pro): tarjetas, débito y saldo de Mercado Pago.
//   Khipu (API v3): transferencia bancaria simplificada, la forma en que más se paga el gasto
//                   común en Chile y la que menos comisión cobra.
//
// Caminos del endpoint:
//
//   { accion: 'crear', codigo, periodo, proveedor }   (el residente, desde su estado de cuenta)
//     Comprueba el código de la unidad y el cobro en Firestore, crea el pago en el proveedor por
//     el monto que dice Firestore (nunca el que mande el navegador) y devuelve el enlace. El
//     residente paga en el sitio del proveedor, no aquí. Sin `proveedor`, Mercado Pago (así lo
//     llamaba la app antes de que existiera Khipu).
//
//   ?evento=mp       (Mercado Pago, cuando cambia un pago)
//     Firma x-signature con la clave secreta del webhook; luego se consulta el pago a la API.
//
//   ?evento=khipu    (Khipu, cuando concilia un pago)
//     Firma x-khipu-signature (HMAC-SHA256 de "t.<cuerpo crudo>" con la llave secreta del
//     cobrador, en base64); luego se consulta el pago a la API. No se confía en lo que trae
//     el aviso.
//
// En los dos casos, si el pago está acreditado por el monto y la moneda exactos del cobro, el
// cobro queda Pagado. Idempotente: un aviso repetido no hace nada.
//
// El código de la unidad es una credencial: NO viaja al proveedor. La referencia externa es una
// huella aleatoria guardada en pagos_mp/{referencia} (la colección conserva el nombre que tenía
// cuando solo existía Mercado Pago; cada registro dice su `proveedor`).
//
// Mercado Pago cobra en la cuenta de CADA edificio: la administración la conecta por OAuth
// (mp-oauth.js) y sus tokens, cifrados, los guarda mp-conexiones.js. Edificia no recauda ese
// dinero. El aviso de Mercado Pago llega con ?cid=<edificio> para saber con qué token consultar
// el pago. Khipu, en cambio, sigue siendo UNA cuenta (la del cobrador de Edificia).
//
// Cada proveedor está apagado mientras falten sus claves (ver config.js): ese proveedor responde
// 503 y la app no muestra su botón (VITE_PAGOS_EN_LINEA). Y aun encendido, solo cobra en los
// edificios con condominios/{id}.pagos_en_linea == true: hay UNA cuenta por proveedor, y el
// dinero de un edificio no puede caer en ella sin que ese edificio lo haya acordado.

const crypto = require('crypto')
const { FieldValue } = require('firebase-admin/firestore')
const { consumirCupo } = require('./limites')
const { cabecerasCors } = require('./rutas-ia')
const { json } = require('./http')
const { hoyEnChile } = require('./textos')

const RE_CODIGO = /^[2-9A-HJKMNP-Z]{12}$/
const RE_PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/
const RE_PAGO_ID = /^[0-9]{1,20}$/
const RE_CONDOMINIO = /^[a-z0-9][a-z0-9-]{1,63}$/
const RE_PAGO_KHIPU = /^[a-z0-9]{6,40}$/i
const LLAMADAS_POR_HORA_POR_IP = 60
const TIMEOUT_MS = 10_000
const VENTANA_FIRMA_MS = 15 * 60_000 // una notificación más vieja que esto se rechaza (repetición)

const PROVEEDORES = Object.freeze({
  mercadopago: { nombre: 'Mercado Pago', enlace: /^https:\/\/([a-z0-9-]+\.)*mercadopago\.(cl|com)\// },
  khipu: { nombre: 'Khipu', enlace: /^https:\/\/([a-z0-9-]+\.)*khipu\.com\// },
})

const huellaIp = (ip) => crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16)

function etiquetaPeriodo(periodo) {
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
  const [a, m] = periodo.split('-').map(Number)
  return `${meses[m - 1]} ${a}`
}

// Qué proveedores tienen sus claves. El orden es el de preferencia cuando nadie elige (el
// conserje de WhatsApp): Mercado Pago primero, porque es el que ya estaba.
function proveedoresConfigurados(config) {
  const listos = []
  if (config.urlBot && config.mpClientId && config.mpClientSecret && config.mpTokenKey && config.mpWebhookSecret) listos.push('mercadopago')
  if (config.urlBot && config.khipuApiKey && config.khipuSecret) listos.push('khipu')
  return listos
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

// Firma de Khipu (notificaciones v3): x-khipu-signature = "t=<ms>,s=<base64>", donde s es
// HMAC-SHA256 con la llave secreta del cobrador sobre "<t>.<cuerpo crudo>". El cuerpo se firma
// tal como llegó: por eso se usa rawBody y nunca el JSON ya parseado.
function firmaKhipuValida({ firma, cuerpoCrudo, secreto, ahoraMs }) {
  if (!firma || !secreto || !cuerpoCrudo || cuerpoCrudo.length === 0) return false
  const partes = {}
  for (const trozo of String(firma).split(',')) {
    const i = trozo.indexOf('=')
    if (i > 0) partes[trozo.slice(0, i).trim()] = trozo.slice(i + 1).trim()
  }
  const t = partes.t
  const s = partes.s
  if (!t || !/^\d{10,16}$/.test(t) || !s || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return false
  const tMs = Number(t) < 1e12 ? Number(t) * 1000 : Number(t)
  if (Math.abs(ahoraMs - tMs) > VENTANA_FIRMA_MS) return false
  const esperado = crypto.createHmac('sha256', secreto)
    .update(Buffer.concat([Buffer.from(`${t}.`), Buffer.isBuffer(cuerpoCrudo) ? cuerpoCrudo : Buffer.from(String(cuerpoCrudo))]))
    .digest()
  const recibido = Buffer.from(s, 'base64')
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

// ¿Este pago de Khipu salda este cobro? Khipu da por pagado status 'done' con detalle 'normal'.
// 'marked-paid-by-receiver' (alguien lo marcó pagado en Khipu a mano) NO salda: esa plata no
// pasó por Khipu, y el cobro se registra pagado en Edificia, donde queda firmado.
function pagoKhipuSaldaCobro(pago, registro) {
  if (!pago || !registro) return { ok: false, motivo: 'sin datos' }
  if (pago.status !== 'done' || pago.status_detail !== 'normal') return { ok: false, motivo: `estado ${pago.status}/${pago.status_detail}` }
  if (pago.transaction_id !== registro.referencia) return { ok: false, motivo: 'otra referencia' }
  if (pago.currency !== 'CLP') return { ok: false, motivo: `moneda ${pago.currency}` }
  if (Math.round(Number(pago.amount)) !== registro.monto) return { ok: false, motivo: 'otro monto' }
  return { ok: true }
}

// El estado del pago en línea que ven la administración y el residente en el cobro
// (gastos_comunes/{id}.pago_en_linea.estado). Los proveedores tienen más estados; acá se
// reducen a tres:
//   pendiente  el pago existe pero todavía no se acredita
//   aprobado   acreditado
//   rechazado  rechazado o cancelado
//   devuelto    Mercado Pago: refunded (reembolso total)
//   contracargo Mercado Pago: charged_back (el titular desconoció el cargo)
// Un reembolso o contracargo de Mercado Pago reabre el cobro que ese pago había saldado (ver
// aplicar). Un reembolso PARCIAL deja el pago en approved: no reabre, queda anotado en pagos_mp.
function estadoPagoEnLinea(statusMp) {
  if (statusMp === 'approved') return 'aprobado'
  if (statusMp === 'refunded') return 'devuelto'
  if (statusMp === 'charged_back') return 'contracargo'
  if (statusMp === 'rejected' || statusMp === 'cancelled') return 'rechazado'
  if (['pending', 'in_process', 'in_mediation', 'authorized'].includes(statusMp)) return 'pendiente'
  return null
}

// ¿Este pago de Mercado Pago es la devolución (total) o el contracargo de lo que se cobró?
function pagoDevuelto(pago, registro) {
  if (!pago || !registro) return { ok: false, motivo: 'sin datos' }
  if (pago.status !== 'refunded' && pago.status !== 'charged_back') return { ok: false, motivo: `estado ${pago.status}` }
  if (pago.external_reference !== registro.referencia) return { ok: false, motivo: 'otra referencia' }
  if (pago.currency_id !== 'CLP') return { ok: false, motivo: `moneda ${pago.currency_id}` }
  return { ok: true }
}

function estadoPagoKhipu(pago) {
  if (!pago) return null
  if (pago.status === 'done' && pago.status_detail === 'normal') return 'aprobado'
  if (pago.status_detail === 'rejected-by-payer') return 'rechazado'
  if (pago.status === 'pending' || pago.status === 'verifying') return 'pendiente'
  return null
}

function crearPagos({ db, config, permitidos, conexiones, http = fetch, ahora = () => Date.now(), registro = console }) {
  const baseMp = String(config.mpApiBase || 'https://api.mercadopago.com').replace(/\/+$/, '')
  const baseKhipu = String(config.khipuApiBase || 'https://payment-api.khipu.com').replace(/\/+$/, '')
  const urlBot = String(config.urlBot || '').replace(/\/+$/, '')
  const urlApp = String(config.urlBase || '').replace(/\/+$/, '')
  // Sin el módulo de conexiones no hay con qué cobrar en Mercado Pago, aunque estén las variables.
  const listos = proveedoresConfigurados(config).filter((p) => p !== 'mercadopago' || Boolean(conexiones))

  async function llamar(url, { method = 'GET', cuerpo, cabeceras = {}, nombre }) {
    const abortador = new AbortController()
    const reloj = setTimeout(() => abortador.abort(), TIMEOUT_MS)
    try {
      const r = await http(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...cabeceras },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        signal: abortador.signal,
      })
      const datos = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(`${nombre} respondió ${r.status}`)
      return datos
    } finally {
      clearTimeout(reloj)
    }
  }

  // `token` es el access_token del EDIFICIO (su propia cuenta), nunca uno de Edificia.
  const mp = (ruta, { token, method, cuerpo, idempotencia } = {}) => llamar(`${baseMp}${ruta}`, {
    method,
    cuerpo,
    nombre: 'Mercado Pago',
    cabeceras: {
      Authorization: `Bearer ${token}`,
      ...(idempotencia ? { 'X-Idempotency-Key': idempotencia } : {}),
    },
  })

  const khipu = (ruta, { method, cuerpo } = {}) => llamar(`${baseKhipu}${ruta}`, {
    method,
    cuerpo,
    nombre: 'Khipu',
    cabeceras: { 'x-api-key': config.khipuApiKey },
  })

  // Lo mismo que pide la web, sin HTTP: [código, cuerpo]. Lo usa también el conserje de
  // WhatsApp, que ya sabe de qué unidad se trata (ver acciones.js). Sin proveedor, el primero
  // que esté configurado.
  async function prepararPago({ codigo, periodo, proveedor }) {
    const elegido = proveedor || listos[0]
    const r = await crear({ codigo, periodo, proveedor: elegido }, {})
    return [r.codigo, { ...r.cuerpo, proveedor: elegido }]
  }

  async function crear(cuerpo, cabeceras) {
    const { codigo, periodo } = cuerpo
    const proveedor = cuerpo.proveedor === undefined ? 'mercadopago' : cuerpo.proveedor
    if (typeof codigo !== 'string' || !RE_CODIGO.test(codigo) || typeof periodo !== 'string' || !RE_PERIODO.test(periodo)) {
      return json(400, { error: 'Datos inválidos' }, cabeceras)
    }
    if (typeof proveedor !== 'string' || !Object.hasOwn(PROVEEDORES, proveedor)) return json(400, { error: 'Medio de pago desconocido' }, cabeceras)
    if (!listos.includes(proveedor)) return json(503, { error: `El pago con ${PROVEEDORES[proveedor].nombre} no está disponible` }, cabeceras)

    const unidad = (await db.collection('cuentas_unidad').doc(codigo).get()).data()
    if (!unidad || unidad.activa !== true) return json(404, { error: 'No encontramos ese cobro' }, cabeceras)
    const cobroId = `${codigo}_${periodo}`
    const cobro = (await db.collection('gastos_comunes').doc(cobroId).get()).data()
    if (!cobro || cobro.condominio_id !== unidad.condominio_id) return json(404, { error: 'No encontramos ese cobro' }, cabeceras)
    if (cobro.estado === 'Pagado') return json(409, { error: 'Este cobro ya está pagado' }, cabeceras)
    if (cobro.estado === 'Comprobante enviado') return json(409, { error: 'Ya subiste un comprobante de este cobro: espera a que la administración lo revise' }, cabeceras)
    if (!Number.isInteger(cobro.monto) || cobro.monto <= 0) return json(422, { error: 'Este cobro no tiene un monto válido' }, cabeceras)

    const condominio = (await db.collection('condominios').doc(cobro.condominio_id).get()).data() || {}
    // Opt-in por edificio: el dinero entra a la cuenta del proveedor, así que solo se cobra a los
    // edificios que lo acordaron (condominios/{id}.pagos_en_linea == true).
    if (condominio.pagos_en_linea !== true) return json(403, { error: 'Este edificio todavía no recibe pagos en línea' }, cabeceras)

    // Mercado Pago cobra en la cuenta del edificio: sin cuenta conectada (o revocada) no hay cobro.
    let cuentaMp = null
    if (proveedor === 'mercadopago') {
      cuentaMp = await conexiones.tokenDe(cobro.condominio_id)
      if (!cuentaMp) return json(403, { error: 'Este edificio todavía no recibe pagos en línea' }, cabeceras)
    }

    // Una referencia nueva por intento: si el residente cierra la pestaña y vuelve, no se
    // reutiliza un pago de otro monto (por ejemplo, si la administración lo corrigió).
    const referencia = `${cobro.condominio_id}-${crypto.randomBytes(12).toString('hex')}`
    await db.collection('pagos_mp').doc(referencia).set({
      referencia,
      proveedor,
      cobro_id: cobroId,
      condominio_id: cobro.condominio_id,
      monto: cobro.monto,
      estado: 'creado',
      creado_en: FieldValue.serverTimestamp(),
    })

    const volver = (estado) => `${urlApp}/${cobro.condominio_id}/cuenta?pago=${estado}`
    const titulo = `Gasto común ${etiquetaPeriodo(periodo)} · ${String(cobro.unidad_etiqueta || '').slice(0, 80)}`
    let url
    if (proveedor === 'khipu') {
      const pago = await khipu('/v3/payments', {
        method: 'POST',
        cuerpo: {
          amount: cobro.monto,
          currency: 'CLP',
          subject: titulo,
          transaction_id: referencia,
          notify_url: `${urlBot}/api/pagos?evento=khipu`,
          notify_api_version: '3.0',
          // Khipu concilia la transferencia después: a la vuelta el pago todavía no está confirmado.
          return_url: volver('pendiente'),
          cancel_url: volver('error'),
        },
      })
      url = String(pago.payment_url || '')
      await db.collection('pagos_mp').doc(referencia).update({ pago_id: String(pago.payment_id || '') })
    } else {
      const preferencia = await mp('/checkout/preferences', {
        token: cuentaMp.accessToken,
        method: 'POST',
        idempotencia: referencia,
        cuerpo: {
          items: [{ id: periodo, title: titulo, quantity: 1, currency_id: 'CLP', unit_price: cobro.monto }],
          external_reference: referencia,
          notification_url: `${urlBot}/api/pagos?evento=mp&cid=${encodeURIComponent(cobro.condominio_id)}`,
          back_urls: { success: volver('ok'), pending: volver('pendiente'), failure: volver('error') },
          auto_return: 'approved',
          statement_descriptor: 'EDIFICIA',
        },
      })
      url = String(preferencia.init_point || '')
      await db.collection('pagos_mp').doc(referencia).update({ preferencia_id: String(preferencia.id || '') })
    }
    if (!PROVEEDORES[proveedor].enlace.test(url)) throw new Error(`${PROVEEDORES[proveedor].nombre} no devolvió un enlace de pago válido`)
    return json(200, { url, proveedor }, cabeceras)
  }

  // Aplica al cobro lo que dijo el proveedor. Una transacción: el registro del pago y el cobro
  // cambian juntos o no cambia nada.
  async function aplicar({ proveedor, pagoId, referencia, veredicto, estadoPago, extra = {}, cid, devolucion, reembolsoParcial = false }) {
    const refPago = db.collection('pagos_mp').doc(referencia)
    return db.runTransaction(async (tx) => {
      const reg = (await tx.get(refPago)).data()
      if (!reg) return 'sin_registro'
      // Un aviso de Khipu no puede saldar un pago creado con Mercado Pago, ni al revés. Los
      // registros anteriores a Khipu no tienen proveedor: eran todos de Mercado Pago.
      if ((reg.proveedor || 'mercadopago') !== proveedor) return 'otro_proveedor'
      // El aviso llegó por la cuenta de un edificio: el pago tiene que ser de ESE edificio.
      if (cid !== undefined && reg.condominio_id !== cid) return 'sin_registro'
      const refCobro = db.collection('gastos_comunes').doc(reg.cobro_id)
      const cobro = (await tx.get(refCobro)).data()
      if (reg.estado === 'devuelto') return 'ya_devuelto' // un aviso viejo no revive un pago devuelto

      const dev = devolucion ? devolucion(reg) : { ok: false }
      if (dev.ok) {
        tx.update(refPago, { ultimo_estado: String(estadoPago.crudo || ''), ultimo_pago_id: pagoId, ...extra })
        // Solo cuenta lo que ESTE pago había saldado: si la administración ya había registrado
        // otra forma de pago, o el cobro nunca se aplicó, no se toca nada.
        if (reg.estado !== 'aprobado' || reg.pago_id !== pagoId) return 'devolucion_sin_efecto'
        tx.update(refPago, { estado: 'devuelto', devuelto_en: FieldValue.serverTimestamp(), motivo_devolucion: String(estadoPago.crudo || '') })
        const salda = cobro && cobro.condominio_id === reg.condominio_id && cobro.estado === 'Pagado' &&
          cobro.pago_en_linea?.pago_id === pagoId && cobro.pago_en_linea?.estado === 'aprobado'
        if (!salda) return 'devuelto_cobro_ajeno'
        tx.update(refCobro, {
          estado: 'Pendiente',
          pagado_el: FieldValue.delete(),
          pago_en_linea: { proveedor, pago_id: pagoId, estado: estadoPago.reducido }, // devuelto | contracargo
          actualizado_en: FieldValue.serverTimestamp(),
          actualizado_por: proveedor,
        })
        return 'reabierto'
      }

      // Un reembolso parcial deja el pago en approved con transaction_amount_refunded > 0: no
      // reabre el cobro (sigue pagado por la mayor parte), pero alguien debe saberlo.
      if (reembolsoParcial) tx.update(refPago, { revisar: 'reembolso parcial: revisar si el cobro sigue saldado' })

      const v = veredicto(reg)
      if (!v.ok) {
        tx.update(refPago, { ultimo_estado: String(estadoPago.crudo || ''), ultimo_pago_id: pagoId, ...extra })
        // Pendiente o rechazado: queda a la vista en el cobro (nunca sobre uno ya Pagado).
        if (estadoPago.reducido && estadoPago.reducido !== 'aprobado' && cobro && cobro.estado !== 'Pagado' && cobro.condominio_id === reg.condominio_id) {
          tx.update(refCobro, { pago_en_linea: { proveedor, pago_id: pagoId, estado: estadoPago.reducido } })
        }
        return v.motivo
      }
      if (reg.estado === 'aprobado') return 'ya_aplicado'
      tx.update(refPago, { estado: 'aprobado', pago_id: pagoId, aprobado_en: FieldValue.serverTimestamp(), ...extra })
      // Si el cobro ya estaba pagado (por ejemplo, la administración registró una
      // transferencia), el pago queda anotado para devolverlo, sin pisar el cobro.
      if (!cobro || cobro.estado === 'Pagado' || cobro.monto !== reg.monto) {
        tx.update(refPago, { revisar: 'cobro ya pagado o con otro monto: revisar devolución' })
        return 'revisar'
      }
      tx.update(refCobro, {
        estado: 'Pagado',
        pagado_el: hoyEnChile(new Date(ahora())),
        pago_en_linea: { proveedor, pago_id: pagoId, estado: 'aprobado' },
        comprobante_url: FieldValue.delete(),
        comprobante_fecha: FieldValue.delete(),
        motivo_rechazo: FieldValue.delete(),
        actualizado_en: FieldValue.serverTimestamp(),
        actualizado_por: proveedor,
      })
      return 'pagado'
    })
  }

  async function notificacionMp(peticion) {
    const tipo = peticion.query.type || peticion.query.topic || peticion.body?.type
    const dataId = String(peticion.query['data.id'] || peticion.body?.data?.id || '')
    // Mercado Pago avisa de otras cosas (órdenes, reclamos): se acusan y no se tocan.
    if (tipo !== 'payment') return json(200, { ok: true, ignorado: true })
    if (!RE_PAGO_ID.test(dataId)) return json(400, { error: 'Notificación inválida' })
    if (!firmaValida({
      firma: peticion.get('x-signature'),
      requestId: peticion.get('x-request-id'),
      dataId,
      secreto: config.mpWebhookSecret,
      ahoraMs: ahora(),
    })) {
      registro.warn('[pagos] notificación de Mercado Pago con firma inválida: descartada')
      return json(401, { error: 'Firma inválida' })
    }

    const cid = String(peticion.query.cid || '')
    if (!RE_CONDOMINIO.test(cid)) return json(200, { ok: true, ignorado: true })
    const cuenta = await conexiones.tokenDe(cid)
    if (!cuenta) {
      // Cuenta desconectada o revocada: no hay con qué consultar el pago. Se acusa recibo (si no,
      // Mercado Pago reintenta por días) y queda en el registro.
      registro.warn(`[pagos] aviso para ${cid} sin cuenta de Mercado Pago conectada: ignorado`)
      return json(200, { ok: true, ignorado: true })
    }
    const pago = await mp(`/v1/payments/${dataId}`, { token: cuenta.accessToken })
    // El pago tiene que ser de la cuenta de ESTE edificio (collector_id), no de otra.
    if (cuenta.userId && pago.collector_id !== undefined && String(pago.collector_id) !== String(cuenta.userId)) {
      registro.warn(`[pagos] pago ${dataId}: otra cuenta cobradora: descartado`)
      return json(200, { ok: true, ignorado: true })
    }
    const referencia = String(pago.external_reference || '')
    if (!referencia) return json(200, { ok: true, ignorado: true })
    const resultado = await aplicar({
      proveedor: 'mercadopago',
      pagoId: dataId,
      referencia,
      cid,
      veredicto: (reg) => pagoSaldaCobro(pago, reg),
      devolucion: (reg) => pagoDevuelto(pago, reg),
      reembolsoParcial: pago.status === 'approved' && Number(pago.transaction_amount_refunded) > 0,
      estadoPago: { crudo: pago.status, reducido: estadoPagoEnLinea(pago.status) },
      extra: { ultimo_estado_mp: String(pago.status || '') },
    })
    registro.log(`[pagos] Mercado Pago ${dataId}: ${resultado}`)
    return json(200, { ok: true })
  }

  async function notificacionKhipu(peticion) {
    if (!firmaKhipuValida({
      firma: peticion.get('x-khipu-signature'),
      cuerpoCrudo: peticion.rawBody,
      secreto: config.khipuSecret,
      ahoraMs: ahora(),
    })) {
      registro.warn('[pagos] notificación de Khipu con firma inválida: descartada')
      return json(401, { error: 'Firma inválida' })
    }
    const pagoId = String(peticion.body?.payment_id || '')
    if (!RE_PAGO_KHIPU.test(pagoId)) return json(400, { error: 'Notificación inválida' })

    // Lo que vale es lo que responde la API, no lo que trae el aviso.
    const pago = await khipu(`/v3/payments/${encodeURIComponent(pagoId)}`)
    const referencia = String(pago.transaction_id || '')
    if (!referencia) return json(200, { ok: true, ignorado: true })
    const resultado = await aplicar({
      proveedor: 'khipu',
      pagoId,
      referencia,
      veredicto: (reg) => pagoKhipuSaldaCobro(pago, reg),
      estadoPago: { crudo: `${pago.status}/${pago.status_detail}`, reducido: estadoPagoKhipu(pago) },
    })
    registro.log(`[pagos] Khipu ${pagoId}: ${resultado}`)
    return json(200, { ok: true })
  }

  async function manejar(peticion) {
    if (peticion.query.evento === 'mp' || peticion.query.evento === 'khipu') {
      if (peticion.method !== 'POST') return json(405, { error: 'Método no permitido' })
      const proveedor = peticion.query.evento === 'mp' ? 'mercadopago' : 'khipu'
      if (!listos.includes(proveedor)) return json(503, { error: 'Configuración incompleta' })
      if (proveedor === 'mercadopago') return notificacionMp(peticion)
      return notificacionKhipu(peticion)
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
      const nombre = PROVEEDORES[cuerpo.proveedor]?.nombre || 'Mercado Pago'
      registro.error(`[pagos] no se pudo crear el pago: ${error.message}`)
      return json(502, { error: `No pudimos conectar con ${nombre}. Intenta de nuevo en unos minutos.` }, cabeceras)
    }
  }
  manejar.prepararPago = prepararPago
  manejar.proveedores = listos
  return manejar
}

module.exports = {
  crearPagos,
  estadoPagoEnLinea,
  estadoPagoKhipu,
  firmaValida,
  firmaKhipuValida,
  pagoDevuelto,
  pagoSaldaCobro,
  pagoKhipuSaldaCobro,
  proveedoresConfigurados,
  PROVEEDORES,
}
