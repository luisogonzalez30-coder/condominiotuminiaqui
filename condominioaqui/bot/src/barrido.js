// Barrido: la red de seguridad de los avisos.
//
// Sin disparadores de Firestore, un aviso solo sale si la app web llama a /api/notificar. Si el
// residente cierra la pestaña un segundo después de enviar, o se le cae la señal, esa llamada
// no ocurre. El barrido recorre lo reciente y reintenta lo que no salió: como cada aviso pasa
// por el libro (una reserva por evento), repasar algo que ya salió no manda nada de más.
//
// Se llama solo, gratis, desde dos lados: el cron diario de Vercel (vercel.json) y, si se
// quiere más seguido, un workflow de GitHub Actions (.github/workflows/barrido-whatsapp.yml).
// Va protegido por CRON_SECRET: Vercel lo manda solo en su cron, y el workflow lo lleva como
// secreto del repositorio.
//
// Costo en lecturas de Firestore (el plan Spark da 50.000 al día): cada pasada lee los
// documentos de la ventana. Con una ventana de 3 h y una pasada por hora son pocas decenas.
// Una carga de 144 cobros sumaría ~300 lecturas por pasada mientras esté dentro de la ventana.

const crypto = require('crypto')
const { Timestamp } = require('firebase-admin/firestore')
const { revisionPrevia } = require('./notificar')
const { json } = require('./http')
const { hoyEnChile } = require('./textos')

// Hora (0-23) en Santiago: los recordatorios no se mandan de madrugada.
function horaEnChile(ms) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hour: '2-digit', hourCycle: 'h23' }).format(new Date(ms)))
}
const HORARIO_RECORDATORIOS = { desde: 9, hasta: 21 }

function sumarDias(fechaISO, dias) {
  const d = new Date(`${fechaISO}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

const LIMITE_DOCUMENTOS = 300
const LIMITE_RECORDATORIOS = 2000
const HORAS_POR_DEFECTO = 24
const HORAS_MAXIMAS = 48

function secretoValido(recibido, esperado) {
  if (!esperado || !recibido) return false
  const a = crypto.createHash('sha256').update(String(recibido)).digest()
  const b = crypto.createHash('sha256').update(String(esperado)).digest()
  return crypto.timingSafeEqual(a, b)
}

function crearBarrido({ db, avisos, config, conexiones = null, registro = console, ahora = () => Date.now() }) {
  async function barrer({ horas = HORAS_POR_DEFECTO } = {}) {
    const ventana = Math.min(Math.max(Number(horas) || HORAS_POR_DEFECTO, 1), HORAS_MAXIMAS)
    const desde = Timestamp.fromMillis(ahora() - ventana * 3_600_000)
    const conteo = { revisados: 0, enviado: 0, omitido: 0, saltado: 0, fallido: 0, reintentar: 0 }

    const aplicar = async (fn) => {
      conteo.revisados += 1
      try {
        const r = await fn()
        if (r?.resultado) conteo[r.resultado] = (conteo[r.resultado] || 0) + 1
      } catch (error) {
        conteo.reintentar += 1
        registro.warn(`[barrido] ${error.message}`)
      }
    }

    const consultar = (coleccion, campo) =>
      db.collection(coleccion).where(campo, '>=', desde).limit(LIMITE_DOCUMENTOS).get()

    for (const d of (await consultar('solicitudes', 'fecha_creacion')).docs) {
      await aplicar(() => avisos.alCrearSolicitud(d.id, d.data()))
    }
    for (const d of (await consultar('solicitudes', 'fecha_cierre')).docs) {
      const despues = d.data()
      if (despues.estado === 'Resuelto') await aplicar(() => avisos.alActualizarSolicitud(d.id, { ...despues, estado: 'En Proceso' }, despues))
    }
    for (const d of (await consultar('gastos_comunes', 'fecha_creacion')).docs) {
      await aplicar(() => avisos.alCrearCobro(d.id, d.data()))
    }
    for (const d of (await consultar('gastos_comunes', 'actualizado_en')).docs) {
      const antes = revisionPrevia(d.data())
      if (antes) await aplicar(() => avisos.alActualizarCobro(d.id, antes, d.data()))
    }

    // Recordatorios de vencimiento: no miran la ventana de horas sino la fecha de vencimiento.
    // Rango sobre un solo campo (índice automático); el estado se filtra aquí para no pedir
    // un índice compuesto que no se puede publicar solo.
    const hora = horaEnChile(ahora())
    if (config.recordatoriosCobro && hora >= HORARIO_RECORDATORIOS.desde && hora < HORARIO_RECORDATORIOS.hasta) {
      const hoy = hoyEnChile(new Date(ahora()))
      const desdeFecha = sumarDias(hoy, -(config.recordatorioDiasDespues ?? 3))
      const hastaFecha = sumarDias(hoy, config.recordatorioDiasAntes ?? 3)
      const snap = await db.collection('gastos_comunes')
        .where('vencimiento', '>=', desdeFecha).where('vencimiento', '<=', hastaFecha)
        .limit(LIMITE_RECORDATORIOS).get()
      for (const d of snap.docs) {
        if (d.data().estado === 'Pendiente') await aplicar(() => avisos.alRecordarCobro(d.id, d.data()))
      }
    }

    // Tokens de Mercado Pago de cada edificio: se renuevan antes de los 180 días aunque nadie
    // cobre en ese edificio. Un fallo acá no debe tumbar el barrido de avisos.
    let mp
    if (conexiones) {
      mp = await conexiones.renovarProximas().catch((error) => {
        registro.warn(`[barrido] renovación de tokens de Mercado Pago: ${error.message}`)
        return { error: true }
      })
    }

    registro.log(`[barrido] ventana ${ventana} h: ${JSON.stringify(conteo)}${mp ? ` mp: ${JSON.stringify(mp)}` : ''}`)
    return { ventana_horas: ventana, ...conteo, ...(mp ? { mp } : {}) }
  }

  async function manejar(peticion) {
    if (!['GET', 'POST'].includes(peticion.method)) return json(405, { error: 'Método no permitido' })
    if (!config.cronSecret) return json(503, { error: 'El barrido no está configurado (falta CRON_SECRET)' })
    const recibido = /^Bearer\s+(.+)$/i.exec(peticion.get('authorization') || '')?.[1]
    if (!secretoValido(recibido, config.cronSecret)) return json(401, { error: 'No autorizado' })
    return json(200, await barrer({ horas: peticion.query.horas }))
  }

  return { barrer, manejar }
}

module.exports = { crearBarrido, secretoValido, horaEnChile, HORAS_POR_DEFECTO, HORAS_MAXIMAS }
