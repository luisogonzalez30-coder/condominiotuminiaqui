// POST /api/reservas — el residente reserva un espacio común (quincho, sala multiuso…).
//
// Por qué pasa por el servidor y no es una escritura del navegador: el residente no tiene
// cuenta, su llave es el código de la unidad, y firestore.rules no puede comprobar que quien
// escribe conoce ese código sin dejarlo guardado en un documento que otros leen. Además hay que
// impedir dos reservas del mismo bloque y contar cuántas tiene ya la unidad: las dos cosas se
// hacen acá, en una transacción.
//
// Qué guarda cada reserva (reservas/{condominio}__{espacio}__{fecha}__{bloque}):
//   - el id es el bloque mismo: una segunda reserva del mismo bloque choca con la primera;
//   - NO guarda el código de la unidad (es una contraseña y el personal lee estas reservas),
//     sino su huella (sha256), que alcanza para reconocer "mis reservas" y para cancelar.
//
// Acciones (campo `accion` del cuerpo):
//   disponibilidad { condominio, espacio, fecha }               → bloques del día, libres u ocupados
//   crear          { condominio, codigo, espacio, fecha, bloque } → la reserva
//   mias           { condominio, codigo }                         → reservas de la unidad
//   cancelar       { condominio, codigo, reserva }                → cancela una propia, futura

const crypto = require('crypto')
const { FieldValue } = require('firebase-admin/firestore')
const { consumirCupo } = require('./limites')
const { cabecerasCors } = require('./rutas-ia')
const { json } = require('./http')

const ZONA = 'America/Santiago'
const LLAMADAS_POR_HORA_POR_IP = 120
const RESERVAS_POR_DIA_POR_UNIDAD = 10
const RE_CODIGO = /^[2-9A-HJKMNP-Z]{12}$/
const RE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/

const huellaUnidad = (codigo) => crypto.createHash('sha256').update(`unidad:${codigo}`).digest('hex').slice(0, 32)
const huellaIp = (ip) => crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16)
const idReserva = (condominio, espacio, fecha, bloque) => `${condominio}__${espacio}__${fecha}__${bloque}`

// "Hoy" en Chile, no en UTC: a las 22:00 de Santiago ya es mañana en UTC.
function hoyEn(ahoraMs, zona = ZONA) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(ahoraMs))
}

function sumarDias(fechaISO, dias) {
  const d = new Date(`${fechaISO}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

// Una fecha real (no 2026-02-31) y dentro de [hoy, hoy + días de anticipación].
function fechaReservable(fecha, hoy, diasAnticipacion) {
  if (typeof fecha !== 'string' || !RE_FECHA.test(fecha)) return false
  if (new Date(`${fecha}T12:00:00Z`).toISOString().slice(0, 10) !== fecha) return false
  return fecha >= hoy && fecha <= sumarDias(hoy, diasAnticipacion)
}

// Normaliza la configuración de un espacio tal como está en Firestore. Lo que no tenga forma
// válida se descarta: el residente no puede reservar un bloque mal configurado.
function leerEspacio(id, d) {
  if (!d || d.activo !== true || typeof d.nombre !== 'string') return null
  const bloques = (Array.isArray(d.bloques) ? d.bloques : [])
    .filter((b) => b && RE_HORA.test(b.inicio) && RE_HORA.test(b.fin) && b.inicio < b.fin)
    .map((b) => ({ inicio: b.inicio, fin: b.fin }))
  if (bloques.length === 0) return null
  const entero = (v, min, max, defecto) => (Number.isInteger(v) && v >= min && v <= max ? v : defecto)
  return {
    id,
    nombre: d.nombre,
    bloques,
    diasAnticipacion: entero(d.dias_anticipacion, 1, 90, 30),
    maxPorUnidad: entero(d.max_por_unidad, 1, 10, 2),
  }
}

// Lo que ve el residente de una reserva: sin huella ni datos de quién canceló.
function publica(id, d) {
  return {
    id,
    espacio: d.espacio_id,
    espacio_nombre: d.espacio_nombre,
    fecha: d.fecha,
    inicio: d.inicio,
    fin: d.fin,
    estado: d.estado,
    motivo_cancelacion: d.estado === 'Cancelada' ? d.motivo_cancelacion || '' : undefined,
    // Quién canceló, sin el uid de la persona: el vecino solo necesita saber si fue la administración.
    cancelada_por: d.estado === 'Cancelada' ? (d.cancelada_por === 'residente' ? 'residente' : 'administracion') : undefined,
  }
}

function crearReservas({ db, permitidos, registro = console, ahora = () => Date.now() }) {
  async function unidadDe(condominio, codigo) {
    if (typeof codigo !== 'string' || !RE_CODIGO.test(codigo)) return null
    const snap = await db.collection('cuentas_unidad').doc(codigo).get()
    const u = snap.data()
    // Un código desactivado o de otro edificio da lo mismo que uno inexistente.
    if (!u || u.activa !== true || u.condominio_id !== condominio) return null
    return u
  }

  async function espacioDe(condominio, espacio) {
    if (typeof espacio !== 'string' || !RE_ID.test(espacio) || espacio.length > 40) return null
    const snap = await db.collection('condominios').doc(condominio).collection('espacios_reservables').doc(espacio).get()
    return snap.exists ? leerEspacio(espacio, snap.data()) : null
  }

  const acciones = {
    async disponibilidad({ condominio, espacio, fecha }) {
      const esp = await espacioDe(condominio, espacio)
      if (!esp) return [404, { error: 'Ese espacio no se puede reservar' }]
      const hoy = hoyEn(ahora())
      if (!fechaReservable(fecha, hoy, esp.diasAnticipacion)) {
        return [400, { error: `Elige una fecha entre hoy y ${esp.diasAnticipacion} días más` }]
      }
      const refs = esp.bloques.map((_, i) => db.collection('reservas').doc(idReserva(condominio, espacio, fecha, i)))
      const snaps = await db.getAll(...refs)
      return [200, {
        espacio: esp.nombre,
        fecha,
        bloques: esp.bloques.map((b, i) => ({
          bloque: i, inicio: b.inicio, fin: b.fin,
          libre: !(snaps[i].exists && snaps[i].data().estado === 'Confirmada'),
        })),
      }]
    },

    async crear({ condominio, codigo, espacio, fecha, bloque }) {
      const unidad = await unidadDe(condominio, codigo)
      if (!unidad) return [404, { error: 'No encontramos ese código de unidad' }]
      const esp = await espacioDe(condominio, espacio)
      if (!esp) return [404, { error: 'Ese espacio no se puede reservar' }]
      const hoy = hoyEn(ahora())
      if (!fechaReservable(fecha, hoy, esp.diasAnticipacion)) {
        return [400, { error: `Elige una fecha entre hoy y ${esp.diasAnticipacion} días más` }]
      }
      if (!Number.isInteger(bloque) || bloque < 0 || bloque >= esp.bloques.length) return [400, { error: 'Ese horario no existe' }]

      const huella = huellaUnidad(codigo)
      const cupo = await consumirCupo(db, `reserva_unidad_${huella}`, RESERVAS_POR_DIA_POR_UNIDAD, 86_400, ahora())
      if (!cupo.permitido) return [429, { error: 'Demasiadas reservas hoy desde esta unidad. Intenta mañana.' }]

      const id = idReserva(condominio, espacio, fecha, bloque)
      const ref = db.collection('reservas').doc(id)
      return db.runTransaction(async (tx) => {
        const [actual, propias] = await Promise.all([
          tx.get(ref),
          tx.get(db.collection('reservas').where('unidad_huella', '==', huella)),
        ])
        if (actual.exists && actual.data().estado === 'Confirmada') return [409, { error: 'Ese horario ya está reservado' }]
        const vigentes = propias.docs.filter((d) => {
          const r = d.data()
          return r.condominio_id === condominio && r.espacio_id === espacio && r.estado === 'Confirmada' && r.fecha >= hoy
        }).length
        if (vigentes >= esp.maxPorUnidad) {
          return [422, { error: `Tu unidad ya tiene ${vigentes} ${vigentes === 1 ? 'reserva' : 'reservas'} de este espacio. Máximo ${esp.maxPorUnidad}.` }]
        }
        const b = esp.bloques[bloque]
        const doc = {
          condominio_id: condominio,
          espacio_id: espacio,
          espacio_nombre: esp.nombre,
          fecha,
          mes: fecha.slice(0, 7),
          bloque,
          inicio: b.inicio,
          fin: b.fin,
          unidad_huella: huella,
          unidad_etiqueta: String(unidad.etiqueta || '').slice(0, 80),
          estado: 'Confirmada',
          creada_en: FieldValue.serverTimestamp(),
        }
        // Un bloque cancelado se puede volver a tomar: se reescribe el documento.
        tx.set(ref, doc)
        return [201, { reserva: publica(id, doc) }]
      })
    },

    async mias({ condominio, codigo }) {
      const unidad = await unidadDe(condominio, codigo)
      if (!unidad) return [404, { error: 'No encontramos ese código de unidad' }]
      const desde = sumarDias(hoyEn(ahora()), -30)
      const snap = await db.collection('reservas').where('unidad_huella', '==', huellaUnidad(codigo)).limit(200).get()
      const reservas = snap.docs
        .filter((d) => d.data().condominio_id === condominio && d.data().fecha >= desde)
        .map((d) => publica(d.id, d.data()))
        .sort((a, b) => (a.fecha + a.inicio).localeCompare(b.fecha + b.inicio))
      return [200, { reservas }]
    },

    async cancelar({ condominio, codigo, reserva }) {
      const unidad = await unidadDe(condominio, codigo)
      if (!unidad) return [404, { error: 'No encontramos ese código de unidad' }]
      if (typeof reserva !== 'string' || reserva.length > 200 || !reserva.startsWith(`${condominio}__`)) {
        return [404, { error: 'No encontramos esa reserva' }]
      }
      const ref = db.collection('reservas').doc(reserva)
      const hoy = hoyEn(ahora())
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref)
        const r = snap.data()
        // Una reserva ajena responde igual que una inexistente: no confirma que existe.
        if (!r || r.unidad_huella !== huellaUnidad(codigo)) return [404, { error: 'No encontramos esa reserva' }]
        if (r.estado !== 'Confirmada') return [409, { error: 'Esa reserva ya estaba cancelada' }]
        if (r.fecha < hoy) return [409, { error: 'Esa reserva ya pasó' }]
        tx.update(ref, {
          estado: 'Cancelada',
          cancelada_en: FieldValue.serverTimestamp(),
          cancelada_por: 'residente',
          motivo_cancelacion: 'Cancelada por la unidad',
        })
        return [200, { reserva: publica(reserva, { ...r, estado: 'Cancelada', cancelada_por: 'residente', motivo_cancelacion: 'Cancelada por la unidad' }) }]
      })
    },
  }

  async function manejar(peticion) {
    const cabeceras = cabecerasCors(peticion.get('origin'), permitidos)
    if (peticion.method === 'OPTIONS') return json(204, '', cabeceras)
    if (peticion.method !== 'POST') return json(405, { error: 'Método no permitido' }, cabeceras)

    const cuerpo = peticion.body
    if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return json(400, { error: 'Cuerpo inválido' }, cabeceras)
    const accion = acciones[cuerpo.accion]
    if (!Object.hasOwn(acciones, cuerpo.accion)) return json(400, { error: 'Acción desconocida' }, cabeceras)
    const condominio = cuerpo.condominio
    if (typeof condominio !== 'string' || !RE_ID.test(condominio) || condominio.length > 40) {
      return json(400, { error: 'Condominio inválido' }, cabeceras)
    }

    const porIp = await consumirCupo(db, `reservas_ip_${huellaIp(peticion.ip)}`, LLAMADAS_POR_HORA_POR_IP, 3600, ahora())
    if (!porIp.permitido) return json(429, { error: 'Demasiadas solicitudes. Intenta más tarde.' }, cabeceras)

    try {
      const [codigo, respuesta] = await accion({ ...cuerpo, condominio })
      if (codigo === 201) registro.log(`[reservas] nueva reserva en ${condominio}: ${respuesta.reserva.id}`)
      return json(codigo, respuesta, cabeceras)
    } catch (e) {
      registro.error(`[reservas] ${cuerpo.accion} en ${condominio} falló: ${e.message}`)
      return json(500, { error: 'No se pudo completar. Intenta de nuevo.' }, cabeceras)
    }
  }
  // El conserje de WhatsApp usa las mismas acciones, con el código de la unidad del vecino.
  manejar.acciones = acciones
  manejar.espacioDe = espacioDe
  return manejar
}

module.exports = { crearReservas, fechaReservable, leerEspacio, hoyEn, sumarDias, huellaUnidad, idReserva }
