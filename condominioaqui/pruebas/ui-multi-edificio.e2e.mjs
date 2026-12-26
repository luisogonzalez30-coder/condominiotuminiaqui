// Prueba de interfaz de punta a punta de "varios edificios por administrador".
//
//   npm run probar:ui          (necesita Chromium de Playwright; ver nota abajo)
//
// Levanta, todo en local y sin tocar ningún proyecto real:
//   - los emuladores de Firestore y de Auth, con las REGLAS REALES de firestore.rules,
//   - el endpoint real de bot/api/condominios.js,
//   - la app compilada contra esos emuladores,
// y maneja un navegador: entra como administrador de dos edificios, comprueba que cada edificio
// muestra SOLO sus datos, cambia de uno a otro y da de alta uno nuevo desde el formulario.
//
// Playwright no es dependencia del proyecto (pesa mucho): se busca el instalado en el sistema.

import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const requireBot = createRequire(path.join(raiz, 'bot', 'package.json'))
const admin = requireBot('firebase-admin')
let chromium
try {
  chromium = createRequire(import.meta.url)('playwright').chromium
} catch {
  console.error('No se encontró Playwright. Instálalo (npm i -g playwright) o corre este archivo donde ya esté.')
  process.exit(2)
}

const PROYECTO = process.env.GCLOUD_PROJECT || 'demo-condominio'
const PUERTO_BOT = 9877
const PUERTO_APP = 4174
const URL_APP = `http://127.0.0.1:${PUERTO_APP}`

// ── 1. La API real del bot (solo /api/condominios), con CORS hacia la app local ──
Object.assign(process.env, {
  FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI: 'solo-emulador',
  ORIGENES_EXTRA: URL_APP,
})
const alta = requireBot('./api/condominios.js')
const servidorBot = createServer((req, res) => alta(req, res))

// ── 2. Datos de partida ──
admin.initializeApp({ projectId: PROYECTO })
const db = admin.firestore()
async function sembrar() {
  const condominio = (id, nombre) => db.doc(`condominios/${id}`).set({ nombre, color_primario: '#0f766e', torres: [{ nombre: 'Torre A', pisos: 2, unidades_por_piso: 2 }], espacios_comunes: ['Hall'] })
  await condominio('torres-a', 'Torres del Sol')
  await condominio('torres-b', 'Parque Los Robles')
  await condominio('ajeno', 'Edificio de otro cliente')
  const usuario = await admin.auth().createUser({ email: 'admin@demo.cl', password: 'demo1234', displayName: 'Administradora' })
  await db.doc(`usuarios_condominio/${usuario.uid}`).set({
    nombre: 'Administradora', correo: 'admin@demo.cl', rol: 'ADMINISTRADOR', area: 'todos',
    condominio_id: 'torres-a', condominios_ids: ['torres-a', 'torres-b'],
  })
  // La tarjeta del panel muestra `direccion_texto`: es lo que distingue una solicitud de otra.
  const solicitud = (id, cond, referencia) => db.doc(`solicitudes/${id}`).set({
    categoria: 'Filtracion_techumbre', ubicacion: { tipo: 'espacio_comun', espacio_comun: 'Hall' }, estado: 'Pendiente',
    condominio_id: cond, area: 'Mantención y Obras', nivel_gravedad: 'Alta', direccion_texto: referencia,
    nombre_residente: 'Vecino', fecha_creacion: new Date(),
  })
  await solicitud('sa1', 'torres-a', 'Referencia ALFA')
  await solicitud('sb1', 'torres-b', 'Referencia BETA uno')
  await solicitud('sb2', 'torres-b', 'Referencia BETA dos')
  await solicitud('sx1', 'ajeno', 'Referencia AJENA')
  return usuario.uid
}

// ── 3. La app, compilada contra los emuladores ──
function compilarApp(salida) {
  const env = {
    ...process.env,
    VITE_USE_FIREBASE_EMULATORS: 'true',
    VITE_FIREBASE_API_KEY: 'x', VITE_FIREBASE_AUTH_DOMAIN: 'x.firebaseapp.com', VITE_FIREBASE_PROJECT_ID: PROYECTO,
    VITE_FIREBASE_STORAGE_BUCKET: 'x.appspot.com', VITE_FIREBASE_MESSAGING_SENDER_ID: '1', VITE_FIREBASE_APP_ID: '1:1:web:1',
    VITE_URL_BOT: `http://127.0.0.1:${PUERTO_BOT}`,
  }
  execFileSync('npx', ['vite', 'build', '--outDir', salida, '--emptyOutDir'], { cwd: raiz, env, stdio: 'pipe' })
}

// El menú de edificios (la página tiene además <select> nativos con sus propios <option>).
const menu = (pagina) => pagina.getByRole('listbox', { name: 'Tus edificios' })

const pasos = []
async function paso(nombre, fn) {
  try { await fn(); pasos.push(true); console.log('✔', nombre) } catch (e) { pasos.push(false); console.log('✖', nombre, '→', e.message.split('\n')[0]) }
}

async function principal() {
  const salida = mkdtempSync(path.join(tmpdir(), 'edificia-ui-'))
  let preview
  let navegador
  try {
    await new Promise((r) => servidorBot.listen(PUERTO_BOT, '127.0.0.1', r))
    const uid = await sembrar()
    compilarApp(salida)
    preview = spawn('npx', ['vite', 'preview', '--outDir', salida, '--port', String(PUERTO_APP), '--strictPort', '--host', '127.0.0.1'], { cwd: raiz, stdio: 'ignore' })
    await new Promise((r) => setTimeout(r, 4000))

    navegador = await chromium.launch()
    const pagina = await navegador.newPage({ viewport: { width: 1100, height: 800 } })
    const errores = []
    pagina.on('pageerror', (e) => errores.push(e.message))

    await paso('el administrador entra y ve el edificio de origen, con SOLO sus solicitudes', async () => {
      await pagina.goto(`${URL_APP}/login`)
      await pagina.fill('input[type=email]', 'admin@demo.cl')
      await pagina.fill('input[type=password]', 'demo1234')
      await pagina.click('button[type=submit]')
      // El administrador entra al Inicio; las solicitudes se ven en Reportes.
      await pagina.waitForURL('**/panel/inicio', { timeout: 15000 })
      await pagina.getByRole('link', { name: 'Reportes' }).first().click()
      await pagina.waitForURL('**/panel/administracion', { timeout: 15000 })
      await pagina.getByRole('heading', { name: 'Torres del Sol' }).waitFor({ timeout: 15000 })
      await pagina.getByText('Referencia ALFA').waitFor({ timeout: 15000 })
      assert.equal(await pagina.getByText('Referencia BETA').count(), 0, 'no debe verse la solicitud del otro edificio')
      assert.equal(await pagina.getByText('Referencia AJENA').count(), 0, 'no debe verse la solicitud de otro cliente')
    })

    await paso('el selector lista sus dos edificios y NO el de otro cliente', async () => {
      await pagina.getByRole('button', { name: /Torres del Sol/ }).click()
      await menu(pagina).getByRole('option', { name: /Parque Los Robles/ }).waitFor()
      const opciones = await menu(pagina).getByRole('option').allInnerTexts()
      assert.equal(opciones.length, 2, `opciones: ${JSON.stringify(opciones)}`)
      assert.equal(await pagina.getByText('Edificio de otro cliente').count(), 0)
    })

    await paso('al cambiar de edificio, la pantalla muestra solo los datos del nuevo', async () => {
      await menu(pagina).getByRole('option', { name: /Parque Los Robles/ }).click()
      await pagina.getByRole('heading', { name: 'Parque Los Robles' }).waitFor({ timeout: 15000 })
      await pagina.getByText('Referencia BETA uno').waitFor({ timeout: 15000 })
      await pagina.getByText('Referencia BETA dos').waitFor()
      assert.equal(await pagina.getByText('Referencia ALFA').count(), 0, 'no debe quedar la solicitud del edificio anterior')
    })

    await paso('recargar la página recuerda el edificio elegido', async () => {
      await pagina.reload()
      await pagina.getByRole('heading', { name: 'Parque Los Robles' }).waitFor({ timeout: 15000 })
    })

    await paso('formulario: valida antes de enviar', async () => {
      await pagina.getByRole('button', { name: /Parque Los Robles/ }).click()
      await pagina.getByRole('button', { name: /Agregar edificio/ }).click()
      await pagina.getByRole('dialog').waitFor()
      await pagina.getByRole('button', { name: 'Crear edificio' }).click()
      await pagina.getByRole('alert').waitFor()
      assert.match(await pagina.getByRole('alert').innerText(), /nombre/i)
    })

    await paso('formulario: da de alta un edificio, queda en la lista y pasa a ser el activo', async () => {
      await pagina.getByLabel('Nombre', { exact: true }).first().fill('Condominio Los Álamos')
      assert.equal(await pagina.locator('input[placeholder="los-alerces"]').inputValue(), 'condominio-los-alamos')
      await pagina.locator('label:has-text("Pisos") input').first().fill('5')
      await pagina.locator('label:has-text("Por piso") input').first().fill('4')
      await pagina.getByLabel('Piscina').check()
      await pagina.getByRole('button', { name: 'Crear edificio' }).click()
      await pagina.getByRole('heading', { name: 'Condominio Los Álamos' }).waitFor({ timeout: 20000 })
      await pagina.getByRole('button', { name: /Condominio Los Álamos/ }).click()
      const opciones = await menu(pagina).getByRole('option').allInnerTexts()
      assert.equal(opciones.length, 3, `opciones: ${JSON.stringify(opciones)}`)
    })

    await paso('en Firestore: el edificio existe con lo ingresado y el perfil tiene los 3', async () => {
      const c = (await db.doc('condominios/condominio-los-alamos').get()).data()
      assert.equal(c.creado_por, uid)
      assert.deepEqual(c.torres, [{ nombre: 'Torre A', pisos: 5, unidades_por_piso: 4 }])
      assert.equal(c.instalaciones.tiene_piscina, true)
      assert.deepEqual((await db.doc(`usuarios_condominio/${uid}`).get()).data().condominios_ids, ['torres-a', 'torres-b', 'condominio-los-alamos'])
    })

    await paso('el link de residentes del edificio nuevo abre (la portada lo encuentra)', async () => {
      const p2 = await navegador.newPage()
      await p2.goto(`${URL_APP}/condominio-los-alamos`)
      await p2.getByText('Condominio Los Álamos').first().waitFor({ timeout: 15000 })
      await p2.close()
    })

    // ── Carga masiva de teléfonos, en el edificio recién creado (5 pisos × 4 = 20 unidades) ──
    const dialogo = () => pagina.getByRole('dialog')
    await paso('teléfonos: crea los códigos de las 20 unidades', async () => {
      await pagina.goto(`${URL_APP}/panel/gastos-comunes`)
      await pagina.getByRole('tab', { name: 'Unidades y códigos' }).click()
      await pagina.getByRole('button', { name: /Crear 20 códigos/ }).click()
      await pagina.getByText('unidades con código activo').waitFor({ timeout: 15000 })
      await pagina.waitForFunction(() => /20\s*unidades con código activo/.test(document.body.innerText), null, { timeout: 15000 })
    })

    let planilla = ''
    await paso('teléfonos: la planilla descargada trae las 20 unidades, listas para completar', async () => {
      await pagina.getByRole('button', { name: /Cargar teléfonos/ }).click()
      await dialogo().waitFor()
      const [descarga] = await Promise.all([pagina.waitForEvent('download'), dialogo().getByRole('button', { name: 'Descargar planilla' }).click()])
      planilla = readFileSync(await descarga.path(), 'utf8').replace(/^\uFEFF/, '')
      const lineas = planilla.split('\r\n').filter(Boolean)
      assert.equal(lineas.length, 21, `líneas: ${lineas.length}`)
      assert.match(lineas[0], /^Torre;Unidad;Teléfono$/)
      assert.match(lineas[1], /^Torre A;\d+;$/)
    })

    await paso('teléfonos: sube la planilla completada (guardada en ANSI, como Excel) y la revisión es correcta', async () => {
      const lineas = planilla.split('\r\n').filter(Boolean)
      const [encabezado, ...filas] = lineas
      const completadas = filas.slice(0, 3).map((f, i) => `${f}9 1111 222${i + 1}`)
      const texto = [encabezado, ...completadas, 'Torre A;999;912345678', 'Torre A;' + filas[3].split(';')[1] + ';12345'].join('\r\n')
      await dialogo().locator('input[type=file]').setInputFiles({ name: 'planilla.csv', mimeType: 'text/csv', buffer: Buffer.from(texto, 'latin1') })
      await dialogo().getByText('con error').waitFor({ timeout: 10000 })
      const t = await dialogo().innerText()
      assert.match(t, /3\s*nuevos/)
      assert.match(t, /2\s*con error/)
      assert.match(t, /No existe "Torre A · 999"/)
      assert.match(t, /Teléfono no válido/)
    })

    await paso('teléfonos: no deja guardar sin confirmar el consentimiento, y luego guarda 3', async () => {
      const guardar = dialogo().getByRole('button', { name: /Guardar 3 teléfonos/ })
      assert.equal(await guardar.isDisabled(), true)
      await dialogo().getByRole('checkbox').check()
      await guardar.click()
      await dialogo().getByText('Teléfonos guardados.').waitFor({ timeout: 15000 })
      await dialogo().getByRole('button', { name: 'Listo' }).click()
    })

    await paso('teléfonos: en Firestore quedaron exactamente esos 3, y la lista los muestra', async () => {
      const snap = await db.collection('cuentas_unidad').where('condominio_id', '==', 'condominio-los-alamos').get()
      const conTelefono = snap.docs.filter((d) => d.data().contacto_whatsapp).map((d) => d.data().contacto_whatsapp).sort()
      assert.deepEqual(conTelefono, ['+56911112221', '+56911112222', '+56911112223'])
      await pagina.getByText('+56 9 1111 2221').waitFor({ timeout: 10000 })
      await pagina.waitForFunction(() => /3\s*con teléfono/.test(document.body.innerText))
    })

    await paso('sin errores de JavaScript durante todo el recorrido', async () => {
      assert.deepEqual(errores, [])
    })
  } finally {
    await navegador?.close()
    preview?.kill()
    servidorBot.close()
    rmSync(salida, { recursive: true, force: true })
  }
  const bien = pasos.filter(Boolean).length
  console.log(`\n${bien}/${pasos.length} pasos`)
  process.exit(bien === pasos.length && pasos.length > 0 ? 0 : 1)
}

principal().catch((e) => { console.error(e); process.exit(1) })
