// Guardas que antes vivían en la memoria del proceso (mapas de "mensajes ya vistos" y de
// "consultas por minuto") y que en Cloud Functions no pueden: cada invocación puede caer
// en una instancia distinta, y una instancia puede apagarse entre dos mensajes. Acá viven
// en Firestore, así que valen para todas las instancias.

const { FieldValue, Timestamp } = require('firebase-admin/firestore')

const ALREADY_EXISTS = 6 // código gRPC de create() sobre un documento que ya existe

// "¿Es la primera vez que veo esto?" — atómico: create() falla si el documento ya existe.
// Sirve para descartar los reintentos de un webhook que Meta reenvía.
async function primeraVez(db, coleccion, id, ttlSegundos = 86_400, ahoraMs = Date.now()) {
  try {
    await db.collection(coleccion).doc(id).create({
      visto_en: FieldValue.serverTimestamp(),
      expira_en: Timestamp.fromMillis(ahoraMs + ttlSegundos * 1000),
    })
    return true
  } catch (error) {
    if (error.code === ALREADY_EXISTS) return false
    throw error
  }
}

// Ventana fija: cuenta cuántas veces se pidió `clave` en la ventana actual. Devuelve
// { permitido, usados }. Una transacción por intento: no es gratis, pero solo se llama en
// rutas que ya cuestan plata (IA) o que alguien podría martillar (el webhook).
async function consumirCupo(db, clave, limite, ventanaSegundos = 60, ahoraMs = Date.now()) {
  const bloque = Math.floor(ahoraMs / (ventanaSegundos * 1000))
  const r = db.collection('limites').doc(`${clave}_${bloque}`)

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(r)
    const usados = (snap.exists ? snap.data().usados : 0) + 1
    if (usados > limite) return { permitido: false, usados: usados - 1 }
    tx.set(r, {
      usados,
      expira_en: Timestamp.fromMillis(ahoraMs + (ventanaSegundos + 3600) * 1000),
    })
    return { permitido: true, usados }
  })
}

module.exports = { primeraVez, consumirCupo }
