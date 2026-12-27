// POST /api/notificar — la app web avisa "esto acaba de pasar" para que salga el WhatsApp.
//
// Existe porque sin Cloud Functions (plan Blaze) no hay disparadores de Firestore: nadie se
// entera de que se creó un reporte a menos que alguien se lo diga. Lo dice la app, y como
// el navegador es un lugar hostil, este endpoint se diseñó para que NO se pueda abusar:
//
//   1. NUNCA recibe un teléfono ni un texto. Recibe un ID, y todo lo demás (a quién, qué
//      dice, si corresponde) se lee de Firestore. Nadie puede usarlo para escribirle a un
//      número arbitrario ni para hacerle decir algo al bot.
//   2. NUNCA confía en el estado que afirma el cliente. "Este reporte quedó resuelto" se
//      comprueba contra el documento; si no es verdad, no se envía.
//   3. Es idempotente: el libro garantiza un mensaje por evento. Repetir la llamada, o que
//      la hagan dos personas, no manda nada de más.
//   4. Lo que solo puede hacer el personal (resolver, emitir cobros, revisar comprobantes)
//      exige un token de Firebase Auth válido, de un usuario del MISMO condominio y, para la
//      cobranza, con rol ADMINISTRADOR.
//   5. Tope de llamadas por IP.
//
// El residente sin cuenta solo puede pedir un tipo de aviso: "reporte_creado", y solo sobre un
// reporte que existe, es reciente y tiene teléfono guardado al crearlo.
//
// Límite que no se puede cerrar desde acá: quien crea un reporte puede escribir CUALQUIER
// teléfono en el formulario, y entonces ese número recibe "recibimos tu reporte". Ya ocurría
// con el bot anterior. Lo acotan el enfriamiento de 60 s por dispositivo de firestore.rules y
// el tope por IP de este endpoint; solo se cierra del todo con un código de verificación.

const { tieneAcceso } = require('./acceso')
const crypto = require('crypto')
const { consumirCupo } = require('./limites')
const { cabecerasCors } = require('./rutas-ia')
const { json } = require('./http')

const LLAMADAS_POR_MINUTO_POR_IP = 30
const MAX_COBROS_POR_LLAMADA = 50
const RE_ID_DOC = /^[A-Za-z0-9]{20}$/
const RE_ID_COBRO = /^[2-9A-HJKMNP-Z]{12}_\d{4}-(0[1-9]|1[0-2])$/

// Se exige que sea TEXTO: validar String(valor) deja pasar un número de 20 dígitos que luego
// revienta al usarlo como ruta de Firestore.
const esIdDoc = (v) => typeof v === 'string' && RE_ID_DOC.test(v)
const esIdCobro = (v) => typeof v === 'string' && RE_ID_COBRO.test(v)

const huella = (ip) => crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16)
const bearer = (peticion) => /^Bearer\s+(.+)$/i.exec(peticion.get('authorization') || '')?.[1] || null

function crearNotificador({ db, auth, avisos, permitidos, registro = console, ahora = () => Date.now() }) {
  async function autenticarPersonal(peticion) {
    const token = bearer(peticion)
    if (!token) return { error: json(401, { error: 'Falta iniciar sesión' }) }
    let uid
    try {
      uid = (await auth.verifyIdToken(token)).uid
    } catch {
      return { error: json(401, { error: 'Sesión inválida' }) }
    }
    const perfil = await db.collection('usuarios_condominio').doc(uid).get()
    if (!perfil.exists) return { error: json(403, { error: 'Sin perfil en ningún condominio' }) }
    return { perfil: perfil.data() }
  }

  const resultadoDe = (r) => (r ? r.resultado : 'sin_cambio')

  // Si el envío falla por algo pasajero, la entrega ya dejó el libro en "fallido_transitorio" y
  // el barrido lo reintenta: al navegador le basta saber que no salió todavía.
  async function conReintentoDiferido(fn) {
    try {
      return json(200, { resultado: await fn() })
    } catch (error) {
      registro.warn(`[notificar] el envío falló, queda para el barrido: ${error.message}`)
      return json(202, { resultado: 'reintentar' })
    }
  }

  return async function manejar(peticion) {
    const cabeceras = cabecerasCors(peticion.get('origin'), permitidos)
    if (peticion.method === 'OPTIONS') return json(204, '', cabeceras)
    if (peticion.method !== 'POST') return json(405, { error: 'Método no permitido' }, cabeceras)

    const cupo = await consumirCupo(db, `notif_${huella(peticion.ip)}`, LLAMADAS_POR_MINUTO_POR_IP, 60, ahora())
    if (!cupo.permitido) return json(429, { error: 'Demasiadas solicitudes' }, cabeceras)

    const cuerpo = peticion.body && typeof peticion.body === 'object' ? peticion.body : {}
    const respuesta = await despachar(peticion, cuerpo)
    return { ...respuesta, cabeceras: { ...cabeceras, ...respuesta.cabeceras } }
  }

  async function despachar(peticion, cuerpo) {
    const { tipo } = cuerpo

    // ── Único aviso que puede pedir un residente sin cuenta ──
    if (tipo === 'reporte_creado') {
      if (!esIdDoc(cuerpo.id)) return json(400, { error: 'ID inválido' })
      const snap = await db.collection('solicitudes').doc(cuerpo.id).get()
      if (!snap.exists) return json(404, { error: 'No existe' })
      return conReintentoDiferido(async () => resultadoDe(await avisos.alCrearSolicitud(cuerpo.id, snap.data())))
    }

    // ── Lo demás es del personal ──
    if (!['reporte_resuelto', 'cobros_emitidos', 'comprobante_revisado', 'encomienda_recibida'].includes(tipo)) {
      return json(400, { error: 'Tipo de aviso desconocido' })
    }
    const { perfil, error } = await autenticarPersonal(peticion)
    if (error) return error

    if (tipo === 'reporte_resuelto') {
      if (!esIdDoc(cuerpo.id)) return json(400, { error: 'ID inválido' })
      const snap = await db.collection('solicitudes').doc(cuerpo.id).get()
      if (!snap.exists) return json(404, { error: 'No existe' })
      const despues = snap.data()
      if (!tieneAcceso(perfil, despues.condominio_id)) return json(403, { error: 'Es de otro condominio' })
      // La verdad es el documento, no lo que diga el navegador.
      if (despues.estado !== 'Resuelto') return json(409, { resultado: 'no_resuelto' })
      return conReintentoDiferido(async () =>
        resultadoDe(await avisos.alActualizarSolicitud(cuerpo.id, { ...despues, estado: 'En Proceso' }, despues)),
      )
    }

    // Una encomienda la recibe conserjería o la administración.
    if (tipo === 'encomienda_recibida') {
      if (!['ADMINISTRADOR', 'CONSERJERIA'].includes(perfil.rol)) return json(403, { error: 'Solo conserjería o la administración' })
      if (!esIdDoc(cuerpo.id)) return json(400, { error: 'ID inválido' })
      const snap = await db.collection('encomiendas').doc(cuerpo.id).get()
      if (!snap.exists) return json(404, { error: 'No existe' })
      const e = snap.data()
      if (!tieneAcceso(perfil, e.condominio_id)) return json(403, { error: 'Es de otro condominio' })
      if (e.estado !== 'En conserjería') return json(409, { resultado: 'ya_retirada' })
      return conReintentoDiferido(async () => resultadoDe(await avisos.alRecibirEncomienda(cuerpo.id, e)))
    }

    // La cobranza es solo de la administración (el Comité fiscaliza, no cobra).
    if (perfil.rol !== 'ADMINISTRADOR') return json(403, { error: 'Solo la administración' })

    if (tipo === 'cobros_emitidos') {
      const ids = Array.isArray(cuerpo.ids) ? cuerpo.ids : []
      if (ids.length === 0 || ids.length > MAX_COBROS_POR_LLAMADA || !ids.every(esIdCobro)) {
        return json(400, { error: `Se esperan entre 1 y ${MAX_COBROS_POR_LLAMADA} cobros válidos` })
      }
      const conteo = {}
      let pendiente = false
      for (const id of ids) {
        const snap = await db.collection('gastos_comunes').doc(id).get()
        if (!snap.exists || !tieneAcceso(perfil, snap.data().condominio_id)) {
          conteo.ignorado = (conteo.ignorado || 0) + 1
          continue
        }
        try {
          const r = resultadoDe(await avisos.alCrearCobro(id, snap.data()))
          conteo[r] = (conteo[r] || 0) + 1
        } catch (e) {
          pendiente = true
          registro.warn(`[notificar] cobro ${id}: ${e.message}`)
        }
      }
      return json(pendiente ? 202 : 200, { resultado: conteo })
    }

    // comprobante_revisado
    if (!esIdCobro(cuerpo.id)) return json(400, { error: 'ID inválido' })
    const snap = await db.collection('gastos_comunes').doc(cuerpo.id).get()
    if (!snap.exists) return json(404, { error: 'No existe' })
    const despues = snap.data()
    if (!tieneAcceso(perfil, despues.condominio_id)) return json(403, { error: 'Es de otro condominio' })
    const antes = revisionPrevia(despues)
    if (!antes) return json(409, { resultado: 'sin_revision' })
    return conReintentoDiferido(async () => resultadoDe(await avisos.alActualizarCobro(cuerpo.id, antes, despues)))
  }
}

// Reconstruye el "antes" de una revisión de comprobante a partir de cómo quedó el cobro: un
// cobro pagado que conserva su comprobante fue APROBADO; uno vuelto a pendiente que trae el
// motivo del rechazo fue RECHAZADO. Un pago registrado a mano (sin comprobante) no es una revisión.
function revisionPrevia(cobro) {
  const aprobado = cobro.estado === 'Pagado' && Boolean(cobro.comprobante_url)
  const rechazado = cobro.estado === 'Pendiente' && Boolean(cobro.motivo_rechazo) && !cobro.comprobante_url
  return aprobado || rechazado ? { ...cobro, estado: 'Comprobante enviado' } : null
}

module.exports = { crearNotificador, revisionPrevia, LLAMADAS_POR_MINUTO_POR_IP, MAX_COBROS_POR_LLAMADA }
