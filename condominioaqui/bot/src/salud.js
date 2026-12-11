// Estado de salud del envío de avisos, calculado desde el libro (avisos_whatsapp).
//
// El bot anterior llevaba contadores en memoria y se reiniciaba a cero con cada reinicio
// de Render. Acá no hay proceso que viva entre eventos: la verdad está en Firestore y se
// calcula al preguntar. Sigue la lección de §39.5 de TuMuniAquí: no se mide si "el
// servidor contesta" (siempre contesta) sino si el TRABAJO está saliendo.
//
// Sin datos personales a propósito: devuelve solo conteos y minutos. Es una URL pública.

const { Timestamp } = require('firebase-admin/firestore')
const { COLECCION } = require('./libro')

const VENTANA_HORAS = 24
const MINUTOS_ATASCADO = 45

async function diagnostico(db, ahoraMs = Date.now()) {
  const desde = Timestamp.fromMillis(ahoraMs - VENTANA_HORAS * 3_600_000)
  const snap = await db.collection(COLECCION).where('actualizado_en', '>=', desde).limit(1000).get()

  const conteo = { enviado: 0, omitido: 0, enviando: 0, fallido_transitorio: 0, fallido: 0, fallido_entrega: 0 }
  let atascados = 0
  let ultimoEnvioMs = null

  for (const doc of snap.docs) {
    const d = doc.data()
    conteo[d.estado] = (conteo[d.estado] || 0) + 1
    const actualizado = d.actualizado_en?.toMillis?.() ?? 0

    if ((d.estado === 'enviando' || d.estado === 'fallido_transitorio') && ahoraMs - actualizado > MINUTOS_ATASCADO * 60_000) {
      atascados += 1
    }
    if (d.estado === 'enviado' && (ultimoEnvioMs === null || actualizado > ultimoEnvioMs)) ultimoEnvioMs = actualizado
  }

  const fallos = conteo.fallido + conteo.fallido_entrega
  const problemas = []
  if (atascados > 0) problemas.push(`${atascados} aviso(s) atascados hace más de ${MINUTOS_ATASCADO} min`)
  if (fallos > 0 && conteo.enviado === 0) problemas.push(`${fallos} fallo(s) y ningún envío exitoso en ${VENTANA_HORAS} h`)

  return {
    ok: problemas.length === 0,
    problemas,
    ventana_horas: VENTANA_HORAS,
    conteo,
    minutos_desde_ultimo_envio: ultimoEnvioMs === null ? null : Math.round((ahoraMs - ultimoEnvioMs) / 60_000),
    truncado: snap.size >= 1000,
  }
}

module.exports = { diagnostico, VENTANA_HORAS, MINUTOS_ATASCADO }
