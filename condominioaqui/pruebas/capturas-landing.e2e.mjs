// Capturas del producto para la landing (datos ficticios, todo en local).
//
//   SALIDA=/ruta/a/carpeta npm run capturas:landing
//
// Siembra un edificio de demostración en los emuladores (con las reglas reales), compila la app
// contra ellos y saca las capturas del panel con Playwright. No toca ningún proyecto real. Hay que
// volver a correrlo cuando cambie el diseño del panel: las imágenes de la landing salen de acá.
//
// Playwright no es dependencia del proyecto (pesa mucho): se busca el instalado en el sistema.

import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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
const PUERTO_BOT = 9878
const PUERTO_APP = 4175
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
  const hoy = new Date()
  const iso = (dias) => new Date(hoy.getTime() + dias * 86400000).toISOString().slice(0, 10)
  const periodo = iso(0).slice(0, 7)
  const ant = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1).toISOString().slice(0, 7)
  const torre = { nombre: 'Torre A', pisos: 4, unidades_por_piso: 3 }
  await db.doc('condominios/demo').set({
    nombre: 'Edificio Demo', color_primario: '#0f766e', torres: [torre], espacios_comunes: ['Hall', 'Piscina', 'Ascensor 1'],
    instalaciones: { tiene_ascensores: true, tiene_piscina: true },
  })
  const usuario = await admin.auth().createUser({ email: 'admin@demo.cl', password: 'demo1234', displayName: 'Administradora' })
  await db.doc(`usuarios_condominio/${usuario.uid}`).set({
    nombre: 'Administradora', correo: 'admin@demo.cl', rol: 'ADMINISTRADOR', area: 'todos', condominio_id: 'demo', condominios_ids: ['demo'],
  })

  // Reportes: una mezcla creíble de gravedades y estados.
  const reportes = [
    ['Filtracion_techumbre', 'Piscina', 'Alta', 'Pendiente', 'Mantención y Obras', 'Filtración en el techo del hall', -1],
    ['Ascensor_detenido', 'Ascensor 1', 'Alta', 'Pendiente', 'Proveedor Externo', 'Ascensor 1 detenido entre pisos', -0.2],
    ['Luz_emergencia', 'Hall', 'Alta', 'En Proceso', 'Mantención y Obras', 'Luz de emergencia del piso 3 apagada', -2],
    ['Aseo_espacio_comun', 'Hall', 'Baja', 'Pendiente', 'Aseo y Áreas Verdes', 'Escalera del piso 2 sin aseo', -1],
    ['Ruido_obra_depto', 'Hall', 'Media', 'Pendiente', 'Convivencia y Reglamento', 'Obra fuera de horario en el 402', -3],
    ['Gimnasio', 'Hall', 'Media', 'En Proceso', 'Mantención y Obras', 'Trotadora del gimnasio dañada', -4],
    ['Consulta_gasto_comun', 'Hall', 'Media', 'Resuelto', 'Administración', 'Consulta por cobro duplicado', -6],
  ]
  let n = 0
  for (const [categoria, espacio, nivel_gravedad, estado, area, direccion_texto, dias] of reportes) {
    await db.doc(`solicitudes/d${++n}`).set({
      categoria, ubicacion: { tipo: 'espacio_comun', espacio_comun: espacio }, estado, condominio_id: 'demo', area,
      nivel_gravedad, direccion_texto, nombre_residente: 'Residente', fecha_creacion: new Date(hoy.getTime() + dias * 86400000),
    })
  }

  // Gastos comunes: las 12 unidades, con cobros del mes (pagados, por pagar, en revisión) y un vencido del mes anterior.
  const etiquetas = []
  for (let piso = 1; piso <= torre.pisos; piso++) for (let k = 1; k <= torre.unidades_por_piso; k++) etiquetas.push(`${piso}0${k}`)
  let i = 0
  for (const unidad of etiquetas) {
    i++
    const codigo = `DEMO${String(i).padStart(2, '0')}`
    const etiqueta = `Torre A · ${unidad}`
    await db.doc(`cuentas_unidad/${codigo}`).set({ condominio_id: 'demo', torre: 'Torre A', unidad, etiqueta, activa: true, creada_en: new Date(), creada_por: usuario.uid })
    const estado = i % 4 === 0 ? 'Pendiente' : i === 5 ? 'Comprobante enviado' : 'Pagado'
    const monto = 38000 + (i % 3) * 6000
    await db.doc(`gastos_comunes/${codigo}_${periodo}`).set({
      condominio_id: 'demo', codigo_unidad: codigo, periodo, unidad_etiqueta: etiqueta, concepto: 'Gasto común', monto,
      vencimiento: iso(9), estado, fecha_creacion: new Date(), creado_por: usuario.uid,
    })
    if (i === 2 || i === 7) {
      await db.doc(`gastos_comunes/${codigo}_${ant}`).set({
        condominio_id: 'demo', codigo_unidad: codigo, periodo: ant, unidad_etiqueta: etiqueta, concepto: 'Gasto común', monto,
        vencimiento: iso(-20), estado: 'Pendiente', fecha_creacion: new Date(), creado_por: usuario.uid,
      })
    }
  }

  // Ley 21.442: unas al día, dos por vencer, una vencida y el resto sin registrar.
  const registro = (id, diasDesdeUltima, extra = {}) =>
    db.doc(`condominios/demo/mantenciones/${id}`).set({ ultima_fecha: iso(-diasDesdeUltima), proveedor: 'Servicio técnico', ...extra })
  await registro('certificacion_ascensores', 90)
  await registro('mantencion_ascensores', 12)
  await registro('extintores', 120)
  await registro('red_humeda', 200)
  await registro('instalacion_gas', 40)
  await registro('instalacion_electrica', 300)
  await registro('plan_emergencia', 150)
  await registro('bombas_agua', 330) // por vencer (12 meses, 35 días)
  await registro('estanques_agua', 340) // por vencer
  await registro('fumigacion', 200) // vencida (periodicidad corta)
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

async function principal() {
  const salida = mkdtempSync(path.join(tmpdir(), 'edificia-capturas-'))
  const destino = process.env.SALIDA
  if (!destino) { console.error('Falta SALIDA=/ruta/a/carpeta'); process.exit(2) }
  let preview
  let navegador
  try {
    await new Promise((r) => servidorBot.listen(PUERTO_BOT, '127.0.0.1', r))
    await sembrar()
    compilarApp(salida)
    preview = spawn('npx', ['vite', 'preview', '--outDir', salida, '--port', String(PUERTO_APP), '--strictPort', '--host', '127.0.0.1'], { cwd: raiz, stdio: 'ignore' })
    await new Promise((r) => setTimeout(r, 4000))

    navegador = await chromium.launch()
    const contexto = await navegador.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
    const pagina = await contexto.newPage()
    await pagina.goto(`${URL_APP}/login`)
    await pagina.fill('input[type=email]', 'admin@demo.cl')
    await pagina.fill('input[type=password]', 'demo1234')
    await pagina.click('button[type=submit]')
    await pagina.waitForURL('**/panel/administracion', { timeout: 15000 })
    await pagina.getByRole('heading', { name: 'Edificio Demo' }).waitFor({ timeout: 15000 })

    const sacar = async (nombre, ruta, opciones = {}) => {
      if (ruta) await pagina.goto(`${URL_APP}${ruta}`)
      await pagina.getByRole('heading', { name: 'Edificio Demo' }).waitFor({ timeout: 15000 })
      await pagina.waitForTimeout(2500)
      await pagina.screenshot({ path: path.join(destino, `${nombre}.png`), ...opciones })
      console.log('captura', nombre)
    }
    await sacar('panel', null)
    await sacar('ley', '/panel/cumplimiento')
    await sacar('gastos', '/panel/gastos-comunes')
    await pagina.setViewportSize({ width: 390, height: 844 })
    await sacar('panel-movil', '/panel/administracion')
  } finally {
    if (navegador) await navegador.close()
    if (preview) preview.kill()
    servidorBot.close()
    rmSync(salida, { recursive: true, force: true })
  }
}
principal().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
