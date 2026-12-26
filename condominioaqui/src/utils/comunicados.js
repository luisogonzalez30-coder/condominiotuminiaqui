// Comunicados de la administración: funciones puras, sin Firebase.
// Las prueba pruebas/comunicados.utils.test.mjs. La forma la valida también firestore.rules.

export const MAX_TITULO = 120
export const MAX_TEXTO = 4000

// Un Timestamp de Firestore, un Date o milisegundos → milisegundos (0 si no hay fecha todavía,
// por ejemplo justo después de guardar, antes de que vuelva la hora del servidor).
export function milisegundos(fecha) {
  if (!fecha) return 0
  if (typeof fecha.toMillis === 'function') return fecha.toMillis()
  if (fecha instanceof Date) return fecha.getTime()
  return Number(fecha) || 0
}

// Lo más nuevo primero. Lo recién guardado (sin hora del servidor aún) va arriba de todo.
export function ordenarComunicados(lista) {
  return [...lista].sort((a, b) => (milisegundos(b.creado_en) || Infinity) - (milisegundos(a.creado_en) || Infinity))
}

// Los que se destacan en la portada: los urgentes de los últimos 7 días primero, después
// el resto, hasta `cantidad`.
export function destacados(lista, ahoraMs, cantidad = 3) {
  const semana = 7 * 86_400_000
  const ordenados = ordenarComunicados(lista.filter((c) => c.publicado))
  const urgentes = ordenados.filter((c) => c.importancia === 'urgente' && ahoraMs - milisegundos(c.creado_en) <= semana)
  const resto = ordenados.filter((c) => !urgentes.includes(c))
  return [...urgentes, ...resto].slice(0, cantidad)
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']

// "26 dic 2026"
export function fechaComunicado(fecha) {
  const ms = milisegundos(fecha)
  if (!ms) return 'Recién publicado'
  const d = new Date(ms)
  return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`
}

// El texto listo para pegar en el grupo de WhatsApp del edificio: el administrador lo copia
// y lo manda él. (Un envío masivo desde Edificia necesita una plantilla aprobada por Meta.)
export function textoParaWhatsapp({ titulo, texto, importancia }, enlace) {
  const encabezado = importancia === 'urgente' ? `⚠️ *${titulo.trim()}*` : `*${titulo.trim()}*`
  return [encabezado, '', texto.trim(), ...(enlace ? ['', `Todos los avisos del edificio: ${enlace}`] : [])].join('\n')
}

export function validarComunicado({ titulo, texto }) {
  const t = String(titulo || '').trim()
  const x = String(texto || '').trim()
  if (!t) return 'Escribe un título.'
  if (t.length > MAX_TITULO) return `El título puede tener hasta ${MAX_TITULO} caracteres.`
  if (!x) return 'Escribe el texto del comunicado.'
  if (x.length > MAX_TEXTO) return `El texto puede tener hasta ${MAX_TEXTO} caracteres.`
  return null
}
