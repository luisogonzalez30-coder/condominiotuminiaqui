// Publica firestore.rules y firestore.indexes.json por la API REST de Google,
// con la clave de servicio (serviceAccountKey.json).
//
// Por qué existe, si ya hay `npm run desplegar:reglas`: la CLI de Firebase
// consulta antes la API `serviceusage` y una cuenta de servicio de Firebase
// Admin SDK NO tiene permiso para eso (403), así que la CLI se niega aunque
// publicar reglas sí estaría permitido. Este script salta ese chequeo.
//
// Uso:
//   npm run reglas            publica reglas e índices en condominioaqui-7be45
//
// Requisitos: serviceAccountKey.json en esta carpeta y la base de datos de
// Firestore ya creada (consola de Firebase > Firestore Database > Crear base).
// Se niega a escribir en cualquier proyecto que no sea condominioaqui-7be45:
// publicar estas reglas en el proyecto de TuMuniAquí borraría las suyas.

import { readFileSync } from 'node:fs'
import { GoogleAuth } from 'google-auth-library'

const PROYECTO = 'condominioaqui-7be45'
const llave = JSON.parse(readFileSync('./serviceAccountKey.json', 'utf-8'))
if (llave.project_id !== PROYECTO) {
  console.error(`✖ La clave es del proyecto "${llave.project_id}", no de ${PROYECTO}. No se publicó nada.`)
  process.exit(1)
}

const auth = new GoogleAuth({ credentials: llave, scopes: ['https://www.googleapis.com/auth/cloud-platform'] })
const cliente = await auth.getClient()
async function api(method, url, data) {
  try {
    const r = await cliente.request({ method, url, data })
    return { ok: true, status: r.status, data: r.data }
  } catch (e) {
    return { ok: false, status: e.response?.status, data: e.response?.data?.error || { message: e.message } }
  }
}

// --- Reglas -----------------------------------------------------------------
const fuente = readFileSync('./firestore.rules', 'utf-8')
const base = `https://firebaserules.googleapis.com/v1/projects/${PROYECTO}`
const conjunto = await api('POST', `${base}/rulesets`, { source: { files: [{ name: 'firestore.rules', content: fuente }] } })
if (!conjunto.ok) {
  console.error('✖ El servidor rechazó las reglas:', JSON.stringify(conjunto.data))
  process.exit(1)
}
const nombreConjunto = conjunto.data.name
const liberacion = { name: `projects/${PROYECTO}/releases/cloud.firestore`, rulesetName: nombreConjunto }
let lib = await api('PATCH', `${base}/releases/cloud.firestore`, { release: liberacion })
if (!lib.ok && lib.status === 404) lib = await api('POST', `${base}/releases`, liberacion)
if (!lib.ok) {
  console.error('✖ Las reglas compilan pero no se pudieron publicar:', JSON.stringify(lib.data))
  if (lib.status === 403) console.error('  La cuenta de servicio no tiene permiso para publicar reglas (firebaserules.releases.*). Pega firestore.rules en la consola, o dale el rol "Firebase Rules Admin".')
  else console.error('  ¿Está creada la base de datos de Firestore? (consola > Firestore Database > Crear base de datos)')
  process.exit(1)
}
console.log(`✓ Reglas publicadas (${nombreConjunto.split('/').pop()})`)

// --- Índices ----------------------------------------------------------------
const { indexes = [] } = JSON.parse(readFileSync('./firestore.indexes.json', 'utf-8'))
let fallos = 0
let sinPermiso = 0
for (const ix of indexes) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROYECTO}/databases/(default)/collectionGroups/${ix.collectionGroup}/indexes`
  const r = await api('POST', url, { queryScope: ix.queryScope || 'COLLECTION', fields: ix.fields })
  const etiqueta = `${ix.collectionGroup} (${ix.fields.map((f) => f.fieldPath).join(', ')})`
  if (r.ok) console.log(`✓ Índice en construcción: ${etiqueta}`)
  else if (r.status === 409) console.log(`= Índice ya existía: ${etiqueta}`)
  else {
    fallos++
    if (r.status === 403) sinPermiso++
    console.error(`✖ ${etiqueta}: ${JSON.stringify(r.data).slice(0, 200)}`)
  }
}
// Las reglas ya quedaron publicadas arriba. Si lo único que falló es el permiso para crear
// índices, se sale con 3 (no con 1) para que el workflow lo distinga de un error real: falta
// darle a la cuenta de servicio el rol "Cloud Datastore Index Admin" (roles/datastore.indexAdmin).
if (fallos && fallos === sinPermiso) {
  console.error('✖ La cuenta de servicio no puede crear índices. Las reglas SÍ quedaron publicadas.')
  console.error('  Dale el rol "Cloud Datastore Index Admin" en Google Cloud > IAM, o crea los índices en la consola.')
  process.exit(3)
}
if (fallos) process.exit(1)
console.log('Los índices nuevos tardan unos minutos en quedar listos (consola > Firestore > Índices).')
