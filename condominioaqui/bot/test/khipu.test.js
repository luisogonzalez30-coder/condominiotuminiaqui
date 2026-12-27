// Khipu como segundo medio de pago: el mismo flujo de Mercado Pago (ver pagos.test.js), con la
// firma de Khipu (x-khipu-signature sobre el cuerpo crudo) y sus estados.
const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { crearPagos, estadoPagoKhipu, firmaKhipuValida, pagoKhipuSaldaCobro, proveedoresConfigurados } = require('../src/pagos')
const { iniciarDb, limpiar, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('khipu')
const AHORA = Date.parse('2026-12-27T15:00:00Z')
const SECRETO = 'llave-secreta-cobrador'
const COD = 'K7M2XQ9P4R3T'
const soloKhipu = { khipuApiKey: 'kp-api', khipuSecret: SECRETO, khipuApiBase: 'https://khipu.falso', urlBot: 'https://bot.example', urlBase: 'https://edificia.web.app' }
const ambos = { ...soloKhipu, mpClientId: 'app', mpClientSecret: 'sec', mpTokenKey: 'k', mpWebhookSecret: 'x', mpApiBase: 'https://mp.falso' }
// Mercado Pago cobra con el token de la cuenta de cada edificio: aquí, una cuenta falsa conectada.
const conexiones = { tokenDe: async () => ({ accessToken: 'TOKEN-EDIFICIO', userId: '9001' }) }
const permitidos = ['https://edificia.web.app']

// Khipu falso: anota lo que se le pide y responde lo que diga `pagos`.
function khipuFalso() {
  const llamadas = []
  const pagos = {}
  const http = async (url, init = {}) => {
    llamadas.push({ url, init, cuerpo: init.body ? JSON.parse(init.body) : null })
    const ok = (datos) => ({ ok: true, status: 200, json: async () => datos })
    if (url === 'https://khipu.falso/v3/payments' && init.method === 'POST') {
      return ok({ payment_id: 'gqzdy6chjne9', payment_url: 'https://khipu.com/payment/info/gqzdy6chjne9' })
    }
    const m = /\/v3\/payments\/([a-z0-9]+)$/.exec(url)
    if (m && pagos[m[1]]) return ok(pagos[m[1]])
    if (url.endsWith('/checkout/preferences')) return ok({ id: 'pref-1', init_point: 'https://www.mercadopago.cl/checkout/v1/redirect?pref_id=pref-1' })
    return { ok: false, status: 404, json: async () => ({}) }
  }
  return { http, llamadas, pagos }
}

function firmarKhipu(crudo, t = AHORA, secreto = SECRETO) {
  const s = crypto.createHmac('sha256', secreto).update(`${t}.${crudo}`).digest('base64')
  return `t=${t},s=${s}`
}

const crearPeticion = (body) => ({
  method: 'POST', body, query: {}, ip: '1.2.3.4', rawBody: Buffer.from(JSON.stringify(body)),
  get: (h) => ({ origin: 'https://edificia.web.app' })[h.toLowerCase()],
})

function aviso({ paymentId = 'gqzdy6chjne9', firma, crudo } = {}) {
  const texto = crudo ?? JSON.stringify({ payment_id: paymentId, amount: '41500.0000', currency: 'CLP', notification_token: 'tok' })
  return {
    method: 'POST', query: { evento: 'khipu' }, ip: '5.6.7.8', rawBody: Buffer.from(texto),
    body: (() => { try { return JSON.parse(texto) } catch { return undefined } })(),
    get: (h) => ({ 'x-khipu-signature': firma ?? firmarKhipu(texto), 'content-type': 'application/json' })[h.toLowerCase()],
  }
}

const montar = (config = soloKhipu, kp = khipuFalso()) => ({ kp, manejar: crearPagos({ db, config, permitidos, conexiones, http: kp.http, ahora: () => AHORA, registro: silencio }) })

beforeEach(async () => {
  await limpiar(projectId)
  await db.doc('condominios/alerces').set({ nombre: 'Los Alerces', pagos_en_linea: true })
  await db.doc(`cuentas_unidad/${COD}`).set({ condominio_id: 'alerces', activa: true, etiqueta: 'Torre A · 101' })
  await db.doc(`gastos_comunes/${COD}_2026-12`).set({ condominio_id: 'alerces', codigo_unidad: COD, periodo: '2026-12', unidad_etiqueta: 'Torre A · 101', concepto: 'Gasto común', monto: 41500, vencimiento: '2027-01-10', estado: 'Pendiente' })
})

describe('khipu: funciones puras', () => {
  it('valida la firma sobre el cuerpo crudo y rechaza otra, una vieja o un cuerpo retocado', () => {
    const crudo = '{"payment_id":"abc123"}'
    assert.equal(firmaKhipuValida({ firma: firmarKhipu(crudo), cuerpoCrudo: Buffer.from(crudo), secreto: SECRETO, ahoraMs: AHORA }), true)
    assert.equal(firmaKhipuValida({ firma: firmarKhipu(crudo), cuerpoCrudo: Buffer.from('{"payment_id": "abc123"}'), secreto: SECRETO, ahoraMs: AHORA }), false, 'un espacio de más ya no calza')
    assert.equal(firmaKhipuValida({ firma: firmarKhipu(crudo, AHORA, 'otra'), cuerpoCrudo: Buffer.from(crudo), secreto: SECRETO, ahoraMs: AHORA }), false)
    assert.equal(firmaKhipuValida({ firma: firmarKhipu(crudo, AHORA - 3_600_000), cuerpoCrudo: Buffer.from(crudo), secreto: SECRETO, ahoraMs: AHORA }), false)
    assert.equal(firmaKhipuValida({ firma: 'basura', cuerpoCrudo: Buffer.from(crudo), secreto: SECRETO, ahoraMs: AHORA }), false)
    assert.equal(firmaKhipuValida({ firma: firmarKhipu(crudo), cuerpoCrudo: Buffer.from(crudo), secreto: undefined, ahoraMs: AHORA }), false)
    assert.equal(firmaKhipuValida({ firma: firmarKhipu(''), cuerpoCrudo: Buffer.alloc(0), secreto: SECRETO, ahoraMs: AHORA }), false)
  })

  it('un pago salda el cobro solo si está conciliado normal, por el monto, en CLP y con su referencia', () => {
    const reg = { referencia: 'r', monto: 41500 }
    const pago = (extra) => ({ status: 'done', status_detail: 'normal', transaction_id: 'r', currency: 'CLP', amount: '41500.0000', ...extra })
    assert.equal(pagoKhipuSaldaCobro(pago(), reg).ok, true)
    assert.equal(pagoKhipuSaldaCobro(pago({ status: 'verifying' }), reg).ok, false)
    assert.equal(pagoKhipuSaldaCobro(pago({ status_detail: 'marked-paid-by-receiver' }), reg).ok, false)
    assert.equal(pagoKhipuSaldaCobro(pago({ status_detail: 'reversed' }), reg).ok, false)
    assert.equal(pagoKhipuSaldaCobro(pago({ amount: '100.0000' }), reg).ok, false)
    assert.equal(pagoKhipuSaldaCobro(pago({ currency: 'USD' }), reg).ok, false)
    assert.equal(pagoKhipuSaldaCobro(pago({ transaction_id: 'otra' }), reg).ok, false)
  })

  it('reduce los estados de Khipu a tres', () => {
    assert.equal(estadoPagoKhipu({ status: 'done', status_detail: 'normal' }), 'aprobado')
    assert.equal(estadoPagoKhipu({ status: 'pending', status_detail: 'pending' }), 'pendiente')
    assert.equal(estadoPagoKhipu({ status: 'verifying', status_detail: 'pending' }), 'pendiente')
    assert.equal(estadoPagoKhipu({ status: 'done', status_detail: 'rejected-by-payer' }), 'rechazado')
    assert.equal(estadoPagoKhipu({ status: 'done', status_detail: 'fully-refunded' }), null)
  })

  it('cada proveedor se enciende solo con sus claves', () => {
    assert.deepEqual(proveedoresConfigurados(soloKhipu), ['khipu'])
    assert.deepEqual(proveedoresConfigurados(ambos), ['mercadopago', 'khipu'])
    assert.deepEqual(proveedoresConfigurados({ ...ambos, urlBot: '' }), [])
    assert.deepEqual(proveedoresConfigurados({ urlBot: 'https://x', khipuApiKey: 'k' }), [])
  })
})

describe('khipu: crear el pago', () => {
  it('crea el pago con el monto de Firestore, sin el código de la unidad y con aviso v3', async () => {
    const { kp, manejar } = montar()
    const r = await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12', proveedor: 'khipu', monto: 1 }))
    assert.equal(r.codigo, 200)
    assert.equal(r.cuerpo.url, 'https://khipu.com/payment/info/gqzdy6chjne9')
    assert.equal(r.cuerpo.proveedor, 'khipu')
    const pedido = kp.llamadas[0]
    assert.equal(pedido.init.headers['x-api-key'], 'kp-api')
    assert.equal(pedido.cuerpo.amount, 41500)
    assert.equal(pedido.cuerpo.currency, 'CLP')
    assert.equal(pedido.cuerpo.notify_url, 'https://bot.example/api/pagos?evento=khipu')
    assert.equal(pedido.cuerpo.notify_api_version, '3.0')
    assert.match(pedido.cuerpo.return_url, /\/alerces\/cuenta\?pago=pendiente$/)
    assert.ok(!JSON.stringify(pedido.cuerpo).includes(COD), 'el código no viaja a Khipu')
    const reg = (await db.collection('pagos_mp').get()).docs[0].data()
    assert.equal(reg.proveedor, 'khipu')
    assert.equal(reg.pago_id, 'gqzdy6chjne9')
    assert.equal(reg.referencia, pedido.cuerpo.transaction_id)
  })

  it('un proveedor sin claves responde 503 y no llama a nadie', async () => {
    const { kp, manejar } = montar()
    const r = await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12', proveedor: 'mercadopago' }))
    assert.equal(r.codigo, 503)
    const sinProveedor = await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12' }))
    assert.equal(sinProveedor.codigo, 503, 'sin proveedor es Mercado Pago, como pedía la app antes')
    assert.equal((await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12', proveedor: 'paypal' }))).codigo, 400)
    assert.equal((await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12', proveedor: '__proto__' }))).codigo, 400)
    assert.equal(kp.llamadas.length, 0)
  })

  it('con los dos configurados, la misma unidad elige cualquiera', async () => {
    const { kp, manejar } = montar(ambos)
    const a = await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12', proveedor: 'mercadopago' }))
    const b = await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12', proveedor: 'khipu' }))
    assert.match(a.cuerpo.url, /mercadopago/)
    assert.match(b.cuerpo.url, /khipu\.com/)
    assert.equal(kp.llamadas.length, 2)
  })

  it('solo cobra en edificios que activaron el pago en línea', async () => {
    const { kp, manejar } = montar()
    await db.doc('condominios/alerces').set({ nombre: 'Los Alerces' })
    assert.equal((await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12', proveedor: 'khipu' }))).codigo, 403)
    assert.equal(kp.llamadas.length, 0)
  })

  it('no devuelve un enlace que no sea de Khipu', async () => {
    const kp = khipuFalso()
    const base = kp.http
    kp.http = async (url, init) => (init?.method === 'POST' ? { ok: true, status: 200, json: async () => ({ payment_id: 'x1y2z3', payment_url: 'https://khipu.com.evil.example/pagar' }) } : base(url, init))
    const { manejar } = montar(soloKhipu, kp)
    const r = await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12', proveedor: 'khipu' }))
    assert.equal(r.codigo, 502)
  })
})

describe('khipu: aviso de conciliación', () => {
  async function prepararPago(manejar, kp, extra = {}) {
    await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12', proveedor: 'khipu' }))
    const ref = kp.llamadas[0].cuerpo.transaction_id
    kp.pagos.gqzdy6chjne9 = { payment_id: 'gqzdy6chjne9', status: 'done', status_detail: 'normal', transaction_id: ref, currency: 'CLP', amount: '41500.0000', ...extra }
    return ref
  }

  it('marca el cobro pagado una sola vez, consultando el pago a la API', async () => {
    const { kp, manejar } = montar()
    await prepararPago(manejar, kp)
    assert.equal((await manejar(aviso())).codigo, 200)
    const cobro = (await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data()
    assert.equal(cobro.estado, 'Pagado')
    assert.equal(cobro.pagado_el, '2026-12-27')
    assert.equal(cobro.actualizado_por, 'khipu')
    assert.deepEqual(cobro.pago_en_linea, { proveedor: 'khipu', pago_id: 'gqzdy6chjne9', estado: 'aprobado' })
    assert.equal(kp.llamadas.at(-1).init.headers['x-api-key'], 'kp-api')
    assert.equal((await manejar(aviso())).codigo, 200, 'repetir no rompe nada')
  })

  it('rechaza una firma falsa o un cuerpo retocado y no toca el cobro', async () => {
    const { kp, manejar } = montar()
    await prepararPago(manejar, kp)
    assert.equal((await manejar(aviso({ firma: 't=1,s=AAAA' }))).codigo, 401)
    const crudo = JSON.stringify({ payment_id: 'gqzdy6chjne9' })
    assert.equal((await manejar(aviso({ crudo: crudo + ' ', firma: firmarKhipu(crudo) }))).codigo, 401)
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pendiente')
  })

  it('no paga con otro monto ni mientras se verifica, pero lo deja a la vista', async () => {
    const { kp, manejar } = montar()
    await prepararPago(manejar, kp, { amount: '100.0000' })
    await manejar(aviso())
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pendiente')
    kp.pagos.gqzdy6chjne9.amount = '41500.0000'
    kp.pagos.gqzdy6chjne9.status = 'verifying'
    kp.pagos.gqzdy6chjne9.status_detail = 'pending'
    await manejar(aviso())
    const cobro = (await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data()
    assert.equal(cobro.estado, 'Pendiente')
    assert.deepEqual(cobro.pago_en_linea, { proveedor: 'khipu', pago_id: 'gqzdy6chjne9', estado: 'pendiente' })
  })

  it('un aviso de Khipu no salda un pago que se creó con Mercado Pago', async () => {
    const { kp, manejar } = montar(ambos)
    await manejar(crearPeticion({ accion: 'crear', codigo: COD, periodo: '2026-12', proveedor: 'mercadopago' }))
    const ref = (await db.collection('pagos_mp').get()).docs[0].id
    kp.pagos.gqzdy6chjne9 = { status: 'done', status_detail: 'normal', transaction_id: ref, currency: 'CLP', amount: '41500.0000' }
    await manejar(aviso())
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().estado, 'Pendiente')
  })

  it('si el cobro ya estaba pagado por otro medio, no lo pisa y deja el pago para revisar', async () => {
    const { kp, manejar } = montar()
    const ref = await prepararPago(manejar, kp)
    await db.doc(`gastos_comunes/${COD}_2026-12`).update({ estado: 'Pagado', pagado_el: '2026-12-20' })
    await manejar(aviso())
    assert.equal((await db.doc(`gastos_comunes/${COD}_2026-12`).get()).data().pagado_el, '2026-12-20')
    assert.match((await db.doc(`pagos_mp/${ref}`).get()).data().revisar, /devolución/)
  })

  it('sin las claves de Khipu el aviso responde 503', async () => {
    const { manejar } = montar({ ...ambos, khipuSecret: '' })
    assert.equal((await manejar(aviso())).codigo, 503)
  })
})
