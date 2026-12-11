// Funciones PURAS de texto y de datos: sin Firestore, sin red, sin reloj implícito. Todo lo
// que decide qué se le dice al residente y cómo se formatea vive acá, para poder probarlo
// con Node a secas.

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

// Meta rechaza los parámetros de plantilla con saltos de línea, tabuladores o más de
// tres espacios seguidos (error 132018). Se limpian TODOS: un parámetro con texto
// libre del residente o del administrador (p. ej. el motivo de un rechazo) los trae.
function limpiarParametro(valor, max = 200) {
  const limpio = String(valor ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, max)
  return limpio || '-'
}

// Chile: celular de 9 dígitos que empieza con 9, con o sin el 56 delante. La Graph API
// exige solo dígitos con código de país. Devuelve null si no se reconoce: es preferible
// no avisar a mandarle el mensaje a un número equivocado.
function formatearParaGraphApi(contacto) {
  const digitos = String(contacto || '').replace(/\D/g, '')
  if (digitos.length === 9 && digitos.startsWith('9')) return `56${digitos}`
  if (digitos.length === 11 && digitos.startsWith('569')) return digitos
  return null
}

// Variantes con las que pudo guardarse un teléfono, para buscar "mis reportes" por el
// número que escribe. La app guarda "+569XXXXXXXX"; los registros viejos pueden no
// tener el "+".
function variantesDeContacto(digitos) {
  const d = String(digitos || '').replace(/\D/g, '')
  if (!d) return []
  const nacional = d.startsWith('56') ? d.slice(2) : d
  return [...new Set([`+56${nacional}`, `56${nacional}`, nacional, `+${d}`])]
}

function etiquetaPeriodo(periodo) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(periodo || '')
  return m ? `${MESES[Number(m[2]) - 1]} de ${m[1]}` : String(periodo || '')
}

function formatearMonto(monto) {
  const n = Number(monto)
  if (!Number.isFinite(n)) return '-'
  return `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
}

function formatearFechaISO(fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha || '')
  return m ? `${m[3]}-${m[2]}-${m[1]}` : String(fecha || '')
}

function formatearNumeroTicket(numero) {
  const t = String(numero || '')
  return /^\d{6}$/.test(t) ? `${t.slice(0, 3)} ${t.slice(3)}` : t
}

// Hoy en Chile (YYYY-MM-DD). Los cobros vencen "el día 10" en hora local: usar UTC
// haría que a las 21:00 de Chile ya fuera "mañana".
function hoyEnChile(ahora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(ahora)
}

// Marca de tiempo de Firestore (admin SDK) o Date → milisegundos; null si no hay.
function aMillis(valor) {
  if (!valor) return null
  if (typeof valor.toMillis === 'function') return valor.toMillis()
  if (valor instanceof Date) return valor.getTime()
  if (typeof valor === 'number') return valor
  return null
}

// ¿Pasaron más de `topeHoras` desde la creación? Sin fecha legible se considera NO vencido:
// ante la duda se avisa, igual que el bot anterior. 0 desactiva el tope.
function avisoVencido(fechaCreacion, ahoraMs, topeHoras = 24) {
  const creada = aMillis(fechaCreacion)
  if (!creada || !topeHoras) return { vencido: false, horas: 0 }
  const horas = (ahoraMs - creada) / 3_600_000
  return { vencido: horas > topeHoras, horas }
}

const urls = (base, condominioId) => {
  const raiz = String(base || '').replace(/\/+$/, '')
  const slug = encodeURIComponent(condominioId || '')
  return {
    base: raiz,
    estado: `${raiz}/${slug}/estado`,
    reportar: `${raiz}/${slug}/reportar`,
    cuenta: `${raiz}/${slug}/cuenta`,
    reglamento: `${raiz}/${slug}/reglamento`,
  }
}

module.exports = {
  limpiarParametro,
  formatearParaGraphApi,
  variantesDeContacto,
  etiquetaPeriodo,
  formatearMonto,
  formatearFechaISO,
  formatearNumeroTicket,
  hoyEnChile,
  aMillis,
  avisoVencido,
  urls,
}
