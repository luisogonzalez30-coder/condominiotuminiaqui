// Acciones del conserje IA: la IA propone, el vecino confirma con un botón, el código ejecuta.
// Lo que se prueba es que sin el toque del vecino no pasa nada, y que con él pasa una sola vez.
const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { crearWebhook } = require('../src/webhook')
const { crearConserje } = require('../src/conserje')
const { crearAcciones, VIDA_PROPUESTA_MS, REPORTES_POR_DIA_POR_NUMERO } = require('../src/acciones')
const { crearReservas } = require('../src/reservas')
const { crearPagos } = require('../src/pagos')
const { iniciarDb, limpiar, waFalso, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('acciones')

const SECRETO = 'secreto-de-meta'
const config = {
  urlBase: 'https://edificia.web.app', verifyToken: 'v', appSecret: SECRETO,
  mpWebhookSecret: 'x', mpClientId: 'app', mpClientSecret: 'sec', mpTokenKey: 'k', urlBot: 'https://bot.example', mpApiBase: 'https://mp.falso',
}
const VECINO = '56911112222'
const OTRO = '56933334444'
const CODIGO = 'K7M2XQ9P4R3T'
let ahoraMs

beforeEach(async () => {
  await limpiar(projectId)
  ahoraMs = Date.parse('2026-12-15T15:00:00Z')
  await db.collection('condominios').doc('parque-demo').set({ nombre: 'Parque Demo', pagos_en_linea: true })
  await db.collection('cuentas_unidad').doc(CODIGO).set({
    condominio_id: 'parque-demo', torre: 'Torre A', unidad: '402', etiqueta: 'Torre A · 402', activa: true, contacto_whatsapp: '+56911112222',
  })
  await db.collection('gastos_comunes').doc(`${CODIGO}_2026-12`).set({
    condominio_id: 'parque-demo', codigo_unidad: CODIGO, periodo: '2026-12', unidad_etiqueta: 'Torre A · 402', concepto: 'Gasto común', monto: 47500, vencimiento: '2026-12-20', estado: 'Pendiente',
  })
  await db.doc('condominios/parque-demo/espacios_reservables/quincho').set({
    nombre: 'Quincho', activo: true, bloques: [{ inicio: '12:00', fin: '16:00' }, { inicio: '18:00', fin: '23:00' }], dias_anticipacion: 30, max_por_unidad: 2,
  })
})

// Cada edificio cobra con el token de SU cuenta de Mercado Pago: aquí, una cuenta falsa conectada.
const conexiones = { tokenDe: async () => ({ accessToken: 'TOKEN-EDIFICIO', userId: '9001' }) }

function montar(guion, { conPagos = true } = {}) {
  const wa = waFalso()
  const preferencias = []
  const http = async (url, init) => {
    preferencias.push({ url, cuerpo: JSON.parse(init.body || '{}') })
    return { ok: true, status: 201, json: async () => ({ id: 'pref-1', init_point: 'https://www.mercadopago.cl/checkout/v1/redirect?pref_id=pref-1' }) }
  }
  const reservas = crearReservas({ db, permitidos: [], registro: silencio, ahora: () => ahoraMs })
  const pagos = conPagos ? crearPagos({ db, config, permitidos: [], conexiones, http, registro: silencio, ahora: () => ahoraMs }) : null
  const acciones = crearAcciones({ db, config, pagos, reservas, registro: silencio, ahora: () => ahoraMs })
  const conserje = crearConserje({ db, config, http: async () => ({ ok: false }), ahora: () => ahoraMs, registro: silencio })
  const ia = { maxTurnos: 6, responderConversacion: guion || (async () => 'hola') }
  const w = crearWebhook({ db, wa, ia, config, conserje, acciones, reservas, pagos, registro: silencio, ahora: () => ahoraMs })
  return { w, wa, preferencias }
}

let contador = 0
async function llega(w, mensaje) {
  const body = { entry: [{ changes: [{ value: { messages: [{ id: `wamid.a${++contador}`, ...mensaje }] } }] }] }
  const crudo = Buffer.from(JSON.stringify(body))
  const headers = { 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', SECRETO).update(crudo).digest('hex')}` }
  return w.manejar({ method: 'POST', body, rawBody: crudo, query: {}, headers, get: (h) => headers[h.toLowerCase()] })
}
const escribe = (w, de, texto) => llega(w, { from: de, type: 'text', text: { body: texto } })
const toca = (w, de, id) => llega(w, { from: de, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } } })
const usar = (hs, nombre, entrada) => hs.find((h) => h.definicion.name === nombre).ejecutar(entrada)
const idConfirmar = (wa) => wa.botones.at(-1).botones[0].id

describe('reporte por WhatsApp', () => {
  const guionReporte = async ({ herramientas }) => {
    await usar(herramientas, 'preparar_reporte', { categoria: 'Ascensor_detenido', descripcion: 'El ascensor está detenido en el piso 3', lugar: 'Ascensor Torre A', unidad: '' })
    return 'Ya quedó listo tu reporte ✅'
  }

  it('la IA solo propone: no hay reporte hasta que el vecino toca Confirmar', async () => {
    const { w, wa } = montar(guionReporte)
    await escribe(w, VECINO, 'el ascensor no funciona')
    assert.equal((await db.collection('solicitudes').get()).size, 0)
    assert.equal(wa.textos[0].texto, 'Te dejo el resumen para que lo revises y confirmes 👇', 'el modelo no puede decir que ya está hecho')
    const b = wa.botones.at(-1)
    assert.match(b.texto, /Nuevo reporte/)
    assert.match(b.texto, /Ascensor Torre A/)
    assert.deepEqual(b.botones.map((x) => x.titulo), ['Confirmar', 'Cancelar'])

    await toca(w, VECINO, idConfirmar(wa))
    const sols = await db.collection('solicitudes').get()
    assert.equal(sols.size, 1)
    const s = sols.docs[0].data()
    assert.equal(s.condominio_id, 'parque-demo')
    assert.equal(s.contacto_residente, '+56911112222')
    assert.equal(s.origen, 'whatsapp')
    assert.equal(s.area, require('../src/catalogo').POR_VALOR.Ascensor_detenido.area, 'el área sale del catálogo, no del modelo')
    assert.equal(s.notificado_whatsapp_creacion, true)
    const ticket = (await db.collection('tickets_condominio').doc(s.numero_ticket).get()).data()
    assert.equal(ticket.solicitud_id, sols.docs[0].id)
    assert.equal(ticket.ubicacion_publica, 'Ascensor Torre A')
    assert.match(wa.textos.at(-1).texto, new RegExp(`${s.numero_ticket.slice(0, 3)} ${s.numero_ticket.slice(3)}`))
  })

  it('un reporte en el departamento no publica la unidad en el ticket público', async () => {
    const { w, wa } = montar(async ({ herramientas }) => {
      await usar(herramientas, 'preparar_reporte', { categoria: 'Otro', descripcion: 'Hay humedad en el baño', lugar: '', unidad: '' })
      return 'Revisa y confirma'
    })
    await escribe(w, VECINO, 'humedad')
    await toca(w, VECINO, idConfirmar(wa))
    const s = (await db.collection('solicitudes').get()).docs[0].data()
    assert.deepEqual(s.ubicacion, { tipo: 'unidad', torre: 'Torre A', unidad: '402', etiqueta: 'Torre A · 402' })
    const t = (await db.collection('tickets_condominio').doc(s.numero_ticket).get()).data()
    assert.equal(t.ubicacion_publica, undefined)
    // \b: el número de la unidad suelto, no los dígitos de una fecha o un id al azar
    // (fecha_creacion._seconds = 1798402081 hacía fallar esta prueba según la hora).
    assert.doesNotMatch(JSON.stringify(t), /Torre A|\b402\b/)
  })

  it('tocar Confirmar dos veces crea un solo reporte', async () => {
    const { w, wa } = montar(guionReporte)
    await escribe(w, VECINO, 'ascensor')
    const id = idConfirmar(wa)
    await toca(w, VECINO, id)
    await toca(w, VECINO, id)
    assert.equal((await db.collection('solicitudes').get()).size, 1)
    assert.equal(wa.textos.at(-1).texto, wa.textos.at(-2).texto)
  })

  it('el botón tocado desde otro número no hace nada', async () => {
    const { w, wa } = montar(guionReporte)
    await escribe(w, VECINO, 'ascensor')
    await toca(w, OTRO, idConfirmar(wa))
    assert.equal((await db.collection('solicitudes').get()).size, 0)
    assert.match(wa.textos.at(-1).texto, /ya no sirve/)
  })

  it('Cancelar o dejar pasar el tiempo no crea nada', async () => {
    const { w, wa } = montar(guionReporte)
    await escribe(w, VECINO, 'ascensor')
    const idNo = wa.botones.at(-1).botones[1].id
    await toca(w, VECINO, idNo)
    await toca(w, VECINO, idConfirmar(wa))
    assert.equal((await db.collection('solicitudes').get()).size, 0)

    await escribe(w, VECINO, 'ascensor de nuevo')
    ahoraMs += VIDA_PROPUESTA_MS + 1000
    await toca(w, VECINO, idConfirmar(wa))
    assert.equal((await db.collection('solicitudes').get()).size, 0)
    assert.match(wa.textos.at(-1).texto, /Pasó mucho rato/)
  })

  it('una propuesta nueva deja sin efecto los botones de la anterior', async () => {
    const { w, wa } = montar(guionReporte)
    await escribe(w, VECINO, 'ascensor')
    const viejo = idConfirmar(wa)
    await escribe(w, VECINO, 'otra vez')
    await toca(w, VECINO, viejo)
    assert.equal((await db.collection('solicitudes').get()).size, 0)
  })

  it(`tope de ${REPORTES_POR_DIA_POR_NUMERO} reportes al día por número`, async () => {
    const { w, wa } = montar(guionReporte)
    for (let i = 0; i <= REPORTES_POR_DIA_POR_NUMERO; i++) {
      ahoraMs += 61_000 // fuera del tope de mensajes por minuto
      await escribe(w, VECINO, `ascensor ${i}`)
      await toca(w, VECINO, idConfirmar(wa))
    }
    assert.equal((await db.collection('solicitudes').get()).size, REPORTES_POR_DIA_POR_NUMERO)
    assert.match(wa.textos.at(-1).texto, /Ya hiciste/)
  })

  it('un número no registrado no puede preparar trámites', async () => {
    let salida
    const { w, wa } = montar(async ({ herramientas }) => {
      salida = await usar(herramientas, 'preparar_reporte', { categoria: 'Otro', descripcion: 'algo pasa aquí', lugar: '', unidad: '' })
      return 'No puedo'
    })
    await escribe(w, OTRO, 'reporta esto')
    assert.match(salida, /no está registrado/)
    assert.equal(wa.botones.length, 0)
  })

  it('una categoría inventada se rechaza sin proponer nada', async () => {
    let salida
    const { w, wa } = montar(async ({ herramientas }) => {
      salida = await usar(herramientas, 'preparar_reporte', { categoria: 'Dragon_en_el_hall', descripcion: 'hay un dragón', lugar: '', unidad: '' })
      return 'ok'
    })
    await escribe(w, VECINO, 'dragón')
    assert.match(salida, /no existe/)
    assert.equal(wa.botones.length, 0)
  })
})

describe('link de pago por WhatsApp', () => {
  const guion = async ({ herramientas }) => {
    await usar(herramientas, 'preparar_link_pago', { periodo: '2026-12', unidad: '' })
    return 'Revisa y confirma 👇'
  }

  it('el monto sale de Firestore y el link solo se genera al confirmar', async () => {
    const { w, wa, preferencias } = montar(guion)
    await escribe(w, VECINO, 'quiero pagar diciembre')
    assert.match(wa.botones.at(-1).texto, /\$47\.500/)
    assert.equal(preferencias.length, 0)
    await toca(w, VECINO, idConfirmar(wa))
    assert.equal(preferencias.length, 1)
    assert.equal(preferencias[0].cuerpo.items[0].unit_price, 47500)
    assert.doesNotMatch(JSON.stringify(preferencias[0].cuerpo), new RegExp(CODIGO), 'el código de la unidad no viaja a Mercado Pago')
    assert.match(wa.textos.at(-1).texto, /mercadopago\.cl/)
  })

  it('sin Mercado Pago configurado o sin el edificio habilitado, no se ofrece', async () => {
    let salida
    const sinMp = montar(async ({ herramientas }) => { salida = await usar(herramientas, 'preparar_link_pago', { periodo: '2026-12', unidad: '' }); return 'x' }, { conPagos: false })
    await escribe(sinMp.w, VECINO, 'pagar')
    assert.match(salida, /no está habilitado/)
    assert.equal(sinMp.wa.botones.length, 0)

    await db.collection('condominios').doc('parque-demo').update({ pagos_en_linea: false })
    const conMp = montar(async ({ herramientas }) => { salida = await usar(herramientas, 'preparar_link_pago', { periodo: '2026-12', unidad: '' }); return 'x' })
    await escribe(conMp.w, VECINO, 'pagar')
    assert.match(salida, /todavía no recibe pagos en línea/)
  })

  it('un cobro pagado o con comprobante en revisión no se vuelve a cobrar', async () => {
    await db.collection('gastos_comunes').doc(`${CODIGO}_2026-12`).update({ estado: 'Pagado', pagado_el: '2026-12-11' })
    let salida
    const { w } = montar(async ({ herramientas }) => { salida = await usar(herramientas, 'preparar_link_pago', { periodo: '2026-12', unidad: '' }); return 'x' })
    await escribe(w, VECINO, 'pagar')
    assert.match(salida, /ya está pagado/)
  })
})

describe('reservas por WhatsApp', () => {
  it('reserva un bloque libre al confirmar, y lo cancela al confirmar', async () => {
    let fase = 'reservar'
    let reservaId
    const { w, wa } = montar(async ({ herramientas }) => {
      if (fase === 'reservar') {
        const d = await usar(herramientas, 'disponibilidad', { espacio: 'quincho', fecha: '2026-12-20', unidad: '' })
        assert.match(d, /bloque 1: 18:00-23:00 libre/)
        await usar(herramientas, 'preparar_reserva', { espacio: 'quincho', fecha: '2026-12-20', bloque: 1, unidad: '' })
        return 'Confirma 👇'
      }
      const mias = await usar(herramientas, 'mis_reservas', { unidad: '' })
      reservaId = /id: ([^)]+)\)/.exec(mias)[1]
      await usar(herramientas, 'preparar_cancelacion_reserva', { reserva: reservaId, unidad: '' })
      return 'Confirma 👇'
    })
    await escribe(w, VECINO, 'quiero el quincho el 20 en la noche')
    assert.match(wa.botones.at(-1).texto, /Quincho · 20-12-2026 de 18:00 a 23:00/)
    assert.equal((await db.collection('reservas').get()).size, 0)
    await toca(w, VECINO, idConfirmar(wa))
    const r = (await db.collection('reservas').get()).docs[0].data()
    assert.equal(r.estado, 'Confirmada')
    assert.equal(r.unidad_etiqueta, 'Torre A · 402')
    assert.match(wa.textos.at(-1).texto, /Reservado: Quincho/)

    fase = 'cancelar'
    await escribe(w, VECINO, 'cancela mi reserva')
    await toca(w, VECINO, idConfirmar(wa))
    assert.equal((await db.collection('reservas').doc(reservaId).get()).data().estado, 'Cancelada')
  })

  it('un bloque ocupado no se propone', async () => {
    let salida
    const otraUnidad = { condominio: 'parque-demo', codigo: 'ABCDEFGHJKMN', espacio: 'quincho', fecha: '2026-12-20', bloque: 0 }
    await db.collection('cuentas_unidad').doc(otraUnidad.codigo).set({ condominio_id: 'parque-demo', torre: 'Torre B', unidad: '101', etiqueta: 'Torre B · 101', activa: true })
    await crearReservas({ db, permitidos: [], registro: silencio, ahora: () => ahoraMs }).acciones.crear(otraUnidad)
    const { w, wa } = montar(async ({ herramientas }) => { salida = await usar(herramientas, 'preparar_reserva', { espacio: 'quincho', fecha: '2026-12-20', bloque: 0, unidad: '' }); return 'x' })
    await escribe(w, VECINO, 'quincho a mediodía')
    assert.match(salida, /ya está tomado/)
    assert.equal(wa.botones.length, 0)
  })
})
