// Conexión a Firestore y a Auth con el admin SDK, usando la clave de servicio del proyecto
// condominioaqui-7be45 (variable FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI).
//
// La clave de servicio salta las reglas de seguridad, por eso vive solo en el servidor y solo
// hace lo que este código le hace hacer. Se acepta como JSON crudo o en base64 (más cómodo de
// pegar en el panel de Vercel, que se lleva mal con saltos de línea dentro de las variables).

const admin = require('firebase-admin')

function cargarCredencial(texto) {
  const crudo = String(texto).trim()
  const json = crudo.startsWith('{') ? crudo : Buffer.from(crudo, 'base64').toString('utf8')
  try {
    return JSON.parse(json)
  } catch {
    // No se incluye el contenido en el mensaje: podría ser la clave privada.
    throw new Error('FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI no es JSON válido ni base64 de un JSON válido.')
  }
}

let memo = null

function obtenerFirebase(env = process.env) {
  if (memo) return memo
  if (!admin.apps.length) {
    if (env.FIRESTORE_EMULATOR_HOST) {
      // Solo contra el emulador (pruebas locales): no necesita credenciales. Si esta variable
      // se colara en producción, el bot hablaría con una dirección que no existe y fallaría a
      // la vista, nunca contra una base de datos equivocada.
      admin.initializeApp({ projectId: env.GCLOUD_PROJECT || 'demo-condominio-bot' })
    } else {
      admin.initializeApp({ credential: admin.credential.cert(cargarCredencial(env.FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI)) })
    }
  }
  memo = { admin, db: admin.firestore(), auth: admin.auth() }
  return memo
}

module.exports = { obtenerFirebase, cargarCredencial }
