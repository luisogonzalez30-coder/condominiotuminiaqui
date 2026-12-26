// Reservas de espacios comunes: funciones puras, sin Firebase.
//
// Archivo sin imports a propósito: lo prueban los tests de Node directamente
// (pruebas/reservas.utils.test.mjs). Las mismas reglas de forma viven en el
// servidor (bot/src/reservas.js) y en firestore.rules: si cambia una, cambian todas.

export const MAX_BLOQUES = 12
export const DIAS_ANTICIPACION_POR_DEFECTO = 30
export const MAX_POR_UNIDAD_POR_DEFECTO = 2
export const PATRON_HORA = /^([01]\d|2[0-3]):[0-5]\d$/

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

// "Quincho Norte" → "quincho-norte". Es el id del documento: firestore.rules exige
// [a-z0-9]+(-[a-z0-9]+)* y 40 caracteres como máximo.
export function idEspacio(nombre) {
  return String(nombre || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
}

// "12:00-16:00, 18:00-23:00" → [{inicio, fin}, …]. Devuelve { bloques } o { error }.
export function leerBloques(texto) {
  const partes = String(texto || '').split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean)
  if (partes.length === 0) return { error: 'Escribe al menos un horario, por ejemplo 12:00-16:00' }
  if (partes.length > MAX_BLOQUES) return { error: `Máximo ${MAX_BLOQUES} horarios por espacio` }
  const bloques = []
  for (const parte of partes) {
    const m = /^(\d{1,2}:\d{2})\s*(?:-|–|a)\s*(\d{1,2}:\d{2})$/.exec(parte)
    if (!m) return { error: `No entendí "${parte}". Usa el formato 12:00-16:00` }
    const [inicio, fin] = [m[1], m[2]].map((h) => h.padStart(5, '0'))
    if (!PATRON_HORA.test(inicio) || !PATRON_HORA.test(fin)) return { error: `"${parte}" no es una hora válida` }
    if (inicio >= fin) return { error: `En "${parte}" la hora de término debe ser después de la de inicio` }
    bloques.push({ inicio, fin })
  }
  const ordenados = [...bloques].sort((a, b) => a.inicio.localeCompare(b.inicio))
  for (let i = 1; i < ordenados.length; i++) {
    if (ordenados[i].inicio < ordenados[i - 1].fin) {
      return { error: `Los horarios ${ordenados[i - 1].inicio}-${ordenados[i - 1].fin} y ${ordenados[i].inicio}-${ordenados[i].fin} se topan` }
    }
  }
  return { bloques: ordenados }
}

export function textoBloques(bloques = []) {
  return bloques.map((b) => `${b.inicio}-${b.fin}`).join(', ')
}

export function sumarDias(fechaISO, dias) {
  const d = new Date(`${fechaISO}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

// Los próximos `cantidad` días a partir de hoy, incluido hoy.
export function fechasReservables(hoy, cantidad) {
  return Array.from({ length: Math.max(0, cantidad + 1) }, (_, i) => sumarDias(hoy, i))
}

// Los meses que cubren [hoy, hoy + dias]. El panel consulta reservas por `mes`
// (igualdad con "in"), así no necesita un índice compuesto de Firestore.
export function mesesEntre(hoy, dias) {
  const fin = sumarDias(hoy, dias).slice(0, 7)
  let [anio, mes] = hoy.slice(0, 7).split('-').map(Number)
  const meses = []
  while (meses.length < 10) { // Firestore admite hasta 10 valores en "in"
    const clave = `${anio}-${String(mes).padStart(2, '0')}`
    meses.push(clave)
    if (clave >= fin) break
    mes += 1
    if (mes > 12) { mes = 1; anio += 1 }
  }
  return meses
}

// "2026-12-24" → "jueves 24 de diciembre"
export function fechaLarga(fechaISO) {
  const d = new Date(`${fechaISO}T12:00:00Z`)
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`
}

// "2026-12-24" → "jue 24"
export function fechaCorta(fechaISO) {
  const d = new Date(`${fechaISO}T12:00:00Z`)
  return `${DIAS[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()}`
}

// Reservas confirmadas desde hoy, ordenadas y agrupadas por fecha: [{ fecha, reservas }].
export function agruparPorFecha(reservas, hoy) {
  const grupos = new Map()
  for (const r of [...reservas]
    .filter((x) => x.estado === 'Confirmada' && x.fecha >= hoy)
    .sort((a, b) => (a.fecha + a.inicio).localeCompare(b.fecha + b.inicio))) {
    if (!grupos.has(r.fecha)) grupos.set(r.fecha, [])
    grupos.get(r.fecha).push(r)
  }
  return [...grupos].map(([fecha, lista]) => ({ fecha, reservas: lista }))
}
