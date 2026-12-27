// Verificación de lo que el conserje IA le contesta al vecino. Puro: sin red ni Firestore.
//
// La regla es la misma del asistente de reglamento de la web: un buscador puede fallar por
// omisión ("no encontré"), un generador puede fallar por invención ("el artículo 23 prohíbe…"),
// y lo segundo no se puede permitir. Por eso:
//
//   1. El modelo NO escribe el texto de un artículo. Escribe una referencia [[R1]] y el código la
//      reemplaza por el texto literal que devolvió el buscador (ver conserje.js).
//   2. Si el modelo nombra un artículo por su número fuera de una referencia, ese número tiene
//      que ser de un artículo que el buscador devolvió en esta conversación.
//   3. Todo monto en pesos de la respuesta tiene que haber salido de una herramienta.
//
// Si algo no cuadra, la respuesta del modelo se descarta y se manda lo que dijeron las
// herramientas, tal cual. Preferimos una respuesta seca a una inventada.

const MAX_CITA = 900
const MAX_MENSAJE = 3800 // WhatsApp corta en 4096

const RE_REFERENCIA = /\[\[\s*(R\d{1,2})\s*\]\]/g
const RE_ARTICULO = /\bart(?:[íi]culos?|s?\.)\s*(\d{1,3})/gi
const RE_MONTO = /\$\s?\d{1,3}(?:\.\d{3})+(?!\d)|\$\s?\d+(?![\d.])/g

const numerosDe = (etiqueta) => (String(etiqueta).match(/\d{1,3}/g) || [])
const montoNormal = (m) => m.replace(/\s/g, '')

function bloqueCita(c) {
  const texto = String(c.texto || '').trim()
  const corto = texto.length > MAX_CITA ? `${texto.slice(0, MAX_CITA).trimEnd()}…` : texto
  return `📖 *${c.fuente} · ${c.etiqueta}*\n«${corto}»`
}

// Revisa la respuesta. `citables` = artículos devueltos por el buscador en este turno;
// `salidas` = textos que devolvieron las herramientas (de ahí salen los montos válidos).
function verificar(texto, { citables = [], salidas = [] }) {
  const problemas = []
  const porRef = new Map(citables.map((c) => [c.ref, c]))

  for (const [, ref] of String(texto).matchAll(RE_REFERENCIA)) {
    if (!porRef.has(ref)) problemas.push(`referencia ${ref} que el buscador no devolvió`)
  }

  const sinReferencias = String(texto).replace(RE_REFERENCIA, ' ')
  const numerosValidos = new Set(citables.flatMap((c) => numerosDe(c.etiqueta)))
  for (const [, numero] of sinReferencias.matchAll(RE_ARTICULO)) {
    if (!numerosValidos.has(numero)) problemas.push(`menciona el artículo ${numero} sin haberlo encontrado`)
  }

  const montosValidos = new Set(salidas.flatMap((s) => (String(s).match(RE_MONTO) || []).map(montoNormal)))
  for (const monto of sinReferencias.match(RE_MONTO) || []) {
    if (!montosValidos.has(montoNormal(monto))) problemas.push(`monto ${monto} que no salió de una herramienta`)
  }

  return { ok: problemas.length === 0, problemas }
}

// Reemplaza cada [[Rn]] por el texto literal. Un artículo citado dos veces se muestra una vez.
function insertarCitas(texto, citables, { urlReglamento } = {}) {
  const porRef = new Map(citables.map((c) => [c.ref, c]))
  const vistos = new Set()
  let hubo = false
  const conCitas = String(texto).replace(RE_REFERENCIA, (_, ref) => {
    const c = porRef.get(ref)
    if (!c || vistos.has(ref)) return ''
    vistos.add(ref)
    hubo = true
    return `\n${bloqueCita(c)}\n`
  })
  const limpio = conCitas.replace(/\n{3,}/g, '\n\n').trim()
  const cierre = hubo && urlReglamento ? `\n\nTexto completo: ${urlReglamento}` : ''
  return recortar(limpio + cierre)
}

// Lo que se manda cuando la respuesta del modelo no pasó la verificación: lo que entregaron las
// herramientas, sin interpretar. Saldo primero (es lo que más se pregunta), luego las citas.
function respuestaSegura({ citables = [], saldos = [], urlReglamento }) {
  const partes = [...saldos]
  if (citables.length > 0) {
    partes.push('Esto es lo que dice el texto, palabra por palabra:')
    partes.push(...citables.slice(0, 2).map(bloqueCita))
    if (urlReglamento) partes.push(`Texto completo: ${urlReglamento}`)
  }
  if (partes.length === 0) return null
  return recortar(partes.join('\n\n'))
}

function recortar(texto) {
  return texto.length > MAX_MENSAJE ? `${texto.slice(0, MAX_MENSAJE - 1).trimEnd()}…` : texto
}

module.exports = { verificar, insertarCitas, respuestaSegura, bloqueCita, MAX_CITA, MAX_MENSAJE }
