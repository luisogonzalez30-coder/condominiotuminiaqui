// Endpoints de IA para la app web: /ia/estado, /ia/clasificar, /ia/duplicado, /ia/resumen.
//
// Son públicos (el residente no inicia sesión) y cada llamada cuesta plata: un endpoint
// público que gasta dinero es un blanco. Defensas, en orden:
//   1. CORS cerrado a los orígenes de la app.
//   2. Tope de llamadas por IP y por minuto (en Firestore: vale para todas las instancias).
//   3. Tope de tamaño de la foto, antes de mandarla a ninguna parte.
//   4. Tope de gasto mensual de ia.js, que apaga todo al alcanzarlo.
//   5. Lo que se pueda gastar en el peor caso lo acota el tope mensual de (4); el resto del
//      tráfico cae bajo los límites de uso del propio plan de Vercel.
//
// Nada de esto es necesario para que la app funcione: si falla o la IA está apagada, el
// formulario sigue como si no existiera (el residente elige la categoría a mano).

const crypto = require('crypto')
const { consumirCupo } = require('./limites')
const { json } = require('./http')

const LLAMADAS_POR_MINUTO_POR_IP = 12
const MAX_FOTO_BASE64 = 3_000_000
const TIPOS_FOTO = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

function origenesPermitidos(urlBase, extras = []) {
  const base = String(urlBase || '').replace(/\/+$/, '')
  return [
    base,
    base.replace('.web.app', '.firebaseapp.com'),
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    ...extras,
  ].filter(Boolean)
}

const huella = (ip) => crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16)

// La ruta puede llegar como /ia/clasificar (original), como ?ruta=clasificar (la reescritura de
// vercel.json) o como /api/ia?ruta=...: se acepta cualquiera de las tres.
function rutaDe(peticion) {
  if (peticion.query.ruta) return String(peticion.query.ruta)
  const ultimo = String(peticion.path || '').split('/').filter(Boolean).pop()
  return ultimo === 'ia' ? '' : ultimo
}

function cabecerasCors(origen, permitidos) {
  if (!origen || !permitidos.includes(origen)) return {}
  return {
    'Access-Control-Allow-Origin': origen,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  }
}

function crearManejadorIa({ db, ia, permitidos, registro = console, ahora = () => Date.now() }) {
  return async function manejar(peticion) {
    const cabeceras = cabecerasCors(peticion.get('origin'), permitidos)
    if (peticion.method === 'OPTIONS') return json(204, '', cabeceras)

    const ruta = rutaDe(peticion)

    // Público: solo dice si está encendida. El gasto y el tope no se publican.
    if (peticion.method === 'GET' && ruta === 'estado') {
      const e = await ia.estado()
      return json(200, { activa: e.activa }, cabeceras)
    }
    if (peticion.method !== 'POST') return json(405, { error: 'Método no permitido' }, cabeceras)

    // Un navegador de otro origen no recibe permiso CORS, pero un script sin navegador sí puede
    // llamar: el tope por IP es lo que acota ese caso.
    const cupo = await consumirCupo(db, `ia_${huella(peticion.ip)}`, LLAMADAS_POR_MINUTO_POR_IP, 60, ahora())
    if (!cupo.permitido) return json(429, { error: 'Demasiadas solicitudes' }, cabeceras)

    const cuerpo = peticion.body && typeof peticion.body === 'object' ? peticion.body : {}

    try {
      if (ruta === 'clasificar') {
        const foto = cuerpo.foto
        if (foto && (!TIPOS_FOTO.has(foto.tipo) || typeof foto.base64 !== 'string' || foto.base64.length > MAX_FOTO_BASE64)) {
          return json(400, { error: 'Foto inválida o demasiado grande' }, cabeceras)
        }
        const sugerencia = await ia.clasificarReporte({ descripcion: String(cuerpo.descripcion || '').slice(0, 1000), foto })
        return json(200, { sugerencia }, cabeceras)
      }
      if (ruta === 'duplicado') {
        if (!cuerpo.nuevo || !cuerpo.existente) return json(400, { error: 'Faltan los dos reportes' }, cabeceras)
        return json(200, { veredicto: await ia.sonElMismoProblema({ nuevo: cuerpo.nuevo, existente: cuerpo.existente }) }, cabeceras)
      }
      if (ruta === 'resumen') {
        if (!cuerpo.datos || typeof cuerpo.datos !== 'object') return json(400, { error: 'Faltan los datos' }, cabeceras)
        return json(200, { resumen: await ia.resumir(cuerpo.datos) }, cabeceras)
      }
      return json(404, { error: 'Ruta no encontrada' }, cabeceras)
    } catch (error) {
      // Los endpoints "nunca rompen": ante cualquier fallo, "sin sugerencia".
      registro.warn(`[ia] ${ruta}: ${error.message}`)
      return json(200, { sugerencia: null, veredicto: null, resumen: null }, cabeceras)
    }
  }
}

module.exports = { crearManejadorIa, origenesPermitidos, cabecerasCors, LLAMADAS_POR_MINUTO_POR_IP, MAX_FOTO_BASE64 }
