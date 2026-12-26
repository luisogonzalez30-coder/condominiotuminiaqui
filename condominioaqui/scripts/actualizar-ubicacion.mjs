// Fija la dirección y la comuna de un condominio que YA existe. Solo toca esos dos campos:
// no reescribe torres, instalaciones ni nada de la Ley 21.442.
//
// Se muestran en el encabezado del panel; la comuna además da el clima.
//
// Uso (simulación por defecto: NO escribe nada):
//   npm run ubicacion -- --id edificia-demo --direccion "Av. Providencia 1234" --comuna Providencia
//   ... --aplicar     escribe en el proyecto real (serviceAccountKey.json)
//   ... --emulador    escribe en el emulador local, sin credenciales

import { readFileSync } from 'node:fs'
import admin from 'firebase-admin'

const EMULADOR = process.argv.includes('--emulador')
const APLICAR = process.argv.includes('--aplicar') || EMULADOR

function arg(nombre) {
  const i = process.argv.indexOf(`--${nombre}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
function salir(mensaje) {
  console.error(`\n✖ ${mensaje}\n`)
  process.exit(1)
}

const id = arg('id')
const direccion = (arg('direccion') || '').trim()
const comuna = (arg('comuna') || '').trim()

if (!id || (!direccion && !comuna)) salir('Faltan datos. Obligatorios: --id y al menos uno de --direccion / --comuna.')
if (direccion.length > 120 || comuna.length > 60) salir('--direccion admite hasta 120 caracteres y --comuna hasta 60.')

console.log(APLICAR ? '=== APLICANDO ===' : '=== SIMULACIÓN (usa --aplicar para escribir) ===')
console.log(`Condominio : ${id}`)
if (direccion) console.log(`Dirección  : ${direccion}`)
if (comuna) console.log(`Comuna     : ${comuna}`)
if (!APLICAR) {
  console.log('\nNada escrito. Repite con --aplicar.')
  process.exit(0)
}

if (EMULADOR) {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080'
  admin.initializeApp({ projectId: 'demo-condominio' })
} else {
  let credencial
  try {
    credencial = JSON.parse(readFileSync('./serviceAccountKey.json', 'utf-8'))
  } catch {
    salir('No se pudo leer ./serviceAccountKey.json. No lo subas al repositorio.')
  }
  admin.initializeApp({ credential: admin.credential.cert(credencial) })
  if (credencial.project_id !== 'condominioaqui-7be45') {
    salir(`La credencial es del proyecto "${credencial.project_id}", no de condominioaqui-7be45. No se escribió nada.`)
  }
}

const ref = admin.firestore().collection('condominios').doc(id)
if (!(await ref.get()).exists) salir(`No existe un condominio con id "${id}". No se escribió nada.`)
await ref.update({ ...(direccion ? { direccion } : {}), ...(comuna ? { comuna } : {}) })
console.log('✓ ubicación actualizada')
