// Conexión de cada edificio con SU cuenta de Mercado Pago (OAuth, flujo Authorization code).
//
// Por qué existe: el dinero de los gastos comunes es de la comunidad, no de Edificia. Cada
// administración autoriza a la aplicación de Edificia a cobrar en su propia cuenta; el token
// que Mercado Pago entrega es el de ESA cuenta, así que el pago cae directo ahí.
//
// Dónde viven los tokens: mp_conexiones/{condominioId}, una colección que ningún cliente puede
// leer ni escribir (firestore.rules) y que solo toca este módulo con el Admin SDK. Además van
// cifrados con MP_TOKEN_KEY (Vercel): quien lea la base sin esa clave no obtiene nada utilizable.
//
// Vencimiento: el access_token dura 180 días y trae un refresh_token. Se renueva ANTES de
// vencer, por dos caminos: perezoso (al usarlo, si le quedan menos de 30 días) y proactivo
// (el barrido diario). La renovación toma un "arriendo" en el documento: Mercado Pago entrega un
// refresh_token nuevo en cada renovación, y dos renovaciones en paralelo gastarían el mismo.

const { FieldValue } = require('firebase-admin/firestore')
const { leerClave, cifrar, descifrar } = require('./cifrado')

const DIA_MS = 86_400_000
const MARGEN_RENOVACION_MS = 30 * DIA_MS
const ARRIENDO_MS = 60_000
const TIMEOUT_MS = 10_000
const RE_CONDOMINIO = /^[a-z0-9]+(-[a-z0-9]+)*$/

const contexto = (condominioId, campo) => `mp:${condominioId}:${campo}`

// Lo que se puede mostrar en el panel: nada secreto.
function vistaPublica(datos) {
  if (!datos) return { conectado: false, estado: 'sin_conexion' }
  return {
    conectado: datos.estado === 'activa',
    estado: datos.estado,
    cuenta: datos.mp_user_id ? `…${String(datos.mp_user_id).slice(-4)}` : null,
    modo_prueba: datos.live_mode === false,
    vence_en: datos.expira_en || null,
  }
}

function crearConexiones({ db, config, http = fetch, ahora = () => Date.now(), registro = console }) {
  const base = String(config.mpApiBase || 'https://api.mercadopago.com').replace(/\/+$/, '')
  const coleccion = db.collection('mp_conexiones')
  let claveMemo = null
  const clave = () => (claveMemo ||= leerClave(config.mpTokenKey))

  const ref = (condominioId) => {
    if (typeof condominioId !== 'string' || !RE_CONDOMINIO.test(condominioId)) throw new Error('Edificio inválido')
    return coleccion.doc(condominioId)
  }

  // POST /oauth/token (código de autorización o renovación). Devuelve { ok, estado, datos }.
  async function pedirToken(cuerpo) {
    const abortador = new AbortController()
    const reloj = setTimeout(() => abortador.abort(), TIMEOUT_MS)
    try {
      const r = await http(`${base}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ client_id: config.mpClientId, client_secret: config.mpClientSecret, ...cuerpo }),
        signal: abortador.signal,
      })
      const datos = await r.json().catch(() => ({}))
      return { ok: r.ok, estado: r.status, datos }
    } finally {
      clearTimeout(reloj)
    }
  }

  const tokensValidos = (t) => t && typeof t.access_token === 'string' && typeof t.refresh_token === 'string' &&
    t.access_token && t.refresh_token && Number.isFinite(Number(t.expires_in)) && Number(t.expires_in) > 0

  function documento(condominioId, t, extra = {}) {
    return {
      estado: 'activa',
      access_token_cifrado: cifrar(t.access_token, clave(), contexto(condominioId, 'access')),
      refresh_token_cifrado: cifrar(t.refresh_token, clave(), contexto(condominioId, 'refresh')),
      expira_en: ahora() + Number(t.expires_in) * 1000,
      mp_user_id: String(t.user_id ?? ''),
      public_key: typeof t.public_key === 'string' ? t.public_key : null,
      live_mode: t.live_mode !== false,
      renovando_hasta: 0,
      ultimo_error: null,
      ...extra,
    }
  }

  // Guarda (o reemplaza) la conexión del edificio con la respuesta de /oauth/token.
  async function guardar(condominioId, tokens, conectadoPor) {
    if (!tokensValidos(tokens)) throw new Error('Mercado Pago no devolvió los tokens esperados')
    await ref(condominioId).set(documento(condominioId, tokens, {
      conectado_por: conectadoPor,
      conectado_en: FieldValue.serverTimestamp(),
      renovado_en: FieldValue.serverTimestamp(),
    }))
  }

  async function estado(condominioId) {
    return vistaPublica((await ref(condominioId).get()).data())
  }

  async function desconectar(condominioId) {
    await ref(condominioId).delete()
  }

  async function marcarRevocada(condominioId, motivo) {
    await ref(condominioId).update({ estado: 'revocada', renovando_hasta: 0, ultimo_error: String(motivo).slice(0, 200) })
  }

  // Renueva el token de un edificio. Una sola renovación a la vez por edificio.
  // → 'renovado' | 'vigente' | 'en_curso' | 'revocada' | 'error' | 'sin_conexion'
  async function renovar(condominioId) {
    const r = ref(condominioId)
    const tomado = await db.runTransaction(async (tx) => {
      const d = (await tx.get(r)).data()
      if (!d) return { resultado: 'sin_conexion' }
      if (d.estado !== 'activa') return { resultado: d.estado === 'revocada' ? 'revocada' : 'sin_conexion' }
      if ((d.renovando_hasta || 0) > ahora()) return { resultado: 'en_curso' }
      // Otro proceso ya la renovó mientras este esperaba el turno: gastar otro refresh_token sobra.
      if ((d.expira_en || 0) - ahora() >= MARGEN_RENOVACION_MS) return { resultado: 'vigente' }
      tx.update(r, { renovando_hasta: ahora() + ARRIENDO_MS })
      return { resultado: 'tomado', refresh: descifrar(d.refresh_token_cifrado, clave(), contexto(condominioId, 'refresh')) }
    })
    if (tomado.resultado !== 'tomado') return tomado.resultado

    let respuesta
    try {
      respuesta = await pedirToken({ grant_type: 'refresh_token', refresh_token: tomado.refresh })
    } catch (error) {
      await r.update({ renovando_hasta: 0, ultimo_error: `red: ${error.message}`.slice(0, 200) })
      registro.warn(`[mp] renovación de ${condominioId}: sin respuesta (${error.message})`)
      return 'error'
    }
    if (!respuesta.ok) {
      // 400/401: Mercado Pago rechazó el refresh_token (el administrador revocó el acceso, o ya
      // se usó). No es reintentable: hay que reconectar. Cualquier otra cosa se reintenta.
      if (respuesta.estado === 400 || respuesta.estado === 401) {
        await marcarRevocada(condominioId, `renovación rechazada (${respuesta.estado})`)
        registro.warn(`[mp] ${condominioId}: Mercado Pago rechazó la renovación (${respuesta.estado}); requiere reconectar`)
        return 'revocada'
      }
      await r.update({ renovando_hasta: 0, ultimo_error: `renovación ${respuesta.estado}` })
      return 'error'
    }
    if (!tokensValidos(respuesta.datos)) {
      await r.update({ renovando_hasta: 0, ultimo_error: 'renovación con respuesta inesperada' })
      return 'error'
    }
    // El refresh_token anterior ya no sirve: si esta escritura fallara se perdería la
    // conexión, así que se reintenta una vez antes de rendirse.
    const nuevo = { ...documento(condominioId, respuesta.datos), renovado_en: FieldValue.serverTimestamp() }
    try {
      await r.update(nuevo)
    } catch {
      await r.update(nuevo)
    }
    return 'renovado'
  }

  // El token con el que cobrar por este edificio, renovándolo si le queda poco.
  // → { accessToken, userId } o null (sin conexión, revocada o vencida sin poder renovar).
  async function tokenDe(condominioId) {
    let d = (await ref(condominioId).get()).data()
    if (!d || d.estado !== 'activa') return null
    if ((d.expira_en || 0) - ahora() < MARGEN_RENOVACION_MS) {
      await renovar(condominioId)
      d = (await ref(condominioId).get()).data()
      if (!d || d.estado !== 'activa') return null
    }
    // Si la renovación no pudo (Mercado Pago caído), el token viejo sirve mientras no venza.
    if ((d.expira_en || 0) <= ahora()) return null
    return {
      accessToken: descifrar(d.access_token_cifrado, clave(), contexto(condominioId, 'access')),
      userId: d.mp_user_id || null,
    }
  }

  // Para el barrido diario: renueva lo que vence dentro del margen (así nada llega a vencer
  // aunque nadie cobre en ese edificio).
  async function renovarProximas({ limite = 50 } = {}) {
    // Solo un filtro de rango: con igualdad + rango sobre otro campo Firestore pediría un índice
    // compuesto. Las revocadas se descartan acá (son pocas).
    const lote = await coleccion.where('expira_en', '<', ahora() + MARGEN_RENOVACION_MS).limit(limite).get()
    const activas = lote.docs.filter((d) => d.data().estado === 'activa')
    const conteo = { revisadas: activas.length, renovado: 0, revocada: 0, error: 0, otras: 0 }
    for (const doc of activas) {
      const r = await renovar(doc.id).catch((e) => { registro.warn(`[mp] ${doc.id}: ${e.message}`); return 'error' })
      if (r in conteo) conteo[r] += 1
      else conteo.otras += 1
    }
    return conteo
  }

  return { guardar, estado, desconectar, renovar, tokenDe, renovarProximas, pedirToken }
}

module.exports = { crearConexiones, vistaPublica, MARGEN_RENOVACION_MS }
