// CondominioAquí — Cloud Functions (2ª generación).
//
// Reemplaza al servicio de Render (whatsapp-api-oficial/) de TuMuniAquí. Ya no hay un
// proceso que viva las 24 horas escuchando Firestore ni un "auto-ping" para que no se
// duerma: cada aviso es un disparador de Firestore que corre solo cuando algo cambia, y
// el resto son tres funciones HTTP.
//
//   avisoSolicitudCreada      solicitudes (nueva)            → "recibimos tu reporte"
//   avisoSolicitudActualizada solicitudes (pasa a Resuelto)  → "tu reporte quedó resuelto"
//   avisoCobroCreado          gastos_comunes (nuevo)         → "nuevo gasto común"
//   avisoCobroActualizado     gastos_comunes (comprobante)   → "pago confirmado" / "rechazado"
//   webhook                   POST/GET de Meta               → consulta de estado por WhatsApp
//   ia                        /ia/estado|clasificar|duplicado|resumen
//   salud                     estado de los envíos, desde el libro avisos_whatsapp
//
// Requiere el plan Blaze (Cloud Functions y Secret Manager lo exigen).

const admin = require('firebase-admin')
const { setGlobalOptions } = require('firebase-functions/v2')
const { onDocumentCreated, onDocumentUpdated } = require('firebase-functions/v2/firestore')
const { onRequest } = require('firebase-functions/v2/https')

const { REGION, SECRETOS, leerConfig } = require('./src/entorno')
const { crearCliente } = require('./src/whatsapp')
const { crearManejadores } = require('./src/avisos')
const { crearWebhook } = require('./src/webhook')
const { crearIa } = require('./src/ia')
const { crearManejadorIa, origenesPermitidos } = require('./src/rutas-ia')
const { diagnostico } = require('./src/salud')

admin.initializeApp()
const db = admin.firestore()

// Techo de instancias simultáneas: acota el gasto en el peor caso (un ataque o un bucle).
setGlobalOptions({ region: REGION, maxInstances: 10 })

// Las dependencias se arman una vez por instancia, en la primera invocación (los secretos
// no están disponibles al cargar el módulo).
let memo = null
function dependencias() {
  if (memo) return memo
  const config = leerConfig()
  const wa = crearCliente({
    token: config.token,
    phoneNumberId: config.phoneNumberId,
    apiBase: config.apiBase,
    version: config.apiVersion,
    idioma: config.idioma,
  })
  const ia = crearIa({
    db,
    clave: config.anthropicKey,
    modelo: config.iaModelo,
    topeUsd: config.iaTopeUsd,
    maxTurnos: config.iaMaxTurnos,
  })
  const leer = {
    condominio: async (id) => (id ? (await db.collection('condominios').doc(id).get()).data() : undefined),
    unidad: async (codigo) => (codigo ? (await db.collection('cuentas_unidad').doc(codigo).get()).data() : undefined),
  }
  memo = {
    config,
    avisos: crearManejadores({ db, wa, config, leer }),
    webhook: crearWebhook({ db, wa, ia, config }),
    manejadorIa: crearManejadorIa({ db, ia, permitidos: origenesPermitidos(config.urlBase, config.iaOrigenesExtra) }),
  }
  return memo
}

// Cloud Functions reintenta un evento si la función lanza. Para un fallo transitorio (la
// Graph API caída un rato) eso es lo que se quiere; para un evento viejo, no: reintentarlo
// durante días sería mandar avisos atrasados. Pasadas 2 h se descarta con un registro.
const EDAD_MAXIMA_REINTENTO_MS = 2 * 3_600_000
function conReintento(manejador) {
  return async (event) => {
    try {
      await manejador(event)
    } catch (error) {
      const edad = Date.now() - new Date(event.time).getTime()
      if (edad > EDAD_MAXIMA_REINTENTO_MS) {
        console.error(`[reintento] se descarta el evento ${event.id} (tiene ${Math.round(edad / 60000)} min): ${error.message}`)
        return
      }
      throw error
    }
  }
}

const opcionesAviso = { secrets: [SECRETOS.WHATSAPP_TOKEN], retry: true }

exports.avisoSolicitudCreada = onDocumentCreated(
  { document: 'solicitudes/{id}', ...opcionesAviso },
  conReintento(async (event) => {
    const datos = event.data?.data()
    if (datos) await dependencias().avisos.alCrearSolicitud(event.params.id, datos)
  }),
)

exports.avisoSolicitudActualizada = onDocumentUpdated(
  { document: 'solicitudes/{id}', ...opcionesAviso },
  conReintento(async (event) => {
    const antes = event.data?.before.data()
    const despues = event.data?.after.data()
    if (antes && despues) await dependencias().avisos.alActualizarSolicitud(event.params.id, antes, despues)
  }),
)

exports.avisoCobroCreado = onDocumentCreated(
  { document: 'gastos_comunes/{id}', ...opcionesAviso },
  conReintento(async (event) => {
    const datos = event.data?.data()
    if (datos) await dependencias().avisos.alCrearCobro(event.params.id, datos)
  }),
)

exports.avisoCobroActualizado = onDocumentUpdated(
  { document: 'gastos_comunes/{id}', ...opcionesAviso },
  conReintento(async (event) => {
    const antes = event.data?.before.data()
    const despues = event.data?.after.data()
    if (antes && despues) await dependencias().avisos.alActualizarCobro(event.params.id, antes, despues)
  }),
)

exports.webhook = onRequest(
  {
    secrets: [SECRETOS.WHATSAPP_TOKEN, SECRETOS.WHATSAPP_APP_SECRET, SECRETOS.WHATSAPP_VERIFY_TOKEN, SECRETOS.ANTHROPIC_API_KEY],
    timeoutSeconds: 60,
  },
  (req, res) => dependencias().webhook.manejar(req, res),
)

exports.ia = onRequest(
  { secrets: [SECRETOS.ANTHROPIC_API_KEY], timeoutSeconds: 120, cors: false },
  (req, res) => dependencias().manejadorIa(req, res),
)

// Pública y sin datos personales: solo conteos y minutos. 503 cuando algo anda mal, para
// que un monitor externo no tenga que interpretar el cuerpo.
exports.salud = onRequest({ timeoutSeconds: 30 }, async (_req, res) => {
  try {
    const informe = await diagnostico(db)
    res.status(informe.ok ? 200 : 503).json(informe)
  } catch (error) {
    res.status(503).json({ ok: false, problemas: [`no se pudo calcular: ${error.message}`] })
  }
})
