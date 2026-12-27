const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { crearPagos, estadoPagoEnLinea, firmaValida, pagoSaldaCobro } = require('../src/pagos')
const { iniciarDb, limpiar, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('pagos')
const AHORA = Date.parse('2026-12-26T15:00:00Z')
const SECRETO = 'secreto-webhook'
const COD = 'K7M2XQ9P4R3T'
const config = { mpWebhookSecret: SECRETO, mpClientId: 'app', mpClientSecret: 'sec', mpTokenKey: 'k', urlBot: 'https://bot.example', urlBase: 'https://edificia.web.app', mpApiBase: 'https://mp.falso' }
const permitidos = ['https://edificia.web.app']
// Cada edificio cobra en SU cuenta: el módulo de conexiones entrega el token de ese edificio
// (aquí uno falso; su cifrado y renovación se prueban en mp-conexiones.test.js).
const conexiones = { tokenDe: async (cid) => (cid === 'alerces' ? { accessToken: 'TOKEN-alerces', userId: '9001' } : null) }

// Mercado Pago falso: anota lo que se le pide y responde lo que diga `pagos`.
function mpFalso() {
  const llamadas = []
  const pagos = {}
  const http = async (url, init = {}) => {
    llamadas.push({ url, init, cuerpo: init.body ? JSON.parse(init.body) : null })
    const ok = (datos) => ({ ok: true, status: 200, json: async () => datos })
    if (url.endsWith('/checkout/preferences')) return ok({ id: 'pref-1', init_point: 'https://www.mercadopago.cl/checkout/v1/redirect?pref_id=pref-1' })
    const m = /\/v1\/payments\/(\d+)$/.exec(url)
    if (m && pagos[m[1]]) return ok(pagos[m[1]])
    return { ok: false, status: 404, json: async () => ({}) }
  }
  return { http, llamadas, pagos }
}

function firmar(dataId, requestId = 'req-1', ts = AHORA) {
  const v1 = crypto.createHmac('sha256', SECRETO).update(`id:${dataId};request-id:${requestId};ts:${ts};`).digest('hex')
  return `ts=${ts},v1=${v1}`
}
const peticion = ({ method = 'POST', body, query = {}, cabeceras = {} }) => ({
  method, body, query, ip: '1.2.3.4',
  get: (h) => ({ origin: 'https://edificia.web.app', ...cabeceras })[h.toLowerCase()],
})
const montar = (mp = mpFalso()) => ({ mp, manejar: crearPagos({ db, config, permitidos, conexiones, http: mp.http, ahora: () => AHORA, registro: silencio }) })

beforeEach(async () => {
  await limpiar(projectId)
  await db.doc('condominios/alerces').set({ nombre: 'Los Alerces', pagos_en_linea: true })
  await db.doc(`cuentas_unidad/${COD}`).set({ condominio_id: 'alerces', activa: true, etiqueta: 'Torre A · 101' })
  await db.doc(`gastos_comunes/${COD}_2026-12`).set({ condominio_id: 'alerces', codigo_unidad: COD, periodo: '2026-12', unidad_etiqueta: 'Torre A · 101', concepto: 'Gasto común', monto: 41500, vencimiento: '2027-01-10', estado: 'Pendiente' })
})

describe('pagos: funciones puras', () => {
  it('valida la firma de Mercado Pago y rechaza otra, una vieja o sin datos', () => {
    assert.equal(firmaValida({ firma: firmar('123'), requestId: 'req-1', dataId: '123', secreto: SECRETO, ahoraMs: AHORA }), true)
    assert.equal(firmaValida({ firma: firmar('123'), requestId: 'req-1', dataId: '124', secreto: SECRETO, ahoraMs: AHORA }), false)
    assert.equal(firmaValida({ firma: firmar('123'), requestId: 'req-1', dataId: '123', secreto: 'otro', ahoraMs: AHORA }), false)
    assert.equal(firmaValida({ firma: firmar('123', 'req-1', AHORA - 3_600_000), requestId: 'req-1', dataId: '123', secreto: SECRETO, ahoraMs: AHORA }), false)
    assert.equal(firmaValida({ firma: 'basura', requestId: 'req-1', dataId: '123', secreto: SECRETO, ahoraMs: AHORA }), false)
    assert.equal(firmaValida({ firma: firmar('123'), requestId: 'req-1', dataId: '123', secreto: undefined, ahoraMs: AHORA }), false)
  })

  it('un pago salda el cobro solo si está aprobado, por el monto, en CLP y con su referencia', () => {
    const reg = { referencia: 'r', monto: 41500 }
    const pago = (extra) => ({ status: 'approved', external_reference: 'r', currency_id: 'CLP', transaction_amount: 41500, ...extra })
    assert.equal(pagoSaldaCobro(pago(), reg).ok, true)
    assert.equal(pagoSaldaCobro(pago({ status: 'pending' }), reg).ok, false)
    assert.equal(pagoSaldaCobro(pago({ transaction_amount: 100 }), reg).ok, false)
    assert.equal(pagoSaldaCobro(pago({ currency_id: 'USD' }), reg).ok, false)
    assert.equal(pagoSaldaCobro(pago({ external_reference: 'otra' }), reg).ok, false)
  })
})

describe('pagos: crear el enlace', () => {
  it('crea la preferencia con el monto de Firestore y sin el código de la unidad', async () => {
    const { mp, manejar } = montar()
    const r = await manejar(peticion({ body: { accion: 'crear', codigo: COD, periodo: '2026-12', monto: 1 } }))
    assert.equal(r.codigo, 200)
    assert.match(r.cuerpo.url, /^https:\/\/www\.mercadopago\.cl\//)
    const pref = mp.llamadas[0].cuerpo
    assert.equal(pref.items[0].unit_price, 41500)
    assert.equal(pref.items[0].currency_id, 'CLP')
    assert.equal(pref.notification_url, 'https://bot.example/api/pagos?evento=mp&cid=alerces')
    assert.ok(!JSON.stringify(pref).includes(COD), 'el código no viaja a Mercado Pago')
    assert.equal(mp.llamadas[0].init.headers.Authorization, 'Bearer TOKEN-alerces', 'se cobra con el token del edificio')
    const regs = await db.collection('pagos_mp').get()
    assert.equal(regs.size, 1)
    assert.equal(regs.docs[0].data().cobro_id, `${COD}_2026-12`)
  })

  it('solo cobra en edificios que activaron el pago en línea', async () => {
    const { mp, manejar } = montar()
    await db.doc('condominios/alerces').set({ nombre: 'Los Alerces' })
    assert.equal((await manejar(peticion({ body: { accion: 'crear', codigo: COD, periodo: '2026-12' } }))).codigo, 403)
    assert.equal(mp.llamadas.length, 0)
  })

  it('no cobra si el edificio no tiene su cuenta de Mercado Pago conectada (o está revocada)', async () => {
    const mp = mpFalso()
    const manejar = crearPagos({ db, config, permitidos, conexiones: { tokenDe: async () => null }, http: mp.http, ahora: () => AHORA, registro: silencio })
    assert.equal((await manejar(peticion({ body: { accion: 'crear', codigo: COD, periodo: '2026-12' } }))).codigo, 403)
    assert.equal(mp.llamadas.length, 0)
    assert.equal((await db.collection('pagos_mp').get()).size, 0, 'no deja registros de pagos que no se pueden cobrar')
  })

  it('no crea pagos para códigos ajenos, cobros pagados o en revisión', async () => {
    const { mp, manejar } = montar()
    assert.equal((await manejar(peticion({ body: { accion: 'crear', codigo: 'Z9Y8X7W6V5U4', periodo: '2026-12' } }))).codigo, 404)
    await db.doc(`gastos_comunes/${COD}_2026-12`).update({ estado: 'Comprobante enviado' })
    assert.equal((await manejar(peticion({ body: { accion: 'crear', codigo: COD, periodo: '2026-12' } }))).codigo, 409)
    await db.doc(`gastos_comunes/${COD}_2026-12`).update({ estado: 'Pagado' })
    assert.equal((await manejar(peticion({ body: { accion: 'crear', codigo: COD, periodo: '2026-12' } }))).codigo, 409)
    assert.equal((await manejar(peticion({ body: { accion: 'crear', codigo: 'malo', periodo: '2026-12' } }))).codigo, 400)
    assert.equal(mp.llamadas.length, 0)
  })
})

describe('pagos: notificación de Mercado Pago', () => {
  async function prepararPago(manejar, mp, extra = {}) {
    await manejar(peticion({ body: { accion: 'crear', codigo: COD, periodo: '2026-12' } }))
    const ref = mp.llamadas[0].cuerpo.external_reference
    mp.pagos['555'] = { status: 'approved', external_reference: ref, currency_id: 'CLP', transaction_amount: 41500, ...extra }
    return ref
  }
  const avisar = (manejar, firma = firmar('555')) =>
    manejar(peticion({ query: { evento: 'mp', cid: 'alerces', type: 'payment', 'data.id': '555' }, body: { type: 'payment', data: { id: '555' } }, cabeceras: { 'x-signature': firma, 'x-request-id': 'req-1' } }))

  it('marca el cobro pagado una sola vez', async () => {
    const { mp, manejar } = montar()
    await prepararPago(manejar, mp)
    assert.equal((await avisar(manejar)).codigo, 200)
    const cobro = (await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data()
    assert.equal(cobro.estado, 'Pagado')
    assert.equal(cobro.pagado_el, '2026-12-26')
    assert.deepEqual(cobro.pago_en_linea, { proveedor: 'mercadopago', pago_id: '555', estado: 'aprobado' })
    assert.equal((await avisar(manejar)).codigo, 200, 'repetir no rompe nada')
  })

  it('rechaza una firma falsa y no toca el cobro', async () => {
    const { mp, manejar } = montar()
    await prepararPago(manejar, mp)
    assert.equal((await avisar(manejar, 'ts=1,v1=' + 'a'.repeat(64))).codigo, 401)
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pendiente')
  })

  it('no paga con un monto distinto ni con un pago pendiente', async () => {
    const { mp, manejar } = montar()
    await prepararPago(manejar, mp, { transaction_amount: 100 })
    await avisar(manejar)
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pendiente')
    mp.pagos['555'].transaction_amount = 41500
    mp.pagos['555'].status = 'pending'
    await avisar(manejar)
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pendiente')
  })

  it('si el cobro ya estaba pagado por otro medio, no lo pisa y deja el pago para revisar', async () => {
    const { mp, manejar } = montar()
    const ref = await prepararPago(manejar, mp)
    await db.doc(`gastos_comunes/${COD}_2026-12`).update({ estado: 'Pagado', pagado_el: '2026-12-20' })
    await avisar(manejar)
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().pagado_el, '2026-12-20')
    assert.match((await db.doc(`pagos_mp/${ref}`).get()).data().revisar, /devolución/)
  })

  it('refleja en el cobro un pago pendiente y luego uno rechazado, sin pagarlo', async () => {
    const { mp, manejar } = montar()
    await prepararPago(manejar, mp, { status: 'in_process' })
    await avisar(manejar)
    let cobro = (await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data()
    assert.equal(cobro.estado, 'Pendiente')
    assert.deepEqual(cobro.pago_en_linea, { proveedor: 'mercadopago', pago_id: '555', estado: 'pendiente' })
    mp.pagos['555'].status = 'rejected'
    await avisar(manejar)
    cobro = (await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data()
    assert.equal(cobro.estado, 'Pendiente')
    assert.equal(cobro.pago_en_linea.estado, 'rechazado')
  })

  it('un aviso de rechazo tardío no toca un cobro que ya se pagó', async () => {
    const { mp, manejar } = montar()
    await prepararPago(manejar, mp, { status: 'rejected' })
    await db.doc(`gastos_comunes/${COD}_2026-12`).update({ estado: 'Pagado', pagado_el: '2026-12-20' })
    await avisar(manejar)
    const cobro = (await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data()
    assert.equal(cobro.estado, 'Pagado')
    assert.equal(cobro.pago_en_linea, undefined)
  })

  it('una devolución total reabre el cobro que el pago había saldado, y un aviso repetido no lo vuelve a tocar', async () => {
    const { mp, manejar } = montar()
    const ref = await prepararPago(manejar, mp)
    await avisar(manejar)
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pagado')
    mp.pagos['555'].status = 'refunded'
    assert.equal((await avisar(manejar)).codigo, 200)
    const cobro = (await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data()
    assert.equal(cobro.estado, 'Pendiente')
    assert.equal(cobro.pagado_el, undefined)
    assert.deepEqual(cobro.pago_en_linea, { proveedor: 'mercadopago', pago_id: '555', estado: 'devuelto' })
    const reg = (await db.doc(`pagos_mp/${ref}`).get()).data()
    assert.equal(reg.estado, 'devuelto')
    // Un aviso viejo de "aprobado" no vuelve a pagar un cobro devuelto.
    mp.pagos['555'].status = 'approved'
    await avisar(manejar)
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pendiente')
  })

  it('un contracargo reabre el cobro y queda marcado como contracargo', async () => {
    const { mp, manejar } = montar()
    await prepararPago(manejar, mp)
    await avisar(manejar)
    mp.pagos['555'].status = 'charged_back'
    await avisar(manejar)
    const cobro = (await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data()
    assert.equal(cobro.estado, 'Pendiente')
    assert.equal(cobro.pago_en_linea.estado, 'contracargo')
  })

  it('una devolución no toca un cobro que se pagó por otro medio ni uno que este pago nunca saldó', async () => {
    const { mp, manejar } = montar()
    await prepararPago(manejar, mp, { status: 'refunded' })
    await db.doc(`gastos_comunes/${COD}_2026-12`).update({ estado: 'Pagado', pagado_el: '2026-12-20' })
    await avisar(manejar)
    const cobro = (await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data()
    assert.equal(cobro.estado, 'Pagado')
    assert.equal(cobro.pagado_el, '2026-12-20')
    assert.equal(cobro.pago_en_linea, undefined)
  })

  it('un reembolso parcial no reabre el cobro pero queda anotado para revisar', async () => {
    const { mp, manejar } = montar()
    const ref = await prepararPago(manejar, mp)
    await avisar(manejar)
    mp.pagos['555'].transaction_amount_refunded = 5000
    await avisar(manejar)
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pagado')
    assert.match((await db.doc(`pagos_mp/${ref}`).get()).data().revisar, /parcial/)
  })

  it('descarta un aviso de otro edificio o de una cuenta cobradora distinta', async () => {
    const { mp, manejar } = montar()
    await prepararPago(manejar, mp, { collector_id: 7777 })
    await avisar(manejar)
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pendiente', 'otra cuenta cobradora')
    mp.pagos['555'].collector_id = 9001
    const r = await manejar(peticion({ query: { evento: 'mp', cid: 'otro-edificio', type: 'payment', 'data.id': '555' }, body: { type: 'payment', data: { id: '555' } }, cabeceras: { 'x-signature': firmar('555'), 'x-request-id': 'req-1' } }))
    assert.equal(r.cuerpo.ignorado, true, 'sin cuenta conectada para ese edificio')
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pendiente')
  })

  it('reduce los estados de Mercado Pago a los que ve la gente', () => {
    assert.equal(estadoPagoEnLinea('approved'), 'aprobado')
    for (const e of ['rejected', 'cancelled']) assert.equal(estadoPagoEnLinea(e), 'rechazado')
    for (const e of ['pending', 'in_process', 'in_mediation', 'authorized']) assert.equal(estadoPagoEnLinea(e), 'pendiente')
    assert.equal(estadoPagoEnLinea('refunded'), 'devuelto')
    assert.equal(estadoPagoEnLinea('charged_back'), 'contracargo')
    for (const e of [undefined, 'raro']) assert.equal(estadoPagoEnLinea(e), null)
  })

  it('ignora otros tipos de aviso', async () => {
    const { manejar } = montar()
    const r = await manejar(peticion({ query: { evento: 'mp', type: 'merchant_order' }, body: {} }))
    assert.equal(r.cuerpo.ignorado, true)
  })
})
