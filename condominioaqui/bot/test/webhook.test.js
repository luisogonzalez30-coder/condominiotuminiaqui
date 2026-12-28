const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { crearWebhook } = require('../src/webhook')
const { iniciarDb, limpiar, waFalso, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('webhook')

const SECRETO = 'secreto-de-meta'
const config = { urlBase: 'https://edificia.web.app', verifyToken: 'verifica', appSecret: SECRETO }
const NUMERO = '56912345678'
let ahoraMs
const iaApagada = { maxTurnos: 3, responderConversacion: async () => null }

beforeEach(async () => {
  await limpiar(projectId)
  ahoraMs = Date.parse('2026-12-11T15:00:00Z')
  await db.collection('condominios').doc('parque-demo').set({ nombre: 'Parque Demo' })
  await db.collection('tickets_condominio').doc('482173').set({
    condominio_id: 'parque-demo', categoria: 'Ascensor_detenido', estado: 'En Proceso', fecha_creacion: new Date('2026-12-05T15:00:00Z'),
  })
  await db.collection('solicitudes').doc('s1').set({
    condominio_id: 'parque-demo', numero_ticket: '482173', categoria: 'Ascensor_detenido', estado: 'En Proceso',
    contacto_residente: '+56912345678', fecha_creacion: new Date('2026-12-05T15:00:00Z'),
  })
})

function montar({ ia = iaApagada, wa = waFalso() } = {}) {
  return { wa, w: crearWebhook({ db, wa, ia, config, registro: silencio, ahora: () => ahoraMs }) }
}

// Petición plana, como la arma http.js a partir de la de Vercel.
function peticion({ body, secreto = SECRETO, firma, metodo = 'POST', query = {} }) {
  const crudo = Buffer.from(JSON.stringify(body ?? {}))
  const cabecera = firma ?? `sha256=${crypto.createHmac('sha256', secreto).update(crudo).digest('hex')}`
  const headers = { 'x-hub-signature-256': cabecera }
  return { method: metodo, body, rawBody: crudo, query, headers, get: (h) => headers[h.toLowerCase()] }
}

let contador = 0
const texto = (from, cuerpo, id = `wamid.in${++contador}`) => ({ id, from, type: 'text', text: { body: cuerpo } })
const evento = (...mensajes) => ({ entry: [{ changes: [{ value: { messages: mensajes } }] }] })

const enviar = (w, body, opciones = {}) => w.manejar(peticion({ body, ...opciones }))

describe('verificación y firma', () => {
  it('GET: responde el desafío solo con el token correcto', async () => {
    const { w } = montar()
    const get = (query) => w.manejar({ method: 'GET', query, get: () => undefined })
    const ok = await get({ 'hub.mode': 'subscribe', 'hub.verify_token': 'verifica', 'hub.challenge': '12345' })
    assert.equal(ok.codigo, 200)
    assert.equal(ok.cuerpo, '12345')
    const mal = await get({ 'hub.mode': 'subscribe', 'hub.verify_token': 'otro', 'hub.challenge': '1' })
    assert.equal(mal.codigo, 403)
  })

  it('GET: sin token configurado nunca valida (undefined === undefined no debe pasar)', async () => {
    const w = crearWebhook({ db, wa: waFalso(), ia: iaApagada, config: { ...config, verifyToken: undefined }, registro: silencio, ahora: () => ahoraMs })
    const r = await w.manejar({ method: 'GET', query: { 'hub.mode': 'subscribe', 'hub.challenge': '1' }, get: () => undefined })
    assert.equal(r.codigo, 403)
  })

  it('POST con firma inválida: 403 y no se procesa ni se contesta nada', async () => {
    const { w, wa } = montar()
    const res = await enviar(w, evento(texto(NUMERO, '482173')), { secreto: 'otro-secreto' })
    assert.equal(res.codigo, 403)
    assert.equal(wa.textos.length, 0)
    assert.equal((await db.collection('webhook_vistos').get()).size, 0)
  })

  it('POST sin firma o con cuerpo alterado después de firmar: 403', async () => {
    const { w, wa } = montar()
    const a = await enviar(w, evento(texto(NUMERO, '482173')), { firma: 'sha256=' })
    const req = peticion({ body: evento(texto(NUMERO, '482173')) })
    req.rawBody = Buffer.from(JSON.stringify(evento(texto(NUMERO, '999999'))))
    const b = await w.manejar(req)
    assert.equal(a.codigo, 403)
    assert.equal(b.codigo, 403)
    assert.equal(wa.textos.length, 0)
  })

  it('otros métodos: 405', async () => {
    const res = await montar().w.manejar({ method: 'PUT', query: {}, get: () => undefined })
    assert.equal(res.codigo, 405)
  })
})

describe('consulta de estado por número de ticket', () => {
  it('responde el estado, el condominio y el enlace del condominio correspondiente', async () => {
    const { w, wa } = montar()
    const res = await enviar(w, evento(texto(NUMERO, 'hola, quiero saber del 482 173 por favor')))
    assert.equal(res.codigo, 200)
    assert.equal(wa.textos.length, 1)
    const t = wa.textos[0].texto
    assert.equal(wa.textos[0].para, NUMERO)
    assert.match(t, /482 173/)
    assert.match(t, /Parque Demo/)
    assert.match(t, /En proceso/)
    assert.match(t, /https:\/\/edificia\.web\.app\/parque-demo\/estado/)
  })

  it('un ticket que no existe se dice sin inventar nada', async () => {
    const { w, wa } = montar()
    await enviar(w, evento(texto(NUMERO, '111222')))
    assert.match(wa.textos[0].texto, /No encontré ningún reporte con el número 111 222/)
  })
})

describe('deduplicación y límite de ritmo (persistentes)', () => {
  it('Meta reenvía el mismo mensaje: se contesta una sola vez', async () => {
    const { w, wa } = montar()
    const m = texto(NUMERO, '482173', 'wamid.repetido')
    await enviar(w, evento(m))
    await enviar(w, evento(m))
    await enviar(w, evento(m, m))
    assert.equal(wa.textos.length, 1)
  })

  it('la deduplicación sobrevive a otra instancia (otro webhook sobre la misma base)', async () => {
    const m = texto(NUMERO, '482173', 'wamid.entre-instancias')
    const a = montar()
    const b = montar()
    await enviar(a.w, evento(m))
    await enviar(b.w, evento(m))
    assert.equal(a.wa.textos.length + b.wa.textos.length, 1)
  })

  it('más de 6 mensajes por minuto de un mismo número: el resto se ignora; otro número no se ve afectado', async () => {
    const { w, wa } = montar()
    for (let i = 0; i < 9; i += 1) await enviar(w, evento(texto(NUMERO, '482173')))
    assert.equal(wa.textos.length, 6)
    await enviar(w, evento(texto('56987654321', '482173')))
    assert.equal(wa.textos.length, 7)
    ahoraMs += 61_000 // otra ventana
    await enviar(w, evento(texto(NUMERO, '482173')))
    assert.equal(wa.textos.length, 8)
  })
})

describe('mis reportes y menú', () => {
  it('lista los reportes hechos desde ese número, sin mezclar los de otros', async () => {
    await db.collection('solicitudes').doc('s2').set({
      condominio_id: 'parque-demo', numero_ticket: '999000', categoria: 'Otro', estado: 'Pendiente', contacto_residente: '+56900000000', fecha_creacion: new Date(),
    })
    const { w, wa } = montar()
    await enviar(w, evento(texto(NUMERO, 'mis reportes')))
    const t = wa.textos[0].texto
    assert.match(t, /482 173/)
    assert.doesNotMatch(t, /999 000/)
  })

  it('sin IA, un saludo muestra el menú de botones (el respaldo)', async () => {
    const { w, wa } = montar()
    await enviar(w, evento(texto(NUMERO, 'hola buenas')))
    assert.equal(wa.botones.length, 1)
    assert.deepEqual(wa.botones[0].botones.map((b) => b.id), ['op_ticket', 'op_mis', 'op_reportar'])
    assert.equal(wa.textos.length, 0)
  })

  it('fotos, audios y stickers también reciben el menú', async () => {
    const { w, wa } = montar()
    await enviar(w, evento({ id: 'wamid.foto', from: NUMERO, type: 'image' }, { id: 'wamid.audio', from: NUMERO, type: 'audio' }))
    assert.equal(wa.botones.length, 2)
  })

  it('tocar un botón responde: "mis reportes", "ver un reporte" y "hacer un reporte" (con el enlace de SU condominio)', async () => {
    const { w, wa } = montar()
    const boton = (id, op) => ({ id, from: NUMERO, type: 'interactive', interactive: { button_reply: { id: op } } })
    await enviar(w, evento(boton('b1', 'op_mis'), boton('b2', 'op_ticket'), boton('b3', 'op_reportar')))
    assert.match(wa.textos[0].texto, /482 173/)
    assert.match(wa.textos[1].texto, /6 dígitos/)
    assert.match(wa.textos[2].texto, /parque-demo\/reportar/)
  })

  it('"hacer un reporte" desde un número desconocido apunta a la portada, no a un condominio al azar', async () => {
    const { w, wa } = montar()
    await enviar(w, evento({ id: 'b9', from: '56900000001', type: 'interactive', interactive: { button_reply: { id: 'op_reportar' } } }))
    assert.equal(wa.textos[0].texto.includes('parque-demo'), false)
    assert.match(wa.textos[0].texto, /edificia\.web\.app/)
  })
})

describe('IA conversacional con memoria en Firestore', () => {
  it('usa la respuesta de la IA, le pasa las herramientas reales y guarda la conversación', async () => {
    let vistas
    const ia = {
      maxTurnos: 3,
      responderConversacion: async ({ historial, herramientas }) => {
        vistas = { historial, nombres: herramientas.map((h) => h.definicion.name) }
        const r = await herramientas.find((h) => h.definicion.name === 'buscar_ticket').ejecutar({ numero_ticket: '482 173' })
        return `Claro: ${r.split('\n')[0]}`
      },
    }
    const { w, wa } = montar({ ia })
    await enviar(w, evento(texto(NUMERO, 'oye, cómo va lo del ascensor?')))
    assert.deepEqual(vistas.nombres, ['buscar_ticket', 'mis_reportes', 'enlaces', 'mi_unidad', 'mi_saldo', 'buscar_reglamento',
      'espacios_reservables', 'disponibilidad', 'mis_reservas', 'preparar_reporte', 'preparar_link_pago', 'preparar_reserva', 'preparar_visita', 'mis_visitas', 'mis_encomiendas', 'mis_asambleas', 'preparar_cancelacion_reserva'])
    assert.match(wa.textos[0].texto, /Claro: 📋 \*Reporte 482 173\*/)
    const conv = (await db.collection('conversaciones_whatsapp').doc(NUMERO).get()).data()
    assert.equal(conv.usuario, 1)
    assert.equal(conv.turnos.length, 2)
    assert.ok(conv.expira_en)
  })

  it('el historial viaja entre mensajes aunque cambie de instancia, y tras el tope arranca de cero', async () => {
    const largos = []
    const ia = { maxTurnos: 2, responderConversacion: async ({ historial }) => { largos.push(historial.length); return 'ok' } }
    for (let i = 0; i < 4; i += 1) {
      const { w } = montar({ ia }) // una instancia distinta en cada mensaje
      await enviar(w, evento(texto(NUMERO, `mensaje ${i}`)))
    }
    // 1.º y 2.º: la IA responde (el 2.º ve el primer intercambio). 3.º: tope → menú, sin IA.
    // 4.º: la conversación se reinició, la IA vuelve a ver solo el mensaje nuevo.
    assert.deepEqual(largos, [1, 3, 1])
  })

  it('al llegar al tope de turnos cae al menú y reinicia la conversación', async () => {
    const ia = { maxTurnos: 2, responderConversacion: async () => 'respuesta IA' }
    const { w, wa } = montar({ ia })
    await enviar(w, evento(texto(NUMERO, 'uno')))
    await enviar(w, evento(texto(NUMERO, 'dos')))
    await enviar(w, evento(texto(NUMERO, 'tres')))
    assert.equal(wa.textos.length, 2, 'dos respuestas de IA')
    assert.equal(wa.botones.length, 1, 'la tercera cae al menú')
    await enviar(w, evento(texto(NUMERO, 'cuatro')))
    assert.equal(wa.textos.length, 3, 'después del menú la IA vuelve a responder')
  })

  it('una conversación vieja (más de 2 h) no se arrastra', async () => {
    const largos = []
    const ia = { maxTurnos: 6, responderConversacion: async ({ historial }) => { largos.push(historial.length); return 'ok' } }
    const { w } = montar({ ia })
    await enviar(w, evento(texto(NUMERO, 'uno')))
    ahoraMs += 3 * 3_600_000
    await enviar(w, evento(texto(NUMERO, 'dos')))
    assert.deepEqual(largos, [1, 1])
  })

  it('si la IA lanza una excepción, el residente igual recibe el menú', async () => {
    const ia = { maxTurnos: 3, responderConversacion: async () => { throw new Error('API caída') } }
    const { w, wa } = montar({ ia })
    const res = await enviar(w, evento(texto(NUMERO, 'hola')))
    assert.equal(res.codigo, 200)
    assert.equal(wa.botones.length, 1)
  })

  it('un número de ticket se responde SIN pasar por la IA (no cuesta plata)', async () => {
    let llamadas = 0
    const ia = { maxTurnos: 3, responderConversacion: async () => { llamadas += 1; return 'x' } }
    const { w } = montar({ ia })
    await enviar(w, evento(texto(NUMERO, '482173')))
    assert.equal(llamadas, 0)
  })
})

describe('estados de entrega de Meta', () => {
  it('un mensaje que Meta no pudo entregar marca el aviso como fallido_entrega en el libro', async () => {
    await db.collection('avisos_whatsapp').doc('cobro_emitido_z').set({ estado: 'enviado', wamid: 'wamid.XYZ', condominio_id: 'parque-demo' })
    const { w } = montar()
    const cuerpo = { entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.XYZ', status: 'failed', errors: [{ code: 131026, title: 'Message undeliverable' }] }] } }] }] }
    const res = await enviar(w, cuerpo)
    assert.equal(res.codigo, 200)
    const d = (await db.collection('avisos_whatsapp').doc('cobro_emitido_z').get()).data()
    assert.equal(d.estado, 'fallido_entrega')
    assert.match(d.error, /131026/)
  })

  it('los estados "delivered"/"read" no tocan nada', async () => {
    await db.collection('avisos_whatsapp').doc('k').set({ estado: 'enviado', wamid: 'wamid.OK' })
    const cuerpo = { entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.OK', status: 'delivered' }] } }] }] }
    await enviar(montar().w, cuerpo)
    assert.equal((await db.collection('avisos_whatsapp').doc('k').get()).data().estado, 'enviado')
  })
})

describe('varios números en la misma cuenta de WhatsApp', () => {
  const NUESTRO = '111111111111111'
  const OTRO = '999999999999999'
  const conNumero = (phoneNumberId, valor) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: phoneNumberId }, ...valor } }] }] })
  const montarConNumero = () => {
    const wa = waFalso()
    return { wa, w: crearWebhook({ db, wa, ia: iaApagada, config: { ...config, phoneNumberId: NUESTRO }, registro: silencio, ahora: () => ahoraMs }) }
  }

  it('un mensaje al número del bot se contesta', async () => {
    const { w, wa } = montarConNumero()
    const res = await enviar(w, conNumero(NUESTRO, { messages: [texto(NUMERO, 'hola')] }))
    assert.equal(res.codigo, 200)
    assert.ok(wa.textos.length + wa.botones.length > 0)
  })

  it('un mensaje a OTRO número de la cuenta no se procesa ni se contesta desde el nuestro', async () => {
    const { w, wa } = montarConNumero()
    const id = 'wamid.ajeno1'
    const res = await enviar(w, conNumero(OTRO, { messages: [texto(NUMERO, 'hola', id)] }))
    assert.equal(res.codigo, 200)
    assert.equal(wa.textos.length + wa.botones.length, 0)
    assert.equal((await db.collection('webhook_vistos').doc(id).get()).exists, false)
  })

  it('un evento sin metadata del número tampoco se procesa (falla cerrado)', async () => {
    const { w, wa } = montarConNumero()
    await enviar(w, evento(texto(NUMERO, 'hola')))
    assert.equal(wa.textos.length + wa.botones.length, 0)
  })

  it('los estados de entrega de otro número no tocan el libro', async () => {
    await db.collection('avisos_whatsapp').doc('k2').set({ estado: 'enviado', wamid: 'wamid.AJ' })
    const { w } = montarConNumero()
    await enviar(w, conNumero(OTRO, { statuses: [{ id: 'wamid.AJ', status: 'failed', errors: [{ code: 1, title: 'x' }] }] }))
    assert.equal((await db.collection('avisos_whatsapp').doc('k2').get()).data().estado, 'enviado')
  })
})

describe('rastro de los eventos recibidos', () => {
  it('cada evento deja una línea con el número de destino y el tipo, sin el texto ni el número del residente', async () => {
    const lineas = []
    const registro = { log: (l) => lineas.push(l), warn() {}, error() {} }
    const wa = waFalso()
    const w = crearWebhook({ db, wa, ia: iaApagada, config: { ...config, phoneNumberId: '111' }, registro, ahora: () => ahoraMs })
    await enviar(w, { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '111' }, messages: [texto(NUMERO, 'contraseña secreta')] } }] }] })
    const rastro = lineas.find((l) => l.includes('Evento messages'))
    assert.ok(rastro, 'debe registrar el evento')
    assert.match(rastro, /111/)
    assert.match(rastro, /text/)
    assert.ok(!rastro.includes('contraseña'), 'no registra el texto del mensaje')
    assert.ok(!rastro.includes(NUMERO), 'no registra el número del residente')
  })

  it('un evento de otro número también deja rastro, y se ignora', async () => {
    const lineas = []
    const registro = { log: (l) => lineas.push(l), warn() {}, error() {} }
    const wa = waFalso()
    const w = crearWebhook({ db, wa, ia: iaApagada, config: { ...config, phoneNumberId: '111' }, registro, ahora: () => ahoraMs })
    await enviar(w, { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '999' }, messages: [texto(NUMERO, 'hola')] } }] }] })
    assert.ok(lineas.some((l) => l.includes('999')))
    assert.ok(lineas.some((l) => l.includes('otro número')))
    assert.equal(wa.textos.length + wa.botones.length, 0)
  })
})
