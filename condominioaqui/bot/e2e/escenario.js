// Prueba de punta a punta del bot: los archivos REALES de api/ atendiendo peticiones HTTP
// reales, contra los emuladores de Firestore y de Auth, y un servidor que imita a la Graph API
// de Meta. Cubre lo que ninguna prueba unitaria puede: el cableado completo (cuerpo crudo y
// firma, tokens de Firebase Auth de verdad, reescrituras, variables de entorno).
//
// Lo que NO cubre: el entorno de Vercel en sí. El servidor local emula las reescrituras de
// vercel.json y entrega a cada función el mismo IncomingMessage que Vercel entrega.
const http = require('http')
const crypto = require('crypto')
const path = require('path')
const assert = require('node:assert/strict')

const PUERTO_META = 9876
const PUERTO_APP = 9877
const PROYECTO = process.env.GCLOUD_PROJECT || 'demo-condominio-bot-e2e'

Object.assign(process.env, {
  FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI: 'no-se-usa-con-el-emulador',
  WHATSAPP_TOKEN: 'token-de-prueba',
  WHATSAPP_PHONE_NUMBER_ID: '123456789',
  WHATSAPP_API_BASE: `http://127.0.0.1:${PUERTO_META}`,
  WHATSAPP_APP_SECRET: 'app-secret-de-prueba',
  WHATSAPP_VERIFY_TOKEN: 'verifica-de-prueba',
  ANTHROPIC_API_KEY: 'apagada',
  CRON_SECRET: 'secreto-del-cron',
  URL_BASE: 'https://condominioaqui-7be45.web.app',
})

const admin = require('firebase-admin')
const { servir } = require('../src/app')
admin.initializeApp({ projectId: PROYECTO })
const db = admin.firestore()

// ── Meta falso ──
const recibidos = []
const meta = http.createServer((req, res) => {
  let cuerpo = ''
  req.on('data', (c) => { cuerpo += c })
  req.on('end', () => {
    recibidos.push({ url: req.url, auth: req.headers.authorization, cuerpo: JSON.parse(cuerpo || '{}') })
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ messages: [{ id: `wamid.e2e${recibidos.length}` }] }))
  })
})

// ── La app: las funciones reales de api/, con las reescrituras de vercel.json ──
const vercel = require('../vercel.json')
const archivos = ['webhook', 'ia', 'salud', 'notificar', 'barrido']
const funciones = Object.fromEntries(archivos.map((n) => [n, require(path.join('..', 'api', `${n}.js`))]))

function resolver(urlTexto) {
  const url = new URL(urlTexto, 'http://x')
  for (const r of vercel.rewrites) {
    const patron = new RegExp(`^${r.source.replace(/:(\w+)/g, '([^/]+)')}$`)
    const m = patron.exec(url.pathname)
    if (m) {
      const destino = new URL(r.destination.replace(/:(\w+)/g, m[1]), 'http://x')
      return { nombre: path.basename(destino.pathname), query: Object.fromEntries(destino.searchParams) }
    }
  }
  const m = /^\/api\/(\w+)$/.exec(url.pathname)
  return m && funciones[m[1]] ? { nombre: m[1], query: {} } : null
}

const app = http.createServer((req, res) => {
  const destino = resolver(req.url)
  if (!destino) { res.statusCode = 404; return res.end('no existe') }
  // Vercel entrega los parámetros de la reescritura en req.query; el cuerpo queda sin tocar.
  req.query = destino.query
  return funciones[destino.nombre](req, res)
})

// ── Utilidades ──
const base = `http://127.0.0.1:${PUERTO_APP}`
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
async function hasta(condicion, descripcion, ms = 15000) {
  const limite = Date.now() + ms
  while (Date.now() < limite) {
    const v = await condicion()
    if (v) return v
    await espera(200)
  }
  throw new Error(`Tiempo agotado esperando: ${descripcion}`)
}
const plantillas = (n) => recibidos.filter((r) => r.cuerpo.template?.name === n)
const post = (ruta, cuerpo, token) =>
  fetch(`${base}${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(cuerpo) })
const firmar = (texto) => `sha256=${crypto.createHmac('sha256', 'app-secret-de-prueba').update(texto).digest('hex')}`

async function tokenDe(uid) {
  await admin.auth().createUser({ uid }).catch(() => {})
  const custom = await admin.auth().createCustomToken(uid)
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST
  const r = await fetch(`http://${host}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }),
  })
  return (await r.json()).idToken
}

const resultados = []
async function paso(nombre, fn) {
  try { await fn(); resultados.push(true); console.log('✔', nombre) }
  catch (e) { resultados.push(false); console.log('✖', nombre, '→', e.message) }
}

async function principal() {
  await new Promise((r) => meta.listen(PUERTO_META, '127.0.0.1', r))
  await new Promise((r) => app.listen(PUERTO_APP, '127.0.0.1', r))

  await db.doc('condominios/parque-demo').set({ nombre: 'Parque Demo' })
  await db.doc('condominios/otro').set({ nombre: 'Otro' })
  await db.doc('usuarios_condominio/admin').set({ rol: 'ADMINISTRADOR', condominio_id: 'parque-demo' })
  await db.doc('usuarios_condominio/adminOtro').set({ rol: 'ADMINISTRADOR', condominio_id: 'otro' })
  await db.doc('cuentas_unidad/K7M2XQ9P4R3T').set({ condominio_id: 'parque-demo', activa: true, contacto_whatsapp: '+56911112222' })
  const tokenAdmin = await tokenDe('admin')
  const tokenOtro = await tokenDe('adminOtro')
  const ID = 'AbCdEfGhIjKlMnOpQrSt'
  const ahora = admin.firestore.FieldValue.serverTimestamp()

  await paso('residente sin cuenta: /api/notificar manda el aviso de "reporte recibido" al teléfono GUARDADO', async () => {
    await db.doc(`solicitudes/${ID}`).set({ condominio_id: 'parque-demo', categoria: 'Ascensor_detenido', numero_ticket: '482173', estado: 'Pendiente', contacto_residente: '+56912345678', fecha_creacion: ahora })
    const r = await post('/api/notificar', { tipo: 'reporte_creado', id: ID, para: '56900000000' })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { resultado: 'enviado' })
    const e = plantillas('ca_reporte_recibido')
    assert.equal(e.length, 1)
    assert.equal(e[0].cuerpo.to, '56912345678')
    assert.equal(e[0].auth, 'Bearer token-de-prueba')
    assert.match(e[0].url, /^\/v23\.0\/123456789\/messages$/)
    assert.deepEqual(e[0].cuerpo.template.components[0].parameters.slice(1).map((p) => p.text), ['Parque Demo', '482 173', 'https://condominioaqui-7be45.web.app/parque-demo/estado'])
  })

  await paso('repetir la llamada no manda un segundo mensaje', async () => {
    assert.equal((await (await post('/api/notificar', { tipo: 'reporte_creado', id: ID })).json()).resultado, 'saltado')
    assert.equal(plantillas('ca_reporte_recibido').length, 1)
  })

  await paso('el personal sin sesión recibe 401; con un token de otro condominio, 403', async () => {
    await db.doc(`solicitudes/${ID}`).update({ estado: 'Resuelto', fecha_cierre: ahora })
    assert.equal((await post('/api/notificar', { tipo: 'reporte_resuelto', id: ID })).status, 401)
    assert.equal((await post('/api/notificar', { tipo: 'reporte_resuelto', id: ID }, 'token-falso')).status, 401)
    assert.equal((await post('/api/notificar', { tipo: 'reporte_resuelto', id: ID }, tokenOtro)).status, 403)
    assert.equal(plantillas('ca_reporte_resuelto').length, 0)
  })

  await paso('con un token de Firebase Auth REAL del condominio, "reporte resuelto" sale una vez', async () => {
    const r = await post('/api/notificar', { tipo: 'reporte_resuelto', id: ID }, tokenAdmin)
    assert.deepEqual(await r.json(), { resultado: 'enviado' })
    assert.equal(plantillas('ca_reporte_resuelto').length, 1)
  })

  await paso('cobranza: cobro emitido y comprobante aprobado, solo por la administración', async () => {
    const base = { condominio_id: 'parque-demo', codigo_unidad: 'K7M2XQ9P4R3T', periodo: '2026-12', unidad_etiqueta: 'Torre A · 101', concepto: 'Gasto común', monto: 41500, vencimiento: '2099-12-18', estado: 'Pendiente' }
    await db.doc('gastos_comunes/K7M2XQ9P4R3T_2026-12').set({ ...base, fecha_creacion: ahora })
    const emitido = await post('/api/notificar', { tipo: 'cobros_emitidos', ids: ['K7M2XQ9P4R3T_2026-12'] }, tokenAdmin)
    assert.deepEqual((await emitido.json()).resultado, { enviado: 1 })
    const p = plantillas('ca_cobro_emitido')[0].cuerpo.template.components[0].parameters.map((x) => x.text)
    assert.deepEqual(p, ['Parque Demo', 'diciembre de 2026', 'Torre A · 101', '$41.500', '18-12-2099', 'https://condominioaqui-7be45.web.app/parque-demo/cuenta'])
    await db.doc('gastos_comunes/K7M2XQ9P4R3T_2026-12').update({ estado: 'Pagado', comprobante_url: 'https://res.cloudinary.com/x/c.jpg', actualizado_en: ahora })
    assert.deepEqual(await (await post('/api/notificar', { tipo: 'comprobante_revisado', id: 'K7M2XQ9P4R3T_2026-12' }, tokenAdmin)).json(), { resultado: 'enviado' })
    assert.equal(plantillas('ca_comprobante_aprobado').length, 1)
  })

  await paso('webhook GET: el desafío de Meta (por la reescritura /webhook) solo con el token correcto', async () => {
    const ok = await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=verifica-de-prueba&hub.challenge=777`)
    assert.equal(ok.status, 200)
    assert.equal(await ok.text(), '777')
    assert.equal((await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=malo&hub.challenge=1`)).status, 403)
  })

  await paso('webhook POST: sin firma 403; con la firma de los bytes EXACTOS, contesta; un reintento no se contesta de nuevo', async () => {
    await db.doc('tickets_condominio/482173').set({ condominio_id: 'parque-demo', categoria: 'Ascensor_detenido', estado: 'Resuelto', fecha_creacion: new Date('2026-12-05T15:00:00Z') })
    // Espacios y orden raros a propósito: si el cuerpo se parseara y re-serializara, la firma no calzaría.
    const cuerpo = '{"entry": [{"changes":[{"value": {"metadata":{"phone_number_id":"123456789"},"messages":[{"id":"wamid.in1","from":"56912345678","type":"text","text":{"body":"hola, el 482 173?"}}]}}]}]}'
    const cabeceras = { 'Content-Type': 'application/json' }
    assert.equal((await fetch(`${base}/webhook`, { method: 'POST', headers: cabeceras, body: cuerpo })).status, 403)
    assert.equal((await fetch(`${base}/webhook`, { method: 'POST', headers: { ...cabeceras, 'X-Hub-Signature-256': firmar(cuerpo.replace('482 173', '999 999')) }, body: cuerpo })).status, 403)
    const antes = recibidos.length
    const ok = await fetch(`${base}/webhook`, { method: 'POST', headers: { ...cabeceras, 'X-Hub-Signature-256': firmar(cuerpo) }, body: cuerpo })
    assert.equal(ok.status, 200)
    const respuesta = recibidos.slice(antes).find((r) => r.cuerpo.type === 'text')
    assert.ok(respuesta, 'el bot contestó por WhatsApp')
    assert.equal(respuesta.cuerpo.to, '56912345678')
    assert.match(respuesta.cuerpo.text.body, /Reporte 482 173/)
    const n = recibidos.length
    await fetch(`${base}/webhook`, { method: 'POST', headers: { ...cabeceras, 'X-Hub-Signature-256': firmar(cuerpo) }, body: cuerpo })
    assert.equal(recibidos.length, n)
  })

  await paso('/ia/estado (reescritura) no expone el gasto; /ia/clasificar sin clave responde "sin sugerencia"', async () => {
    const e = await fetch(`${base}/ia/estado`)
    assert.deepEqual(await e.json(), { activa: false })
    const c = await post('/ia/clasificar', { descripcion: 'ascensor roto' })
    assert.deepEqual(await c.json(), { sugerencia: null })
    assert.equal((await fetch(`${base}/ia/otra`, { method: 'POST' })).status, 404)
  })

  await paso('barrido: recupera un reporte que la app NUNCA avisó, y exige el secreto', async () => {
    const ID2 = 'ZyXwVuTsRqPoNmLkJiHg'
    await db.doc(`solicitudes/${ID2}`).set({ condominio_id: 'parque-demo', categoria: 'Otro', numero_ticket: '555666', estado: 'Pendiente', contacto_residente: '+56987654321', fecha_creacion: ahora })
    assert.equal((await fetch(`${base}/api/barrido`)).status, 401)
    assert.equal((await fetch(`${base}/api/barrido`, { headers: { Authorization: 'Bearer malo' } })).status, 401)
    const antes = plantillas('ca_reporte_recibido').length
    const r = await fetch(`${base}/api/barrido?horas=6`, { headers: { Authorization: 'Bearer secreto-del-cron' } })
    assert.equal(r.status, 200)
    assert.equal((await r.json()).ventana_horas, 6)
    assert.equal(plantillas('ca_reporte_recibido').length, antes + 1)
    const otra = await (await fetch(`${base}/api/barrido`, { headers: { Authorization: 'Bearer secreto-del-cron' } })).json()
    assert.equal(otra.enviado, 0, 'repasar no duplica nada')
  })

  await paso('/salud cuenta los envíos desde el libro', async () => {
    const r = await fetch(`${base}/salud`)
    const d = await r.json()
    assert.equal(r.status, 200)
    assert.equal(d.ok, true)
    assert.ok(d.conteo.enviado >= 5)
  })

  await paso('sin las variables de entorno requeridas, un 503 genérico (sin filtrar nada) y no un 500', async () => {
    const s = http.createServer(servir('webhook', {}))
    await new Promise((r) => s.listen(0, '127.0.0.1', r))
    const r = await fetch(`http://127.0.0.1:${s.address().port}/`)
    assert.equal(r.status, 503)
    assert.deepEqual(await r.json(), { error: 'Configuración incompleta' })
    s.close()
  })

  meta.close()
  app.close()
  const bien = resultados.filter(Boolean).length
  console.log(`\n${bien}/${resultados.length} pasos`)
  process.exit(bien === resultados.length ? 0 : 1)
}

principal().catch((e) => { console.error(e); process.exit(1) })
