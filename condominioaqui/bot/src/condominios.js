// POST /api/condominios — un administrador da de alta un edificio nuevo desde el panel.
//
// Por qué es un endpoint y no una escritura del navegador: crear un edificio también le da
// acceso al administrador que lo crea (agrega su id a `condominios_ids`), y esa lista es la
// llave de TODAS las reglas de Firestore. Si el navegador pudiera escribirla, un administrador
// podría darse acceso a la comunidad de otro cliente. Acá la escribe el Admin SDK, después de
// validar todo, y las reglas siguen negando cualquier escritura de `condominios` y de
// `condominios_ids` desde un cliente.
//
// El navegador solo manda los datos del edificio. Quién es el administrador sale del token de
// Firebase, nunca del cuerpo.

const crypto = require('crypto')
const { FieldValue } = require('firebase-admin/firestore')
const { edificiosDe } = require('./acceso')
const { consumirCupo } = require('./limites')
const { cabecerasCors } = require('./rutas-ia')
const { json } = require('./http')

const MAX_EDIFICIOS_POR_ADMIN = 30
const ALTAS_POR_HORA_POR_ADMIN = 10
const LLAMADAS_POR_HORA_POR_IP = 30
const MAX_UNIDADES = 3000

// Rutas de la app que un id de edificio taparía (/:condominioSlug).
const RESERVADOS = new Set([
  'login', 'panel', 'conserjeria', 'estado', 'demo', 'admin', 'api', 'assets', 'icons',
  'privacidad', 'terminos', 'ver-por-dentro', 'robots', 'sitemap', 'manifest',
])
const RE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const RE_COLOR = /^#[0-9a-fA-F]{6}$/

const ESPACIOS_POR_DEFECTO = ['Hall de acceso', 'Estacionamientos', 'Sala de basura', 'Sala multiuso', 'Jardines', 'Conserjería']
const EQUIPOS_POR_DEFECTO = ['Conserjería turno día', 'Conserjería turno noche', 'Maestro de mantención']

const huella = (v) => crypto.createHash('sha256').update(String(v)).digest('hex').slice(0, 16)
const bearer = (peticion) => /^Bearer\s+(.+)$/i.exec(peticion.get('authorization') || '')?.[1] || null
const texto = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v)
const entero = (v, min, max) => Number.isInteger(v) && v >= min && v <= max

// Valida y normaliza el cuerpo. NO copia lo que no conoce: lo que se guarda lo arma este
// código, no el navegador. → { datos } o { error }.
function validarAlta(cuerpo) {
  if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return { error: 'Cuerpo inválido' }
  const { id, nombre, torres, espacios_comunes: espacios, instalaciones, color, equipos } = cuerpo

  if (typeof id !== 'string' || id.length < 3 || id.length > 40 || !RE_ID.test(id)) {
    return { error: 'El identificador debe tener 3 a 40 letras minúsculas, números o guiones (ej. los-alerces)' }
  }
  if (RESERVADOS.has(id)) return { error: `El identificador "${id}" está reservado por la app` }
  if (!texto(nombre, 3, 80)) return { error: 'El nombre debe tener entre 3 y 80 caracteres' }

  if (!Array.isArray(torres) || torres.length < 1 || torres.length > 20) return { error: 'Indica entre 1 y 20 torres' }
  const torresOk = []
  let unidades = 0
  for (const t of torres) {
    if (!t || typeof t !== 'object' || !texto(t.nombre, 1, 40) || !entero(t.pisos, 1, 99) || !entero(t.unidades_por_piso, 1, 99)) {
      return { error: 'Cada torre necesita nombre (1 a 40), pisos (1 a 99) y unidades por piso (1 a 99)' }
    }
    unidades += t.pisos * t.unidades_por_piso
    torresOk.push({ nombre: t.nombre.trim(), pisos: t.pisos, unidades_por_piso: t.unidades_por_piso })
  }
  if (new Set(torresOk.map((t) => t.nombre.toLowerCase())).size !== torresOk.length) return { error: 'Hay torres con el mismo nombre' }
  if (unidades > MAX_UNIDADES) return { error: `Son demasiadas unidades (máximo ${MAX_UNIDADES})` }

  let espaciosOk = ESPACIOS_POR_DEFECTO
  if (espacios !== undefined) {
    if (!Array.isArray(espacios) || espacios.length > 30 || !espacios.every((e) => texto(e, 1, 60))) {
      return { error: 'Los espacios comunes son hasta 30 nombres de 1 a 60 caracteres' }
    }
    espaciosOk = espacios.map((e) => e.trim())
  }

  let equiposOk = EQUIPOS_POR_DEFECTO
  if (equipos !== undefined) {
    if (!Array.isArray(equipos) || equipos.length < 1 || equipos.length > 20 || !equipos.every((e) => texto(e, 1, 60))) {
      return { error: 'Los equipos son de 1 a 20 nombres de 1 a 60 caracteres' }
    }
    equiposOk = equipos.map((e) => e.trim())
  }

  const inst = instalaciones && typeof instalaciones === 'object' && !Array.isArray(instalaciones) ? instalaciones : {}
  if (color !== undefined && !(typeof color === 'string' && RE_COLOR.test(color))) return { error: 'El color debe ser hex de 6 dígitos (ej. #0f766e)' }
  const colorOk = color || '#0f766e'

  return {
    datos: {
      id,
      doc: {
        nombre: nombre.trim(),
        color_primario: colorOk,
        color_primario_oscuro: colorOk,
        torres: torresOk,
        espacios_comunes: espaciosOk,
        instalaciones: {
          tiene_ascensores: inst.ascensores === true,
          tiene_gas_comun: inst.gas === true,
          tiene_piscina: inst.piscina === true,
          tiene_grupo_electrogeno: inst.electrogeno === true,
        },
        equipos: equiposOk,
      },
    },
  }
}

function crearAltaCondominio({ db, auth, permitidos, registro = console, ahora = () => Date.now() }) {
  return async function manejar(peticion) {
    const cabeceras = cabecerasCors(peticion.get('origin'), permitidos)
    if (peticion.method === 'OPTIONS') return json(204, '', cabeceras)
    if (peticion.method !== 'POST') return json(405, { error: 'Método no permitido' }, cabeceras)
    const responder = (codigo, cuerpo) => json(codigo, cuerpo, cabeceras)

    const porIp = await consumirCupo(db, `alta_ip_${huella(peticion.ip)}`, LLAMADAS_POR_HORA_POR_IP, 3600, ahora())
    if (!porIp.permitido) return responder(429, { error: 'Demasiadas solicitudes. Intenta más tarde.' })

    const token = bearer(peticion)
    if (!token) return responder(401, { error: 'Falta iniciar sesión' })
    let uid
    try {
      uid = (await auth.verifyIdToken(token)).uid
    } catch {
      return responder(401, { error: 'Sesión inválida' })
    }

    const refPerfil = db.collection('usuarios_condominio').doc(uid)
    const perfilInicial = await refPerfil.get()
    if (!perfilInicial.exists) return responder(403, { error: 'Sin perfil en ningún condominio' })
    if (perfilInicial.data().rol !== 'ADMINISTRADOR') return responder(403, { error: 'Solo un administrador puede dar de alta un edificio' })

    const porAdmin = await consumirCupo(db, `alta_uid_${uid}`, ALTAS_POR_HORA_POR_ADMIN, 3600, ahora())
    if (!porAdmin.permitido) return responder(429, { error: 'Demasiados edificios creados en poco tiempo. Intenta más tarde.' })

    const { datos, error } = validarAlta(peticion.body)
    if (error) return responder(400, { error })

    try {
      const resultado = await db.runTransaction(async (tx) => {
        const refCondominio = db.collection('condominios').doc(datos.id)
        const [condominio, perfil] = await Promise.all([tx.get(refCondominio), tx.get(refPerfil)])
        if (condominio.exists) return { codigo: 409, cuerpo: { error: 'Ya existe un edificio con ese identificador. Elige otro.' } }
        // El perfil se relee DENTRO de la transacción: el rol y la lista que cuentan son los de ahora.
        if (!perfil.exists || perfil.data().rol !== 'ADMINISTRADOR') return { codigo: 403, cuerpo: { error: 'Solo un administrador puede dar de alta un edificio' } }
        const actuales = edificiosDe(perfil.data())
        if (actuales.length >= MAX_EDIFICIOS_POR_ADMIN) {
          return { codigo: 422, cuerpo: { error: `Llegaste al máximo de ${MAX_EDIFICIOS_POR_ADMIN} edificios por administrador` } }
        }
        const lista = [...actuales, datos.id]
        tx.create(refCondominio, { ...datos.doc, creado_por: uid, fecha_creacion: FieldValue.serverTimestamp() })
        tx.update(refPerfil, { condominios_ids: lista })
        return { codigo: 201, cuerpo: { id: datos.id, nombre: datos.doc.nombre, condominios_ids: lista } }
      })
      if (resultado.codigo === 201) registro.log(`[condominios] ${uid} creó el edificio ${datos.id}.`)
      return responder(resultado.codigo, resultado.cuerpo)
    } catch (e) {
      registro.error(`[condominios] no se pudo crear ${datos.id}: ${e.message}`)
      return responder(500, { error: 'No se pudo crear el edificio. Intenta de nuevo.' })
    }
  }
}

module.exports = { crearAltaCondominio, validarAlta, MAX_EDIFICIOS_POR_ADMIN, RESERVADOS }
