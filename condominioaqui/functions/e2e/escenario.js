// Prueba de punta a punta con el emulador de Functions: las funciones REALES (index.js) se
// disparan cuando este script escribe en Firestore, y llaman a un servidor que se hace pasar
// por la Graph API de Meta. Lo que se verifica es lo que ningún test unitario puede: que los
// disparadores estén bien conectados, con los nombres de colección y campos reales.
const http = require('http')
const crypto = require('crypto')
const admin = require('firebase-admin')

const PUERTO_META = 9876
const PROYECTO = process.env.GCLOUD_PROJECT || 'demo-condominio-e2e'
admin.initializeApp({ projectId: PROYECTO })
const db = admin.firestore()

const recibidos = []
const servidor = http.createServer((req, res) => {
  let cuerpo = ''
  req.on('data', (c) => { cuerpo += c })
  req.on('end', () => {
    recibidos.push({ url: req.url, auth: req.headers.authorization, cuerpo: JSON.parse(cuerpo || '{}') })
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ messages: [{ id: `wamid.e2e${recibidos.length}` }] }))
  })
})

const espera = (ms) => new Promise((r) => setTimeout(r, ms))
async function hasta(condicion, descripcion, ms = 40000) {
  const limite = Date.now() + ms
  while (Date.now() < limite) {
    const v = await condicion()
    if (v) return v
    await espera(300)
  }
  throw new Error(`Tiempo agotado esperando: ${descripcion}`)
}

const resultados = []
async function paso(nombre, fn) {
  try { await fn(); resultados.push(true); console.log('✔', nombre) }
  catch (e) { resultados.push(false); console.log('✖', nombre, '→', e.message) }
}
const plantillas = (nombre) => recibidos.filter((r) => r.cuerpo.template?.name === nombre)
const libro = async (clave) => (await db.collection('avisos_whatsapp').doc(clave).get()).data()

async function principal() {
  await new Promise((r) => servidor.listen(PUERTO_META, '127.0.0.1', r))
  await db.collection('condominios').doc('parque-demo').set({ nombre: 'Parque Demo' })
  await db.collection('cuentas_unidad').doc('K7M2XQ9P4R3T').set({ condominio_id: 'parque-demo', activa: true, contacto_whatsapp: '+56911112222' })
  await db.collection('cuentas_unidad').doc('H4N8WZ3C6D2F').set({ condominio_id: 'parque-demo', activa: true })

  await paso('crear una solicitud dispara el aviso "reporte recibido" (con la plantilla, el número y el token)', async () => {
    await db.collection('solicitudes').doc('sol1').set({
      condominio_id: 'parque-demo', categoria: 'Ascensor_detenido', numero_ticket: '482173', estado: 'Pendiente',
      contacto_residente: '+56912345678', fecha_creacion: admin.firestore.FieldValue.serverTimestamp(),
    })
    await hasta(() => plantillas('ca_reporte_recibido').length === 1, 'aviso de reporte recibido')
    const e = plantillas('ca_reporte_recibido')[0]
    assert.equal(e.cuerpo.to, '56912345678')
    assert.equal(e.auth, 'Bearer token-de-prueba')
    assert.match(e.url, /^\/v23\.0\/123456789\/messages$/)
    assert.equal(e.cuerpo.template.language.code, 'es_CL')
    const p = e.cuerpo.template.components[0].parameters.map((x) => x.text)
    assert.deepEqual(p.slice(1), ['Parque Demo', '482 173', 'https://condominioaqui-7be45.web.app/parque-demo/estado'])
    await hasta(async () => (await libro('reporte_creado_sol1'))?.estado === 'enviado', 'libro en enviado')
  })

  await paso('pasar la solicitud a Resuelto dispara "reporte resuelto"; un cambio cualquiera no', async () => {
    await db.collection('solicitudes').doc('sol1').update({ estado: 'En Proceso' })
    await espera(1500)
    assert.equal(plantillas('ca_reporte_resuelto').length, 0)
    await db.collection('solicitudes').doc('sol1').update({ estado: 'Resuelto' })
    await hasta(() => plantillas('ca_reporte_resuelto').length === 1, 'aviso de resuelto')
  })

  await paso('una solicitud sin teléfono queda "omitida" y no llama a Meta', async () => {
    const antes = recibidos.length
    await db.collection('solicitudes').doc('sol2').set({
      condominio_id: 'parque-demo', categoria: 'Otro', numero_ticket: '111222', estado: 'Pendiente',
      contacto_residente: '', fecha_creacion: admin.firestore.FieldValue.serverTimestamp(),
    })
    await hasta(async () => (await libro('reporte_creado_sol2'))?.estado === 'omitido', 'libro omitido')
    assert.equal(recibidos.length, antes)
  })

  await paso('un cobro para una unidad con teléfono avisa; para una sin teléfono se omite', async () => {
    const base = { condominio_id: 'parque-demo', periodo: '2026-12', concepto: 'Gasto común', monto: 41500, estado: 'Pendiente', vencimiento: '2099-12-18' }
    await db.collection('gastos_comunes').doc('K7M2XQ9P4R3T_2026-12').set({ ...base, codigo_unidad: 'K7M2XQ9P4R3T', unidad_etiqueta: 'Torre A · 101' })
    await db.collection('gastos_comunes').doc('H4N8WZ3C6D2F_2026-12').set({ ...base, codigo_unidad: 'H4N8WZ3C6D2F', unidad_etiqueta: 'Torre A · 102' })
    await hasta(() => plantillas('ca_cobro_emitido').length === 1, 'aviso de cobro')
    const p = plantillas('ca_cobro_emitido')[0].cuerpo.template.components[0].parameters.map((x) => x.text)
    assert.equal(plantillas('ca_cobro_emitido')[0].cuerpo.to, '56911112222')
    assert.deepEqual(p, ['Parque Demo', 'diciembre de 2026', 'Torre A · 101', '$41.500', '18-12-2099', 'https://condominioaqui-7be45.web.app/parque-demo/cuenta'])
    await hasta(async () => (await libro('cobro_emitido_H4N8WZ3C6D2F_2026-12'))?.estado === 'omitido', 'cobro sin contacto omitido')
  })

  await paso('aprobar un comprobante avisa "pago confirmado"; rechazarlo avisa con el motivo', async () => {
    const ref = db.collection('gastos_comunes').doc('K7M2XQ9P4R3T_2026-12')
    await ref.update({ estado: 'Comprobante enviado', comprobante_url: 'https://res.cloudinary.com/x/c.jpg' })
    await ref.update({ estado: 'Pendiente', motivo_rechazo: 'El monto no coincide', actualizado_en: admin.firestore.FieldValue.serverTimestamp() })
    await hasta(() => plantillas('ca_comprobante_rechazado').length === 1, 'aviso de rechazo')
    assert.equal(plantillas('ca_comprobante_rechazado')[0].cuerpo.template.components[0].parameters[3].text, 'El monto no coincide')
    await ref.update({ estado: 'Comprobante enviado' })
    await ref.update({ estado: 'Pagado', pagado_el: '2026-12-11', actualizado_en: admin.firestore.FieldValue.serverTimestamp() })
    await hasta(() => plantillas('ca_comprobante_aprobado').length === 1, 'aviso de aprobación')
  })

  await paso('cada evento produjo exactamente un mensaje (sin duplicados)', async () => {
    await espera(2000)
    const por = (n) => plantillas(n).length
    assert.deepEqual([por('ca_reporte_recibido'), por('ca_reporte_resuelto'), por('ca_cobro_emitido'), por('ca_comprobante_rechazado'), por('ca_comprobante_aprobado')], [1, 1, 1, 1, 1])
  })

  // El webhook real, a través del emulador de Functions (con firma de Meta)
  const baseFunciones = `http://127.0.0.1:5001/${PROYECTO}/us-central1`
  const firmar = (cuerpo) => `sha256=${crypto.createHmac('sha256', 'app-secret-de-prueba').update(cuerpo).digest('hex')}`

  await paso('webhook GET: el desafío de Meta se responde solo con el token correcto', async () => {
    const ok = await fetch(`${baseFunciones}/webhook?hub.mode=subscribe&hub.verify_token=verifica-de-prueba&hub.challenge=777`)
    assert.equal(ok.status, 200)
    assert.equal(await ok.text(), '777')
    assert.equal((await fetch(`${baseFunciones}/webhook?hub.mode=subscribe&hub.verify_token=malo&hub.challenge=1`)).status, 403)
  })

  await paso('webhook POST: sin firma → 403; con firma, el residente consulta su ticket y recibe la respuesta', async () => {
    await db.collection('tickets_condominio').doc('482173').set({ condominio_id: 'parque-demo', categoria: 'Ascensor_detenido', estado: 'Resuelto', fecha_creacion: new Date('2026-12-05T15:00:00Z') })
    const cuerpo = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: 'wamid.in1', from: '56912345678', type: 'text', text: { body: 'hola, el 482 173?' } }] } }] }] })
    const sinFirma = await fetch(`${baseFunciones}/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cuerpo })
    assert.equal(sinFirma.status, 403)
    const antes = recibidos.length
    const ok = await fetch(`${baseFunciones}/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': firmar(cuerpo) }, body: cuerpo })
    assert.equal(ok.status, 200)
    const respuesta = recibidos.slice(antes).find((r) => r.cuerpo.type === 'text')
    assert.ok(respuesta, 'el bot contestó por WhatsApp')
    assert.equal(respuesta.cuerpo.to, '56912345678')
    assert.match(respuesta.cuerpo.text.body, /Reporte 482 173/)
    assert.match(respuesta.cuerpo.text.body, /Resuelto/)
    // reintento de Meta con el mismo id: no se vuelve a contestar
    const n = recibidos.length
    await fetch(`${baseFunciones}/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': firmar(cuerpo) }, body: cuerpo })
    assert.equal(recibidos.length, n)
  })

  await paso('/ia/estado responde y no expone el gasto; la clave "apagada" deja la IA fuera', async () => {
    const r = await fetch(`${baseFunciones}/ia/estado`)
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { activa: false })
    const c = await fetch(`${baseFunciones}/ia/clasificar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ descripcion: 'ascensor roto' }) })
    assert.deepEqual(await c.json(), { sugerencia: null })
  })

  await paso('/salud cuenta los envíos desde el libro', async () => {
    const r = await fetch(`${baseFunciones}/salud`)
    const d = await r.json()
    assert.equal(r.status, 200)
    assert.equal(d.ok, true)
    assert.ok(d.conteo.enviado >= 5)
    assert.ok(d.conteo.omitido >= 2)
  })

  servidor.close()
  const bien = resultados.filter(Boolean).length
  console.log(`\n${bien}/${resultados.length} pasos`)
  process.exit(bien === resultados.length ? 0 : 1)
}

const assert = require('node:assert/strict')
principal().catch((e) => { console.error(e); process.exit(1) })
