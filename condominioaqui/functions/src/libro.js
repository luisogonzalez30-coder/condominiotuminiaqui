// Libro de avisos: una fila por aviso en avisos_whatsapp/{clave}.
//
// Hace tres trabajos que el bot anterior resolvía con banderas dentro del reporte y con
// contadores en memoria, ninguno de los cuales sirve en Cloud Functions:
//
//   1. IDEMPOTENCIA. Los disparadores de Firestore entregan "al menos una vez": el mismo
//      evento puede llegar dos veces. Antes de enviar se RESERVA la clave dentro de una
//      transacción; si ya estaba enviada, o la tiene otra instancia en este momento, no se
//      envía de nuevo. Es lo que impide mandarle dos veces el mismo cobro a un vecino.
//   2. REINTENTOS ACOTADOS. Un fallo de red se reintenta, pero hasta MAX_INTENTOS: sin
//      tope, un aviso que nunca sale se reintentaría durante días.
//   3. OBSERVABILIDAD. Reemplaza los contadores en memoria de vigilancia.js: el estado de
//      salud se calcula leyendo este libro, así que sobrevive a que no haya ningún proceso
//      encendido entre un evento y otro.
//
// Estados: enviando · enviado · omitido · fallido_transitorio · fallido
//   enviado, omitido y fallido son finales.
//
// No se guarda el teléfono completo: solo las últimas 4 cifras, para poder ubicar un aviso
// sin convertir este libro en una agenda de residentes.

const { FieldValue, Timestamp } = require('firebase-admin/firestore')

const COLECCION = 'avisos_whatsapp'
const MAX_INTENTOS = 4
// Una reserva en "enviando" más vieja que esto se da por abandonada (la instancia que la
// tomó murió a medio camino) y otra puede tomarla.
const VENTANA_RESERVA_MS = 5 * 60 * 1000
// El libro se limpia solo si se activa la política TTL de Firestore sobre `expira_en`.
const VIDA_DIAS = 90

const FINALES = new Set(['enviado', 'omitido', 'fallido'])

const ref = (db, clave) => db.collection(COLECCION).doc(clave)

// Intenta reservar el aviso. Devuelve { puede, intento, motivo }.
async function reservar(db, clave, meta = {}, ahoraMs = Date.now()) {
  return db.runTransaction(async (tx) => {
    const r = ref(db, clave)
    const snap = await tx.get(r)

    if (!snap.exists) {
      tx.create(r, {
        ...meta,
        estado: 'enviando',
        intentos: 1,
        creado_en: FieldValue.serverTimestamp(),
        actualizado_en: FieldValue.serverTimestamp(),
        reservado_en_ms: ahoraMs,
        expira_en: Timestamp.fromMillis(ahoraMs + VIDA_DIAS * 86_400_000),
      })
      return { puede: true, intento: 1 }
    }

    const d = snap.data()
    if (FINALES.has(d.estado)) return { puede: false, motivo: `ya está ${d.estado}` }
    if (d.estado === 'enviando' && ahoraMs - (d.reservado_en_ms || 0) < VENTANA_RESERVA_MS) {
      return { puede: false, motivo: 'otra instancia lo está enviando' }
    }
    if ((d.intentos || 0) >= MAX_INTENTOS) {
      tx.update(r, { estado: 'fallido', motivo: 'se agotaron los reintentos', actualizado_en: FieldValue.serverTimestamp() })
      return { puede: false, motivo: 'se agotaron los reintentos' }
    }

    const intento = (d.intentos || 0) + 1
    tx.update(r, {
      estado: 'enviando',
      intentos: intento,
      reservado_en_ms: ahoraMs,
      actualizado_en: FieldValue.serverTimestamp(),
    })
    return { puede: true, intento }
  })
}

async function marcar(db, clave, estado, extra = {}) {
  const limpio = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined))
  await ref(db, clave).update({ ...limpio, estado, actualizado_en: FieldValue.serverTimestamp() })
}

const ultimosDigitos = (para) => String(para || '').replace(/\D/g, '').slice(-4) || null

module.exports = { COLECCION, MAX_INTENTOS, VENTANA_RESERVA_MS, reservar, marcar, ultimosDigitos }
