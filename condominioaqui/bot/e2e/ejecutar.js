// Lanza los emuladores de Firestore y de Auth y corre e2e/escenario.js dentro de ellos.
//   npm run probar:bot:e2e     (desde condominioaqui/)
const { spawnSync } = require('child_process')
const path = require('path')

// Los emuladores solo hablan entre sí por 127.0.0.1 y no necesitan internet. En un entorno con
// proxy de salida, el emulador de Firestore (Java) hereda el proxy por JAVA_TOOL_OPTIONS y
// puede fallar; se corre sin esas variables.
const entorno = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k) && k !== 'JAVA_TOOL_OPTIONS'))

const r = spawnSync(
  'npx',
  ['firebase', 'emulators:exec', '--only', 'firestore,auth', '--project', 'demo-condominio-bot-e2e', 'node bot/e2e/escenario.js'],
  { cwd: path.resolve(__dirname, '..', '..'), stdio: 'inherit', env: entorno },
)
process.exit(r.status ?? 1)
