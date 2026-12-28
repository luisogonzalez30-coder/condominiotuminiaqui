// Arma las dependencias una vez por instancia y entrega, para cada archivo de api/, el
// manejador de Node que Vercel espera. Todo el que vive acá es "pegamento": la lógica está en
// los módulos que importa, y se prueba sin él.

const { leerConfig, faltantes, REQUERIDAS } = require('./config')
const { obtenerFirebase } = require('./firebase')
const { crearCliente } = require('./whatsapp')
const { crearManejadores } = require('./avisos')
const { crearWebhook } = require('./webhook')
const { crearIa } = require('./ia')
const { crearManejadorIa, origenesPermitidos } = require('./rutas-ia')
const { crearNotificador } = require('./notificar')
const { crearAltaCondominio } = require('./condominios')
const { crearBarrido } = require('./barrido')
const { crearPagos } = require('./pagos')
const { crearConexiones } = require('./mp-conexiones')
const { crearMpOauth } = require('./mp-oauth')
const { crearReservas } = require('./reservas')
const { crearComunidad } = require('./comunidad')
const { diagnostico } = require('./salud')
const { aPeticion, responder, json } = require('./http')

// Qué variables necesita cada endpoint. Faltar una da un 503 que NOMBRA lo que falta (en el
// registro de Vercel; al navegador solo le dice "configuración incompleta").
const REQUISITOS = {
  webhook: [...REQUERIDAS.base, ...REQUERIDAS.envio, ...REQUERIDAS.webhook],
  ia: [...REQUERIDAS.base],
  salud: [...REQUERIDAS.base],
  notificar: [...REQUERIDAS.base, ...REQUERIDAS.envio],
  condominios: [...REQUERIDAS.base],
  barrido: [...REQUERIDAS.base, ...REQUERIDAS.envio],
  pagos: [...REQUERIDAS.base, ...REQUERIDAS.pagos],
  mpOauth: [...REQUERIDAS.base, ...REQUERIDAS.pagos, ...REQUERIDAS.mercadopago],
  reservas: [...REQUERIDAS.base],
  comunidad: [...REQUERIDAS.base],
}

let memo = null

function construir(env = process.env) {
  const config = leerConfig(env)
  const { db, auth } = obtenerFirebase(env)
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
    unidadesPorEtiqueta: async (condominioId, etiqueta) => {
      if (!condominioId || !etiqueta) return []
      const snap = await db.collection('cuentas_unidad').where('condominio_id', '==', condominioId).where('etiqueta', '==', etiqueta).limit(2).get()
      return snap.docs.map((d) => d.data())
    },
  }
  const avisos = crearManejadores({ db, wa, config, leer })
  // Cada edificio cobra en SU cuenta de Mercado Pago: sus tokens (cifrados) los guarda este módulo.
  const conexiones = crearConexiones({ db, config })
  const permitidos = origenesPermitidos(config.urlBase, config.origenesExtra)
  const pagos = crearPagos({ db, config, permitidos, conexiones })
  const reservas = crearReservas({ db, permitidos })
  const comunidad = crearComunidad({ db, permitidos })
  // El conserje ofrece links de pago solo si hay al menos un proveedor con sus claves.
  const pagosEnLinea = pagos.proveedores.length > 0 ? pagos : null

  return {
    config,
    manejadores: {
      webhook: crearWebhook({ db, wa, ia, config, reservas, comunidad, pagos: pagosEnLinea }).manejar,
      ia: crearManejadorIa({ db, ia, permitidos }),
      notificar: crearNotificador({ db, auth, avisos, permitidos }),
      condominios: crearAltaCondominio({ db, auth, permitidos }),
      barrido: crearBarrido({ db, avisos, config, conexiones: config.mpClientId && config.mpTokenKey ? conexiones : null }).manejar,
      pagos,
      mpOauth: crearMpOauth({ db, auth, config, conexiones, permitidos }),
      reservas,
      comunidad,
      salud: async () => {
        const informe = await diagnostico(db)
        return json(informe.ok ? 200 : 503, informe)
      },
    },
  }
}

function obtenerApp(env = process.env) {
  if (!memo) memo = construir(env)
  return memo
}

function servir(nombre, env = process.env) {
  return async function manejador(req, res) {
    try {
      const falta = faltantes(REQUISITOS[nombre], env)
      if (falta.length > 0) {
        console.error(`[${nombre}] Faltan variables de entorno: ${falta.join(', ')}`)
        return responder(res, json(503, { error: 'Configuración incompleta' }))
      }
      const app = obtenerApp(env)
      return responder(res, await app.manejadores[nombre](await aPeticion(req)))
    } catch (error) {
      console.error(`[${nombre}] Error inesperado: ${error.message}`)
      return responder(res, json(500, { error: 'Error interno' }))
    }
  }
}

function reiniciar() {
  memo = null
}

module.exports = { servir, obtenerApp, construir, reiniciar, REQUISITOS }
