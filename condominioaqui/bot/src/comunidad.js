// POST /api/comunidad — lo que el residente hace con el código de su unidad, fuera de los pagos
// y las reservas: por ahora, autorizar visitas para que conserjería las deje pasar.
//
// Por qué por el servidor: el residente no tiene cuenta, su llave es el código de la unidad, y
// firestore.rules no puede comprobar que quien escribe lo conoce sin dejarlo a la vista del
// personal. Igual que en reservas, la visita guarda la HUELLA del código, no el código.
//
// Qué ve conserjería de una visita (visitas/{auto}): el nombre de la visita, la fecha, la patente
// si viene en auto, una nota corta y la unidad que la autorizó (por etiqueta). Es lo mismo que
// hoy anota en el cuaderno de la portería, pero escrito por el propio residente.
//
// Acciones (campo `accion` del cuerpo):
//   autorizar_visita { condominio, codigo, nombre, fecha, patente?, nota? }  → la visita
//   mis_visitas      { condominio, codigo }                                  → las de la unidad
//   cancelar_visita  { condominio, codigo, visita }                          → anula una propia
//   mis_encomiendas  { condominio, codigo }                                  → lo que espera en conserjería

const crypto = require('crypto')
const { FieldValue } = require('firebase-admin/firestore')
const { consumirCupo } = require('./limites')
const { cabecerasCors } = require('./rutas-ia')
const { json } = require('./http')
const { hoyEn, sumarDias, huellaUnidad } = require('./reservas')

const LLAMADAS_POR_HORA_POR_IP = 120
const VISITAS_POR_DIA_POR_UNIDAD = 20
const DIAS_ANTICIPACION_VISITA = 30
const RE_CODIGO = /^[2-9A-HJKMNP-Z]{12}$/
const RE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const RE_PATENTE = /^(?:[A-Z]{2}\d{4}|[A-Z]{4}\d{2}|[A-Z]{3}\d{2}|[A-Z]{2}\d{3})$/
const RE_ID_DOC = /^[A-Za-z0-9]{10,40}$/

const huellaIp = (ip) => crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16)
const normalizarPatente = (t) => String(t ?? '').toUpperCase().replace(/[\s.\-·]/g, '')
// Un texto de una línea, sin espacios de más ni caracteres de control.
const limpio = (t, max) => String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

function fechaValida(fecha, hoy) {
  if (typeof fecha !== 'string' || !RE_FECHA.test(fecha)) return false
  if (new Date(`${fecha}T12:00:00Z`).toISOString().slice(0, 10) !== fecha) return false
  return fecha >= hoy && fecha <= sumarDias(hoy, DIAS_ANTICIPACION_VISITA)
}

// Lo que ve el residente de una visita: sin la huella ni quién del personal la registró.
function publica(id, v) {
  return { id, nombre: v.nombre, fecha: v.fecha, patente: v.patente || '', nota: v.nota || '', estado: v.estado }
}

function crearComunidad({ db, permitidos, registro = console, ahora = () => Date.now() }) {
  async function unidadDe(condominio, codigo) {
    if (typeof codigo !== 'string' || !RE_CODIGO.test(codigo)) return null
    const u = (await db.collection('cuentas_unidad').doc(codigo).get()).data()
    if (!u || u.activa !== true || u.condominio_id !== condominio) return null
    return u
  }

  const acciones = {
    async autorizar_visita({ condominio, codigo, nombre, fecha, patente, nota, origen = 'residente' }) {
      const unidad = await unidadDe(condominio, codigo)
      if (!unidad) return [404, { error: 'No encontramos ese código de unidad' }]
      const quien = limpio(nombre, 60)
      if (quien.length < 2) return [400, { error: 'Escribe el nombre de la visita' }]
      const hoy = hoyEn(ahora())
      if (!fechaValida(fecha, hoy)) return [400, { error: `Elige una fecha entre hoy y ${DIAS_ANTICIPACION_VISITA} días más` }]
      const placa = normalizarPatente(patente)
      if (placa && !RE_PATENTE.test(placa)) return [400, { error: 'Esa patente no tiene un formato chileno válido (por ejemplo BCDF12 o AB1234)' }]

      const huella = huellaUnidad(codigo)
      const cupo = await consumirCupo(db, `visita_unidad_${huella}`, VISITAS_POR_DIA_POR_UNIDAD, 86_400, ahora())
      if (!cupo.permitido) return [429, { error: 'Demasiadas visitas autorizadas hoy desde esta unidad. Avisa directo a conserjería.' }]

      const doc = {
        condominio_id: condominio,
        fecha,
        nombre: quien,
        patente: placa,
        nota: limpio(nota, 120),
        unidad_etiqueta: limpio(unidad.etiqueta, 80),
        unidad_huella: huella,
        estado: 'Autorizada',
        origen: origen === 'whatsapp' ? 'whatsapp' : 'residente',
        creada_en: FieldValue.serverTimestamp(),
      }
      const ref = await db.collection('visitas').add(doc)
      return [201, { visita: publica(ref.id, doc) }]
    },

    async mis_visitas({ condominio, codigo }) {
      const unidad = await unidadDe(condominio, codigo)
      if (!unidad) return [404, { error: 'No encontramos ese código de unidad' }]
      const desde = sumarDias(hoyEn(ahora()), -7)
      const snap = await db.collection('visitas').where('unidad_huella', '==', huellaUnidad(codigo)).limit(200).get()
      const visitas = snap.docs
        .filter((d) => d.data().condominio_id === condominio && d.data().fecha >= desde)
        .map((d) => publica(d.id, d.data()))
        .sort((a, b) => b.fecha.localeCompare(a.fecha))
      return [200, { visitas }]
    },

    async cancelar_visita({ condominio, codigo, visita }) {
      const unidad = await unidadDe(condominio, codigo)
      if (!unidad) return [404, { error: 'No encontramos ese código de unidad' }]
      if (typeof visita !== 'string' || !RE_ID_DOC.test(visita)) return [404, { error: 'No encontramos esa visita' }]
      const ref = db.collection('visitas').doc(visita)
      return db.runTransaction(async (tx) => {
        const v = (await tx.get(ref)).data()
        // Una visita ajena responde igual que una inexistente.
        if (!v || v.condominio_id !== condominio || v.unidad_huella !== huellaUnidad(codigo)) return [404, { error: 'No encontramos esa visita' }]
        if (v.estado !== 'Autorizada') return [409, { error: v.estado === 'Ingresó' ? 'Esa visita ya ingresó' : 'Esa visita ya estaba anulada' }]
        tx.update(ref, { estado: 'Cancelada', cancelada_en: FieldValue.serverTimestamp() })
        return [200, { visita: publica(visita, { ...v, estado: 'Cancelada' }) }]
      })
    },

    // Lo que espera a la unidad en conserjería. Sin quién lo recibió ni quién lo retiró.
    async mis_encomiendas({ condominio, codigo }) {
      const unidad = await unidadDe(condominio, codigo)
      if (!unidad) return [404, { error: 'No encontramos ese código de unidad' }]
      const snap = await db.collection('encomiendas')
        .where('condominio_id', '==', condominio)
        .where('unidad_etiqueta', '==', String(unidad.etiqueta || ''))
        .where('estado', '==', 'En conserjería')
        .limit(50)
        .get()
      const encomiendas = snap.docs
        .map((d) => ({ id: d.id, descripcion: d.data().descripcion || '', destinatario: d.data().destinatario || '', recibida_ms: d.data().recibida_en?.toMillis?.() ?? null }))
        .sort((a, b) => (b.recibida_ms ?? 0) - (a.recibida_ms ?? 0))
      return [200, { encomiendas }]
    },
  }

  async function manejar(peticion) {
    const cabeceras = cabecerasCors(peticion.get('origin'), permitidos)
    if (peticion.method === 'OPTIONS') return json(204, '', cabeceras)
    if (peticion.method !== 'POST') return json(405, { error: 'Método no permitido' }, cabeceras)
    const cuerpo = peticion.body
    if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return json(400, { error: 'Cuerpo inválido' }, cabeceras)
    if (typeof cuerpo.accion !== 'string' || !Object.hasOwn(acciones, cuerpo.accion)) return json(400, { error: 'Acción desconocida' }, cabeceras)
    const condominio = cuerpo.condominio
    if (typeof condominio !== 'string' || !RE_ID.test(condominio) || condominio.length > 40) return json(400, { error: 'Condominio inválido' }, cabeceras)
    const porIp = await consumirCupo(db, `comunidad_ip_${huellaIp(peticion.ip)}`, LLAMADAS_POR_HORA_POR_IP, 3600, ahora())
    if (!porIp.permitido) return json(429, { error: 'Demasiadas solicitudes. Intenta más tarde.' }, cabeceras)
    try {
      // El navegador no elige el origen: una visita autorizada por la web es del residente.
      const [codigo, respuesta] = await acciones[cuerpo.accion]({ ...cuerpo, condominio, origen: 'residente' })
      return json(codigo, respuesta, cabeceras)
    } catch (e) {
      registro.error(`[comunidad] ${cuerpo.accion} en ${condominio} falló: ${e.message}`)
      return json(500, { error: 'No se pudo completar. Intenta de nuevo.' }, cabeceras)
    }
  }
  // El conserje de WhatsApp usa las mismas acciones con el código de la unidad del vecino.
  manejar.acciones = acciones
  return manejar
}

module.exports = { crearComunidad, normalizarPatente, RE_PATENTE }
