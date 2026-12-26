// /api/mp-oauth — el administrador conecta SU cuenta de Mercado Pago a su edificio (OAuth,
// Authorization code con PKCE).
//
//   POST { accion: 'iniciar',     condominio_id }  (con sesión de Firebase)  → { url } a Mercado Pago
//   POST { accion: 'estado',      condominio_id }                            → { conectado, estado, ... }
//   POST { accion: 'desconectar', condominio_id }                            → borra la conexión
//   GET  ?code=…&state=…   (Mercado Pago redirige acá)  → canjea el código y vuelve a la app
//
// Quién es el administrador sale del token de Firebase, nunca del cuerpo. El `state` es un
// secreto de un solo uso (10 minutos) guardado como huella en mp_oauth_estados con el edificio y
// el administrador que lo pidió: el callback no confía en nada que venga en la URL salvo ese
// state. El code_verifier de PKCE nunca sale del servidor.

const crypto = require('crypto')
const { FieldValue } = require('firebase-admin/firestore')
const { tieneAcceso } = require('./acceso')
const { consumirCupo } = require('./limites')
const { cabecerasCors } = require('./rutas-ia')
const { json } = require('./http')

const VIGENCIA_STATE_MS = 10 * 60_000 // el código de autorización de Mercado Pago dura 10 minutos
const LLAMADAS_POR_HORA_POR_IP = 60
const INICIOS_POR_HORA_POR_ADMIN = 20
const RE_CONDOMINIO = /^[a-z0-9]+(-[a-z0-9]+)*$/
const RE_STATE = /^[A-Za-z0-9_-]{43}$/

const huella = (v) => crypto.createHash('sha256').update(String(v)).digest('hex')
const aleatorio = (bytes) => crypto.randomBytes(bytes).toString('base64url')
const bearer = (peticion) => /^Bearer\s+(.+)$/i.exec(peticion.get('authorization') || '')?.[1] || null
const desafioPkce = (verificador) => crypto.createHash('sha256').update(verificador).digest('base64url')

function crearMpOauth({ db, auth, config, conexiones, permitidos, ahora = () => Date.now(), registro = console }) {
  const urlBot = String(config.urlBot || '').replace(/\/+$/, '')
  const urlApp = String(config.urlBase || '').replace(/\/+$/, '')
  const urlAutorizacion = String(config.mpAuthBase || 'https://auth.mercadopago.com').replace(/\/+$/, '')
  // Debe coincidir CARACTER por CARACTER con la que se registra en Mercado Pago Developers.
  const redirectUri = `${urlBot}/api/mp-oauth`
  const volver = (resultado) => json(302, '', { Location: `${urlApp}/panel/gastos-comunes?mp=${resultado}`, 'Cache-Control': 'no-store' })

  // El administrador que pide algo sobre un edificio: debe tener sesión, rol ADMINISTRADOR y
  // acceso a ESE edificio. → { uid } o { fallo: respuesta }
  async function administradorDe(peticion, condominioId, cabeceras) {
    const token = bearer(peticion)
    if (!token) return { fallo: json(401, { error: 'Falta iniciar sesión' }, cabeceras) }
    let uid
    try {
      uid = (await auth.verifyIdToken(token)).uid
    } catch {
      return { fallo: json(401, { error: 'Sesión inválida' }, cabeceras) }
    }
    const perfil = (await db.collection('usuarios_condominio').doc(uid).get()).data()
    if (!perfil) return { fallo: json(403, { error: 'Sin perfil en ningún condominio' }, cabeceras) }
    if (perfil.rol !== 'ADMINISTRADOR') return { fallo: json(403, { error: 'Solo un administrador puede conectar Mercado Pago' }, cabeceras) }
    if (!tieneAcceso(perfil, condominioId)) return { fallo: json(403, { error: 'No tienes acceso a ese edificio' }, cabeceras) }
    return { uid }
  }

  async function iniciar(uid, condominioId, cabeceras) {
    const cupo = await consumirCupo(db, `mpoauth_uid_${uid}`, INICIOS_POR_HORA_POR_ADMIN, 3600, ahora())
    if (!cupo.permitido) return json(429, { error: 'Demasiados intentos. Prueba más tarde.' }, cabeceras)
    const estado = aleatorio(32) // 43 caracteres
    const verificador = aleatorio(48) // 64 caracteres (PKCE pide 43 a 128)
    await db.collection('mp_oauth_estados').doc(huella(estado)).set({
      condominio_id: condominioId,
      uid,
      code_verifier: verificador,
      expira_en: ahora() + VIGENCIA_STATE_MS,
      usado: false,
      creado_en: FieldValue.serverTimestamp(),
    })
    const params = new URLSearchParams({
      client_id: config.mpClientId,
      response_type: 'code',
      platform_id: 'mp',
      state: estado,
      redirect_uri: redirectUri,
      code_challenge: desafioPkce(verificador),
      code_challenge_method: 'S256',
    })
    return json(200, { url: `${urlAutorizacion}/authorization?${params}` }, cabeceras)
  }

  // Vuelta de Mercado Pago. Todo fallo termina en una redirección a la app con ?mp=error: el
  // detalle va al registro (sin tokens ni código), no a la URL.
  async function retorno(peticion) {
    const estado = String(peticion.query.state || '')
    if (!RE_STATE.test(estado)) return volver('error')
    const refEstado = db.collection('mp_oauth_estados').doc(huella(estado))
    // Un solo uso: se consume antes de gastar el código, así repetir la URL no vale.
    const fila = await db.runTransaction(async (tx) => {
      const d = (await tx.get(refEstado)).data()
      if (!d || d.usado === true || (d.expira_en || 0) < ahora()) return null
      tx.update(refEstado, { usado: true })
      return d
    })
    if (!fila) return volver('error')
    if (peticion.query.error || !peticion.query.code) return volver(peticion.query.error === 'access_denied' ? 'cancelado' : 'error')

    try {
      // El administrador debe seguir siéndolo y seguir con acceso al edificio.
      const perfil = (await db.collection('usuarios_condominio').doc(fila.uid).get()).data()
      if (!perfil || perfil.rol !== 'ADMINISTRADOR' || !tieneAcceso(perfil, fila.condominio_id)) return volver('error')
      const r = await conexiones.pedirToken({
        grant_type: 'authorization_code',
        code: String(peticion.query.code),
        redirect_uri: redirectUri,
        code_verifier: fila.code_verifier,
        ...(config.mpTestToken ? { test_token: true } : {}),
      })
      if (!r.ok) {
        registro.warn(`[mp-oauth] Mercado Pago rechazó el código (${r.estado}): ${String(r.datos?.error || r.datos?.message || '').slice(0, 80)}`)
        return volver('error')
      }
      await conexiones.guardar(fila.condominio_id, r.datos, fila.uid)
      // Conectar es el consentimiento: desde acá el edificio cobra en su propia cuenta.
      await db.collection('condominios').doc(fila.condominio_id).update({ pagos_en_linea: true })
      registro.log(`[mp-oauth] ${fila.condominio_id}: cuenta de Mercado Pago conectada`)
      return volver('conectado')
    } catch (error) {
      registro.error(`[mp-oauth] no se pudo conectar ${fila.condominio_id}: ${error.message}`)
      return volver('error')
    }
  }

  return async function manejar(peticion) {
    if (peticion.method === 'GET') return retorno(peticion)

    const cabeceras = cabecerasCors(peticion.get('origin'), permitidos)
    if (peticion.method === 'OPTIONS') return json(204, '', cabeceras)
    if (peticion.method !== 'POST') return json(405, { error: 'Método no permitido' }, cabeceras)
    const cuerpo = peticion.body
    const condominioId = cuerpo?.condominio_id
    if (!cuerpo || typeof condominioId !== 'string' || !RE_CONDOMINIO.test(condominioId) || condominioId.length > 40) {
      return json(400, { error: 'Datos inválidos' }, cabeceras)
    }
    if (!['iniciar', 'estado', 'desconectar'].includes(cuerpo.accion)) return json(400, { error: 'Acción desconocida' }, cabeceras)

    const cupoIp = await consumirCupo(db, `mpoauth_ip_${huella(peticion.ip).slice(0, 16)}`, LLAMADAS_POR_HORA_POR_IP, 3600, ahora())
    if (!cupoIp.permitido) return json(429, { error: 'Demasiadas solicitudes. Intenta más tarde.' }, cabeceras)

    const { uid, fallo } = await administradorDe(peticion, condominioId, cabeceras)
    if (fallo) return fallo
    try {
      if (cuerpo.accion === 'iniciar') return await iniciar(uid, condominioId, cabeceras)
      if (cuerpo.accion === 'estado') return json(200, await conexiones.estado(condominioId), cabeceras)
      await conexiones.desconectar(condominioId)
      await db.collection('condominios').doc(condominioId).update({ pagos_en_linea: false })
      registro.log(`[mp-oauth] ${condominioId}: desconectado por ${uid}`)
      return json(200, { conectado: false, estado: 'sin_conexion' }, cabeceras)
    } catch (error) {
      registro.error(`[mp-oauth] ${cuerpo.accion} ${condominioId}: ${error.message}`)
      return json(500, { error: 'No se pudo completar la acción. Intenta de nuevo.' }, cabeceras)
    }
  }
}

module.exports = { crearMpOauth, desafioPkce }
