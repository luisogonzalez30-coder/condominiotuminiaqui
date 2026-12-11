// Utilidades de prueba: Firestore real (emulador) con un proyecto propio por archivo, y un
// cliente de WhatsApp falso que anota lo que se "envía".
const admin = require('firebase-admin')
const { ErrorWhatsapp } = require('../src/whatsapp')

function iniciarDb(nombre) {
  const projectId = `demo-fn-${nombre}`
  const app = admin.initializeApp({ projectId }, nombre)
  return { db: app.firestore(), projectId, app }
}

async function limpiar(projectId) {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' })
}

function waFalso({ falla = null } = {}) {
  const templates = []
  const textos = []
  const botones = []
  return {
    templates,
    textos,
    botones,
    enviarTemplate: async (a) => {
      if (falla) throw falla()
      templates.push(a)
      return `wamid.${templates.length}`
    },
    enviarTexto: async (a) => { textos.push(a); return 'wamid.t' },
    enviarBotones: async (a) => { botones.push(a); return 'wamid.b' },
  }
}

const errorPermanente = () => new ErrorWhatsapp('[131026] sin WhatsApp', { status: 400, codigo: 131026 })
const errorTransitorio = () => new ErrorWhatsapp('[500] caído', { status: 500, codigo: null })

const silencio = { log() {}, warn() {}, error() {} }

module.exports = { iniciarDb, limpiar, waFalso, errorPermanente, errorTransitorio, silencio }
