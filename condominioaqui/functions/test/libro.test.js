const { describe, it, before, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const libro = require('../src/libro')
const { primeraVez, consumirCupo } = require('../src/limites')
const { iniciarDb, limpiar } = require('./ayudas')

const { db, projectId } = iniciarDb('libro')
beforeEach(() => limpiar(projectId))

describe('libro: idempotencia y reintentos', () => {
  it('la primera reserva pasa; la segunda del mismo evento no (aunque llegue en paralelo)', async () => {
    const [a, b] = await Promise.all([libro.reservar(db, 'k1', { tipo: 't' }), libro.reservar(db, 'k1', { tipo: 't' })])
    assert.equal([a, b].filter((r) => r.puede).length, 1, 'exactamente una instancia gana')
  })

  it('un aviso ya enviado, omitido o fallido no se vuelve a enviar', async () => {
    for (const estado of ['enviado', 'omitido', 'fallido']) {
      await libro.reservar(db, `k_${estado}`, {})
      await libro.marcar(db, `k_${estado}`, estado)
      const r = await libro.reservar(db, `k_${estado}`, {})
      assert.equal(r.puede, false, estado)
    }
  })

  it('una reserva reciente en "enviando" bloquea; una abandonada (>5 min) se retoma', async () => {
    const t0 = 1_000_000_000_000
    await libro.reservar(db, 'k2', {}, t0)
    assert.equal((await libro.reservar(db, 'k2', {}, t0 + 60_000)).puede, false)
    const r = await libro.reservar(db, 'k2', {}, t0 + libro.VENTANA_RESERVA_MS + 1)
    assert.equal(r.puede, true)
    assert.equal(r.intento, 2)
  })

  it('un fallo transitorio se reintenta hasta el tope y después queda fallido', async () => {
    let ultimo
    for (let i = 1; i <= libro.MAX_INTENTOS; i += 1) {
      ultimo = await libro.reservar(db, 'k3', {})
      assert.equal(ultimo.puede, true, `intento ${i}`)
      assert.equal(ultimo.intento, i)
      await libro.marcar(db, 'k3', 'fallido_transitorio', { error: 'x' })
    }
    const r = await libro.reservar(db, 'k3', {})
    assert.equal(r.puede, false)
    assert.equal((await db.collection('avisos_whatsapp').doc('k3').get()).data().estado, 'fallido')
  })

  it('guarda solo las últimas 4 cifras del teléfono y una fecha de expiración', async () => {
    await libro.reservar(db, 'k4', { para_fin: libro.ultimosDigitos('56912345678') })
    const d = (await db.collection('avisos_whatsapp').doc('k4').get()).data()
    assert.equal(d.para_fin, '5678')
    assert.ok(d.expira_en.toMillis() > Date.now())
    assert.ok(!JSON.stringify(d).includes('56912345678'))
  })
})

describe('limites: lo que antes vivía en memoria', () => {
  it('primeraVez: true una sola vez, aunque dos peticiones lleguen a la vez', async () => {
    const r = await Promise.all([primeraVez(db, 'webhook_vistos', 'm1'), primeraVez(db, 'webhook_vistos', 'm1'), primeraVez(db, 'webhook_vistos', 'm1')])
    assert.equal(r.filter(Boolean).length, 1)
    assert.equal(await primeraVez(db, 'webhook_vistos', 'm2'), true)
  })

  it('consumirCupo: deja pasar hasta el límite y corta después; otra ventana parte de cero', async () => {
    const t = 5_000_000_000_000
    const resultados = []
    for (let i = 0; i < 4; i += 1) resultados.push((await consumirCupo(db, 'num', 3, 60, t)).permitido)
    assert.deepEqual(resultados, [true, true, true, false])
    assert.equal((await consumirCupo(db, 'num', 3, 60, t + 61_000)).permitido, true)
    assert.equal((await consumirCupo(db, 'otro', 3, 60, t)).permitido, true, 'cada clave tiene su cuenta')
  })

  it('consumirCupo en paralelo no se pasa del límite', async () => {
    const rs = await Promise.all(Array.from({ length: 8 }, () => consumirCupo(db, 'par', 5, 60, 7_000_000_000_000)))
    assert.equal(rs.filter((r) => r.permitido).length, 5)
  })
})
