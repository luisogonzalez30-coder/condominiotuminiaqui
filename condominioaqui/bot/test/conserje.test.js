// Conserje IA: el vecino pregunta por WhatsApp su saldo y el reglamento, y lo que recibe es
// verificable. La IA se reemplaza por guiones fijos: lo que se prueba es lo que el CÓDIGO deja
// pasar, que es lo que importa cuando el modelo se equivoca.
const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { crearWebhook } = require('../src/webhook')
const { crearConserje, armarSaldo } = require('../src/conserje')
const C = require('../src/citas')
const { iniciarDb, limpiar, waFalso, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('conserje')

const SECRETO = 'secreto-de-meta'
const config = { urlBase: 'https://edificia.web.app', verifyToken: 'v', appSecret: SECRETO }
const VECINO = '56911112222'
const EXTRANO = '56933334444'
const CODIGO = 'K7M2XQ9P4R3T'
const AHORA = Date.parse('2026-12-15T15:00:00Z')

const REGLAMENTO = [
  { clave: '12', etiqueta: 'Artículo 12', seccion: 'TÍTULO III. De la convivencia', texto: 'Se permite la tenencia de mascotas, siempre que el propietario recoja sus excrementos en los espacios comunes y las lleve con correa.' },
  { clave: '15', etiqueta: 'Artículo 15', seccion: 'TÍTULO III. De la convivencia', texto: 'Entre las 22:00 y las 08:00 horas los residentes deberán evitar ruidos molestos y música a alto volumen.' },
  { clave: '20', etiqueta: 'Artículo 20', seccion: 'TÍTULO IV. De los gastos comunes', texto: 'El atraso en el pago de los gastos comunes devengará el interés máximo convencional.' },
]
const LEY = {
  cargada: true,
  articulos: [
    { clave: '1', etiqueta: 'Artículo 1', seccion: '', texto: 'La presente ley regula un régimen especial de propiedad inmobiliaria.' },
    { clave: '2', etiqueta: 'Artículo 2', seccion: '', texto: 'Para los efectos de esta ley se entenderá por unidad cada departamento, casa, oficina o local.' },
    { clave: '5', etiqueta: 'Artículo 5', seccion: '', texto: 'Los copropietarios están obligados a pagar los gastos comunes ordinarios y extraordinarios.' },
    { clave: '9', etiqueta: 'Artículo 9', seccion: '', texto: 'La asamblea de copropietarios se celebrará al menos una vez al año.' },
  ],
}
const httpLey = async () => ({ ok: true, json: async () => LEY })

beforeEach(async () => {
  await limpiar(projectId)
  await db.collection('condominios').doc('parque-demo').set({ nombre: 'Parque Demo' })
  await db.collection('condominios').doc('parque-demo').collection('documentos').doc('reglamento')
    .set({ articulos: REGLAMENTO, publico: true, version: 1 })
  await db.collection('cuentas_unidad').doc(CODIGO).set({
    condominio_id: 'parque-demo', torre: 'Torre A', unidad: '402', etiqueta: 'Torre A · 402', activa: true, contacto_whatsapp: '+56911112222',
  })
  const cobro = (periodo, monto, vencimiento, estado = 'Pendiente') => db.collection('gastos_comunes').doc(`${CODIGO}_${periodo}`).set({
    condominio_id: 'parque-demo', codigo_unidad: CODIGO, periodo, unidad_etiqueta: 'Torre A · 402', concepto: 'Gasto común', monto, vencimiento, estado,
  })
  await cobro('2026-10', 45000, '2026-10-10', 'Pagado')
  await cobro('2026-11', 45000, '2026-11-10')
  await cobro('2026-12', 47500, '2026-12-20')
})

function montar(guion) {
  const ia = { maxTurnos: 6, responderConversacion: guion }
  const wa = waFalso()
  const conserje = crearConserje({ db, config, http: httpLey, ahora: () => AHORA, registro: silencio })
  const w = crearWebhook({ db, wa, ia, config, conserje, registro: silencio, ahora: () => AHORA })
  return { w, wa }
}

let contador = 0
async function escribir(w, de, cuerpo) {
  const body = { entry: [{ changes: [{ value: { messages: [{ id: `wamid.c${++contador}`, from: de, type: 'text', text: { body: cuerpo } }] } }] }] }
  const crudo = Buffer.from(JSON.stringify(body))
  const headers = { 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', SECRETO).update(crudo).digest('hex')}` }
  return w.manejar({ method: 'POST', body, rawBody: crudo, query: {}, headers, get: (h) => headers[h.toLowerCase()] })
}

const usar = (herramientas, nombre, entrada = {}) => herramientas.find((h) => h.definicion.name === nombre).ejecutar(entrada)

describe('armarSaldo (puro)', () => {
  const unidad = { etiqueta: 'Torre A · 402' }
  const url = 'https://x/cuenta'
  it('suma lo no pagado, separa lo vencido y lista cada período', () => {
    const t = armarSaldo(unidad, [
      { periodo: '2026-11', monto: 45000, vencimiento: '2026-11-10', estado: 'Pendiente' },
      { periodo: '2026-12', monto: 47500, vencimiento: '2026-12-20', estado: 'Pendiente' },
      { periodo: '2026-10', monto: 45000, vencimiento: '2026-10-10', estado: 'Pagado' },
    ], { hoy: '2026-12-15', urlCuenta: url })
    assert.match(t, /Saldo por pagar: \*\$92\.500\*/)
    assert.match(t, /noviembre de 2026: \$45\.000 \(vencido el 10-11-2026\)/)
    assert.match(t, /diciembre de 2026: \$47\.500 \(vence el 20-12-2026\)/)
    assert.match(t, /De eso, \$45\.000 está vencido/)
  })
  it('al día y sin cobros', () => {
    assert.match(armarSaldo(unidad, [{ periodo: '2026-10', monto: 45000, vencimiento: '2026-10-10', estado: 'Pagado' }], { hoy: '2026-12-15', urlCuenta: url }), /Estás al día/)
    assert.match(armarSaldo(unidad, [], { hoy: '2026-12-15', urlCuenta: url }), /todavía no ha cargado cobros/)
  })
  it('un comprobante en revisión sigue en el saldo y se explica', () => {
    const t = armarSaldo(unidad, [{ periodo: '2026-12', monto: 47500, vencimiento: '2026-12-20', estado: 'Comprobante enviado', comprobante_url: 'x' }], { hoy: '2026-12-15', urlCuenta: url })
    assert.match(t, /comprobante en revisión/)
    assert.match(t, /no se descuenta/)
  })
})

describe('citas.js (puro)', () => {
  const citables = [{ ref: 'R1', fuente: 'Reglamento de copropiedad', etiqueta: 'Artículo 12', texto: REGLAMENTO[0].texto }]
  it('acepta una respuesta con referencia y montos de herramientas', () => {
    const r = C.verificar('Sí puedes 🐶\n[[R1]]\nTu saldo es $92.500.', { citables, salidas: ['Saldo por pagar: *$92.500*'] })
    assert.deepEqual(r, { ok: true, problemas: [] })
  })
  it('rechaza un artículo que el buscador no devolvió, aunque se parezca', () => {
    assert.equal(C.verificar('Según el artículo 2, sí.', { citables }).ok, false)
    assert.equal(C.verificar('El art. 12 lo permite.', { citables }).ok, true)
    assert.equal(C.verificar('[[R7]]', { citables }).ok, false)
  })
  it('rechaza un monto inventado o recalculado', () => {
    assert.equal(C.verificar('Debes $90.000', { salidas: ['$45.000', '$47.500'] }).ok, false)
    assert.equal(C.verificar('Debes $45000', { salidas: ['$45.000'] }).ok, false)
  })
  it('insertarCitas pone el texto LITERAL, una vez por artículo, y el enlace', () => {
    const t = C.insertarCitas('Sí, con condiciones:\n[[R1]]\n[[R1]]', citables, { urlReglamento: 'https://x/reglamento' })
    assert.equal(t.split('Artículo 12').length - 1, 1)
    assert.ok(t.includes(`«${REGLAMENTO[0].texto}»`))
    assert.match(t, /Texto completo: https:\/\/x\/reglamento$/)
  })
  it('una cita larga se recorta sin dejar de ser un fragmento literal', () => {
    const largo = 'palabra '.repeat(400).trim()
    const bloque = C.bloqueCita({ fuente: 'Ley 21.442', etiqueta: 'Artículo 5', texto: largo })
    const dentro = bloque.slice(bloque.indexOf('«') + 1, bloque.lastIndexOf('…'))
    assert.ok(largo.startsWith(dentro))
    assert.ok(bloque.length < C.MAX_CITA + 80)
  })
})

describe('conserje por WhatsApp', () => {
  it('el vecino registrado recibe su saldo calculado desde Firestore', async () => {
    const { w, wa } = montar(async ({ herramientas }) => {
      const s = await usar(herramientas, 'mi_saldo', { unidad: '' })
      return `Hola! Esto es lo que tienes:\n${s}`
    })
    await escribir(w, VECINO, 'cuánto debo?')
    const t = wa.textos[0].texto
    assert.match(t, /Torre A · 402/)
    assert.match(t, /\$92\.500/)
    assert.match(t, /\/parque-demo\/cuenta/)
    assert.ok(!t.includes(CODIGO), 'el código de la unidad nunca viaja por el chat')
  })

  it('un número que no está registrado no ve ningún saldo', async () => {
    let salida
    const { w, wa } = montar(async ({ herramientas }) => {
      salida = await usar(herramientas, 'mi_saldo', { unidad: '' })
      return 'Tu número no está registrado.'
    })
    await escribir(w, EXTRANO, 'cuánto debe el 402?')
    assert.match(salida, /no está registrado/)
    assert.doesNotMatch(salida, /\$/)
    assert.equal(wa.textos[0].texto, 'Tu número no está registrado.')
  })

  it('una unidad desactivada deja de responder por ese número', async () => {
    await db.collection('cuentas_unidad').doc(CODIGO).update({ activa: false })
    let salida
    const { w } = montar(async ({ herramientas }) => { salida = await usar(herramientas, 'mi_saldo', { unidad: '' }); return 'ok' })
    await escribir(w, VECINO, 'mi saldo')
    assert.match(salida, /no está registrado/)
  })

  it('el reglamento se cita con el texto literal del edificio', async () => {
    let encontrado
    const { w, wa } = montar(async ({ herramientas }) => {
      encontrado = await usar(herramientas, 'buscar_reglamento', { consulta: '¿puedo tener perro?' })
      return 'Sí puedes tener mascota, con condiciones 🐶\n[[R1]]'
    })
    await escribir(w, VECINO, '¿puedo tener perro?')
    assert.match(encontrado, /\[\[R1\]\] Reglamento de copropiedad, Artículo 12/)
    const t = wa.textos[0].texto
    assert.ok(t.includes(`«${REGLAMENTO[0].texto}»`))
    assert.match(t, /Texto completo: https:\/\/edificia\.web\.app\/parque-demo\/reglamento/)
    assert.doesNotMatch(t, /\[\[R1\]\]/)
  })

  it('si el modelo inventa un artículo, se descarta y se manda el texto encontrado', async () => {
    const { w, wa } = montar(async ({ herramientas }) => {
      await usar(herramientas, 'buscar_reglamento', { consulta: 'ruidos de noche' })
      return 'El artículo 40 dice que después de las 23 h hay multa de $50.000.'
    })
    await escribir(w, VECINO, 'hasta qué hora se puede hacer ruido?')
    const t = wa.textos[0].texto
    assert.doesNotMatch(t, /artículo 40/)
    assert.doesNotMatch(t, /\$50\.000/)
    assert.ok(t.includes(REGLAMENTO[1].texto))
  })

  it('si el modelo inventa un monto sin consultar, no sale nada inventado', async () => {
    const { w, wa } = montar(async () => 'Debes $120.000, págalo pronto.')
    await escribir(w, VECINO, 'cuánto debo')
    assert.doesNotMatch(wa.textos[0].texto, /\$120\.000/)
    assert.match(wa.textos[0].texto, /administración/)
  })

  it('sin reglamento publicado, contesta con la Ley 21.442', async () => {
    await db.collection('condominios').doc('parque-demo').collection('documentos').doc('reglamento').update({ publico: false })
    let encontrado
    const { w, wa } = montar(async ({ herramientas }) => {
      encontrado = await usar(herramientas, 'buscar_reglamento', { consulta: 'estoy obligado a pagar gastos comunes' })
      return 'Sí:\n[[R1]]'
    })
    await escribir(w, VECINO, 'tengo que pagar gastos comunes?')
    assert.doesNotMatch(encontrado, /Reglamento de copropiedad/)
    assert.match(wa.textos[0].texto, /Ley 21\.442 · Artículo 5/)
  })

  it('un turno siguiente puede volver sobre lo ya citado y los montos ya dados', async () => {
    let turno = 0
    const { w, wa } = montar(async ({ herramientas }) => {
      turno += 1
      if (turno === 1) {
        await usar(herramientas, 'buscar_reglamento', { consulta: 'mascotas' })
        const s = await usar(herramientas, 'mi_saldo', { unidad: 'Torre A · 402' })
        return `[[R1]]\n${s}`
      }
      return 'Como te dije, el art. 12 lo permite y lo vencido son $45.000.\n[[R1]]'
    })
    await escribir(w, VECINO, 'mascotas y saldo')
    await escribir(w, VECINO, 'me repites?')
    const t = wa.textos[1].texto
    assert.match(t, /art\. 12 lo permite y lo vencido son \$45\.000/)
    assert.ok(t.includes(REGLAMENTO[0].texto))
    const conv = (await db.collection('conversaciones_whatsapp').doc(VECINO).get()).data()
    assert.equal(conv.citables[0].ref, 'R1')
    assert.ok(conv.montos.includes('$45.000'))
  })
})
