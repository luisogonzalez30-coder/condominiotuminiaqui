// Patentes de vehículos (Chile): normalizar y validar. Sin imports, probado con Node; el bot
// usa la misma expresión (bot/src/comunidad.js).
//
// Formatos vigentes: autos antiguos "AB·1234" (2 letras y 4 números), autos desde 2007
// "BCDF·12" (4 letras y 2 números), motos "ABC·12" o "AB·123". Se guarda sin puntos, guiones
// ni espacios y en mayúsculas: así "bc-df 12" y "BCDF12" son la misma patente.

export const RE_PATENTE = /^(?:[A-Z]{2}\d{4}|[A-Z]{4}\d{2}|[A-Z]{3}\d{2}|[A-Z]{2}\d{3})$/

export function normalizarPatente(texto) {
  return String(texto ?? '').toUpperCase().replace(/[\s.\-·]/g, '')
}

export function esPatenteValida(texto) {
  return RE_PATENTE.test(normalizarPatente(texto))
}

// "BCDF12" → "BCDF·12", como se lee en la placa.
export function formatearPatente(patente) {
  const p = normalizarPatente(patente)
  const m = /^([A-Z]+)(\d+)$/.exec(p)
  return m ? `${m[1]}·${m[2]}` : p
}

// Lo que conserjería escribe en el buscador: basta con un trozo ("DF12").
export function coincidePatente(patente, busqueda) {
  const q = normalizarPatente(busqueda)
  return q.length >= 2 && normalizarPatente(patente).includes(q)
}

// ---------- Visitas ----------

// Ordena las visitas del día para la portería: primero las que esperan, luego las que ya
// entraron (la última arriba), al final las anuladas.
const ORDEN_ESTADO = { Autorizada: 0, Ingresó: 1, Cancelada: 2 }

export function ordenarVisitas(visitas) {
  return [...visitas].sort((a, b) =>
    (ORDEN_ESTADO[a.estado] ?? 3) - (ORDEN_ESTADO[b.estado] ?? 3) ||
    a.fecha.localeCompare(b.fecha) ||
    String(a.nombre).localeCompare(String(b.nombre), 'es'))
}

// Lo que encuentra la portería al escribir una patente: si es de un residente y si hay una
// visita autorizada con ella para hoy.
export function buscarPatente(busqueda, { patentes = [], visitas = [] } = {}) {
  return {
    residentes: patentes.filter((p) => coincidePatente(p.patente, busqueda)),
    visitas: visitas.filter((v) => v.patente && v.estado !== 'Cancelada' && coincidePatente(v.patente, busqueda)),
  }
}
