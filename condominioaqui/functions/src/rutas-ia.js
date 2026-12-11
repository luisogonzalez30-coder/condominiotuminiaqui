// Endpoints de IA para la app web: /ia/estado, /ia/clasificar, /ia/duplicado, /ia/resumen.
//
// Son públicos (el residente no inicia sesión) y cada llamada cuesta plata: un endpoint
// público que gasta dinero es un blanco. Defensas, en orden:
//   1. CORS cerrado a los orígenes de la app.
//   2. Tope de llamadas por IP y por minuto (en Firestore: vale para todas las instancias).
//   3. Tope de tamaño de la foto, antes de mandarla a ninguna parte.
//   4. Tope de gasto mensual de ia.js, que apaga todo al alcanzarlo.
//   5. maxInstances en index.js: techo de concurrencia, y por lo tanto de gasto en el peor caso.
//
// Nada de esto es necesario para que la app funcione: si falla o la IA está apagada, el
// formulario sigue como si no existiera (el residente elige la categoría a mano).

const crypto = require('crypto')
const { consumirCupo } = require('./limites')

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

const ipDe = (req) => String(req.get('x-forwarded-for') || req.ip || 'sin-ip').split(',')[0].trim()
const huella = (ip) => crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16)

function crearManejadorIa({ db, ia, permitidos, registro = console, ahora = () => Date.now() }) {
  return async function manejar(req, res) {
    const origen = req.get('origin')
    if (origen && permitidos.includes(origen)) {
      res.set('Access-Control-Allow-Origin', origen)
      res.set('Vary', 'Origin')
      res.set('Access-Control-Allow-Headers', 'Content-Type')
      res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    }
    if (req.method === 'OPTIONS') return res.status(204).send('')

    const ruta = String(req.path || '').split('/').filter(Boolean).pop()

    // Público: solo dice si está encendida. El gasto y el tope no se publican.
    if (req.method === 'GET' && ruta === 'estado') {
      const e = await ia.estado()
      return res.status(200).json({ activa: e.activa })
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })

    // Un navegador de otro origen no recibe permiso CORS, pero un script sin navegador sí
    // puede llamar: el tope por IP es lo que acota ese caso.
    const cupo = await consumirCupo(db, `ia_${huella(ipDe(req))}`, LLAMADAS_POR_MINUTO_POR_IP, 60, ahora())
    if (!cupo.permitido) return res.status(429).json({ error: 'Demasiadas solicitudes' })

    const cuerpo = req.body && typeof req.body === 'object' ? req.body : {}

    try {
      if (ruta === 'clasificar') {
        const foto = cuerpo.foto
        if (foto && (!TIPOS_FOTO.has(foto.tipo) || typeof foto.base64 !== 'string' || foto.base64.length > MAX_FOTO_BASE64)) {
          return res.status(400).json({ error: 'Foto inválida o demasiado grande' })
        }
        const sugerencia = await ia.clasificarReporte({ descripcion: String(cuerpo.descripcion || '').slice(0, 1000), foto })
        return res.status(200).json({ sugerencia })
      }
      if (ruta === 'duplicado') {
        if (!cuerpo.nuevo || !cuerpo.existente) return res.status(400).json({ error: 'Faltan los dos reportes' })
        const veredicto = await ia.sonElMismoProblema({ nuevo: cuerpo.nuevo, existente: cuerpo.existente })
        return res.status(200).json({ veredicto })
      }
      if (ruta === 'resumen') {
        if (!cuerpo.datos || typeof cuerpo.datos !== 'object') return res.status(400).json({ error: 'Faltan los datos' })
        return res.status(200).json({ resumen: await ia.resumir(cuerpo.datos) })
      }
      return res.status(404).json({ error: 'Ruta no encontrada' })
    } catch (error) {
      // Los endpoints "nunca rompen": ante cualquier fallo, "sin sugerencia".
      registro.warn(`[ia] ${ruta}: ${error.message}`)
      return res.status(200).json({ sugerencia: null, veredicto: null, resumen: null })
    }
  }
}

module.exports = { crearManejadorIa, origenesPermitidos, LLAMADAS_POR_MINUTO_POR_IP, MAX_FOTO_BASE64 }
