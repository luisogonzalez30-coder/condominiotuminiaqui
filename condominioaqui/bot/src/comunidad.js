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
//   mis_asambleas    { condominio, codigo }                                  → citadas, en curso y recientes
//   votar            { condominio, codigo, asamblea, materia, opcion }       → el voto de la unidad
//
// Votar por la web vale como asistir a distancia. El voto se guarda con la etiqueta de la unidad
// (el acta dice quién votó qué, como en la sala) en votos_asamblea/{asamblea}__{materia}__{clave}:
// ese id es el mismo que usa el personal al anotar un voto en la sala, así que una unidad vota
// una sola vez por materia, por el canal que sea.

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

const OPCIONES_VOTO = ['si', 'no', 'abstencion']
const DIAS_ASAMBLEAS_CERRADAS = 120
const RE_MATERIA = /^m\d{1,3}$/

// La misma función que src/utils/asambleas.js (cyrb53). Las pruebas de los dos lados fijan
// los mismos resultados: si se cambia una, se cambia la otra.
function claveUnidad(etiqueta) {
  const texto = String(etiqueta ?? '').trim()
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}
const idVoto = (asamblea, materia, etiqueta) => `${asamblea}__${materia}__${claveUnidad(etiqueta)}`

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

// Lo que ve el residente de una asamblea: sin quién la creó ni la lista de asistentes.
function asambleaPublica(id, a, misVotos) {
  const resultados = new Map((a.resultados || []).map((r) => [r.materia_id, r]))
  return {
    id,
    tipo: a.tipo,
    titulo: a.titulo,
    fecha: a.fecha,
    hora_primera: a.hora_primera,
    hora_segunda: a.hora_segunda,
    modalidad: a.modalidad,
    lugar: a.modalidad === 'remota' ? '' : a.lugar || '',
    enlace: a.modalidad === 'presencial' ? '' : a.enlace || '',
    estado: a.estado,
    votacion_remota: a.votacion_remota === true,
    materias: (a.materias || []).map((m) => {
      const r = resultados.get(m.id)
      return {
        id: m.id,
        texto: m.texto,
        abierta: a.estado === 'En curso' && m.abierta === true,
        mi_voto: misVotos.get(m.id) || null,
        resultado: a.estado === 'Cerrada' && r ? { aprobada: r.aprobada === true, pct_si: r.pct_si ?? 0 } : null,
      }
    }),
  }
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

    async mis_asambleas({ condominio, codigo }) {
      const unidad = await unidadDe(condominio, codigo)
      if (!unidad) return [404, { error: 'No encontramos ese código de unidad' }]
      const desde = sumarDias(hoyEn(ahora()), -DIAS_ASAMBLEAS_CERRADAS)
      const snap = await db.collection('asambleas').where('condominio_id', '==', condominio).limit(100).get()
      const visibles = snap.docs.filter((d) => {
        const a = d.data()
        return a.estado === 'Citada' || a.estado === 'En curso' || (a.estado === 'Cerrada' && a.fecha >= desde)
      })
      const etiqueta = String(unidad.etiqueta || '')
      const refs = visibles.flatMap((d) => (d.data().materias || []).map((m) => db.collection('votos_asamblea').doc(idVoto(d.id, m.id, etiqueta))))
      const votos = refs.length ? await db.getAll(...refs) : []
      const porAsamblea = new Map()
      for (const v of votos) {
        if (!v.exists) continue
        const x = v.data()
        if (!porAsamblea.has(x.asamblea_id)) porAsamblea.set(x.asamblea_id, new Map())
        porAsamblea.get(x.asamblea_id).set(x.materia_id, x.opcion)
      }
      const asambleas = visibles
        .map((d) => asambleaPublica(d.id, d.data(), porAsamblea.get(d.id) || new Map()))
        .sort((a, b) => b.fecha.localeCompare(a.fecha))
      return [200, { asambleas }]
    },

    async votar({ condominio, codigo, asamblea, materia, opcion }) {
      const unidad = await unidadDe(condominio, codigo)
      if (!unidad) return [404, { error: 'No encontramos ese código de unidad' }]
      if (typeof asamblea !== 'string' || !RE_ID_DOC.test(asamblea)) return [404, { error: 'No encontramos esa asamblea' }]
      if (typeof materia !== 'string' || !RE_MATERIA.test(materia)) return [404, { error: 'No encontramos esa materia' }]
      if (!OPCIONES_VOTO.includes(opcion)) return [400, { error: 'Elige a favor, en contra o abstención' }]
      const etiqueta = String(unidad.etiqueta || '')
      const refAsamblea = db.collection('asambleas').doc(asamblea)
      const refVoto = db.collection('votos_asamblea').doc(idVoto(asamblea, materia, etiqueta))
      return db.runTransaction(async (tx) => {
        const [snapA, snapV] = await Promise.all([tx.get(refAsamblea), tx.get(refVoto)])
        const a = snapA.data()
        // Una asamblea de otro edificio responde igual que una inexistente.
        if (!a || a.condominio_id !== condominio) return [404, { error: 'No encontramos esa asamblea' }]
        if (a.estado !== 'En curso') return [409, { error: a.estado === 'Cerrada' ? 'La asamblea ya cerró' : 'La votación todavía no empieza' }]
        if (a.votacion_remota !== true) return [409, { error: 'En esta asamblea se vota en la sala' }]
        const m = (a.materias || []).find((x) => x.id === materia)
        if (!m) return [404, { error: 'No encontramos esa materia' }]
        if (m.abierta !== true) return [409, { error: 'La votación de esta materia no está abierta' }]
        if (snapV.exists) return [409, { error: 'Tu unidad ya votó esta materia' }]
        tx.create(refVoto, {
          condominio_id: condominio,
          asamblea_id: asamblea,
          materia_id: materia,
          unidad_etiqueta: limpio(etiqueta, 80),
          opcion,
          origen: 'remoto',
          creado_en: FieldValue.serverTimestamp(),
        })
        return [201, { voto: { materia, opcion } }]
      })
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

module.exports = { crearComunidad, normalizarPatente, RE_PATENTE, claveUnidad, idVoto }
