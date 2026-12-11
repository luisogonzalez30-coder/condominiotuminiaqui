// Lanza el emulador de Functions + Firestore con la configuración de PRUEBA y corre
// e2e/escenario.js. Crea y borra los archivos de configuración local (nunca se suben).
//   node functions/e2e/ejecutar.js     (desde condominioaqui/; o: npm run probar:funciones:e2e)
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const raiz = path.resolve(__dirname, '..')
const proyecto = 'demo-condominio-e2e'
const archivos = {
  [path.join(raiz, '.env.local')]: [
    'WHATSAPP_PHONE_NUMBER_ID=123456789',
    'WHATSAPP_API_BASE=http://127.0.0.1:9876',
    'AVISO_CREACION_MAX_HORAS=24',
  ].join('\n'),
  [path.join(raiz, '.secret.local')]: [
    'WHATSAPP_TOKEN=token-de-prueba',
    'WHATSAPP_APP_SECRET=app-secret-de-prueba',
    'WHATSAPP_VERIFY_TOKEN=verifica-de-prueba',
    'ANTHROPIC_API_KEY=apagada',
  ].join('\n'),
}

for (const [ruta, contenido] of Object.entries(archivos)) fs.writeFileSync(ruta, `${contenido}\n`)
// Los emuladores solo hablan entre sí por 127.0.0.1 y no necesitan internet. En un entorno con
// proxy de salida (CI, cajas de trabajo), el emulador de Firestore —que es Java y hereda el
// proxy por JAVA_TOOL_OPTIONS— rechaza el registro de los disparadores ("upstream request
// failed"). Se corre sin esas variables.
const entorno = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !/proxy/i.test(k) && k !== 'JAVA_TOOL_OPTIONS'),
)

let codigo = 1
try {
  const r = spawnSync(
    'npx',
    ['firebase', 'emulators:exec', '--only', 'functions,firestore', '--project', proyecto, `node functions/e2e/escenario.js`],
    { cwd: path.resolve(raiz, '..'), stdio: 'inherit', env: entorno },
  )
  codigo = r.status ?? 1
} finally {
  for (const ruta of Object.keys(archivos)) fs.rmSync(ruta, { force: true })
}
process.exit(codigo)
