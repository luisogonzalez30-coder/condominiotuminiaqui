// ARCHIVO GENERADO por scripts/generar-reglamento-bot.mjs desde src/utils/reglamento.js.
// No se edita a mano: cambia el original y regenera.
'use strict'

// Motor del asistente de reglamento: parte un texto en artículos y los busca.
// Sin imports a propósito (como gastosComunes.js): corre igual en el navegador,
// en las pruebas y en el script que importa la ley.
//
// Regla de diseño que NO se negocia: aquí no se genera texto. Toda respuesta es
// un artículo COPIADO TAL CUAL del documento cargado. Un buscador puede fallar
// por omisión ("no encontré nada"); un generador puede fallar por invención
// ("Artículo 23 prohíbe…" sin que exista), y eso es lo que no se puede permitir.
// `verificarArticulos` comprueba justo esa propiedad y la usan las pruebas, la
// vista previa del administrador y el importador de la ley.

// ───────────────────────── Normalización ─────────────────────────

function sinTildes(texto) {
  return String(texto).normalize('NFD').replace(/[̀-ͯ]/g, '')
}

function normalizar(texto) {
  return sinTildes(texto).toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim()
}

// Para comparar textos ignorando saltos de línea, espacios dobles y espacios
// no separables que traen los PDF y las páginas web.
function normalizarEspacios(texto) {
  return String(texto).replace(/[\s ]+/g, ' ').trim()
}

// ───────────────────────── Partir en artículos ─────────────────────────

const UNIDADES = {
  primero: 1, primer: 1, segundo: 2, tercero: 3, tercer: 3, cuarto: 4, quinto: 5,
  sexto: 6, septimo: 7, octavo: 8, noveno: 9,
}
const DECENAS = {
  decimo: 10, vigesimo: 20, trigesimo: 30, cuadragesimo: 40, quincuagesimo: 50,
  sexagesimo: 60, septuagesimo: 70, octogesimo: 80, nonagesimo: 90,
}
const ESPECIALES = { undecimo: 11, duodecimo: 12, centesimo: 100, unico: 1 }
const SUFIJOS = new Set(['bis', 'ter', 'quater', 'quinquies', 'sexies'])

// "decimotercero", "vigesimoprimero": la decena y la unidad pegadas.
function ordinalPegado(palabra) {
  for (const [dec, vd] of Object.entries(DECENAS)) {
    if (!palabra.startsWith(dec)) continue
    const resto = palabra.slice(dec.length)
    if (resto in UNIDADES) return vd + UNIDADES[resto]
  }
  return null
}

// Lee un ordinal en palabras al comienzo de `texto`. Devuelve { valor, fin } o null.
function leerOrdinal(texto) {
  const palabras = []
  const re = /\s*([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+)/y
  let m
  while (palabras.length < 2 && (m = re.exec(texto))) {
    palabras.push({ norm: sinTildes(m[1]).toLowerCase(), fin: re.lastIndex })
  }
  if (palabras.length === 0) return null
  const [a, b] = palabras
  if (a.norm in DECENAS && b && b.norm in UNIDADES) return { valor: DECENAS[a.norm] + UNIDADES[b.norm], fin: b.fin }
  if (a.norm in ESPECIALES) return { valor: ESPECIALES[a.norm], fin: a.fin }
  if (a.norm in DECENAS) return { valor: DECENAS[a.norm], fin: a.fin }
  const pegado = ordinalPegado(a.norm)
  if (pegado) return { valor: pegado, fin: a.fin }
  if (a.norm in UNIDADES) return { valor: UNIDADES[a.norm], fin: a.fin }
  return null
}

// Intenta leer "Artículo <número>[ bis][ transitorio]<separador><texto>" en una línea.
// Devuelve null si la línea no es el comienzo de un artículo. Exige un separador
// (".-", ":", "°", fin de línea…) después del número para no confundir un
// "Artículo 12 establece que…" que cayó al comienzo de una línea con un encabezado.
function leerEncabezado(linea) {
  // Mayúscula inicial OBLIGATORIA ("Artículo", "ARTÍCULO", "Art."). Los textos de la BCN
  // vienen cortados a ~60 columnas, y una referencia como "…conforme al\nartículo 44"
  // deja una línea que empieza con "artículo 44" y termina ahí: sin esta exigencia se
  // tomaba por un encabezado nuevo y partía el artículo (pasó con la Ley 21.442).
  const m = /^\s*(?:Art[ií]culo|ART[ÍI]CULO|Art\.|ART\.)\s*(.+)$/.exec(linea)
  if (!m) return null
  const resto = m[1]
  const inicioResto = linea.length - resto.length

  let valor
  let fin
  const num = /^(\d{1,3})\s*[°ºª˚]?/.exec(resto)
  if (num) {
    valor = Number(num[1])
    fin = num[0].length
  } else {
    const ord = leerOrdinal(resto)
    if (!ord) return null
    valor = ord.valor
    fin = ord.fin
  }

  let sufijo = ''
  let transitorio = false
  for (;;) {
    const p = /^\s*([A-Za-zÁÉÍÓÚáéíóú]+)/.exec(resto.slice(fin))
    if (!p) break
    const w = sinTildes(p[1]).toLowerCase()
    if (SUFIJOS.has(w) && !sufijo) sufijo = w
    else if (w === 'transitorio' && !transitorio) transitorio = true
    else break
    fin += p[0].length
  }

  const sep = /^\s*([.:;\-–—)]+|$)/.exec(resto.slice(fin))
  if (!sep) return null
  const cuerpo = resto.slice(fin + sep[0].length).trim()
  const etiqueta = linea.slice(0, inicioResto + fin).trim().replace(/[\s.:\-–—]+$/, '')
  return { valor, sufijo, transitorio, etiqueta, cuerpo }
}

const RE_SECCION = /^\s*(t[ií]tulo|p[aá]rrafo|cap[ií]tulo|libro|secci[oó]n)\b\s*[\wÁÉÍÓÚáéíóúñÑ°º.]*\s*$/i
const RE_TRANSITORIAS = /^\s*(art[ií]culos?\s+transitori[oa]s?|disposiciones\s+transitori[oa]s?)\s*$/i

function claveDe(enc, enTransitorias) {
  const base = `${enc.valor}${enc.sufijo ? ` ${enc.sufijo}` : ''}`
  return enc.transitorio || enTransitorias ? `${base} transitorio` : base
}

// Las páginas de la BCN pueden traer imágenes incrustadas (fórmulas, cuadros) como
// base64 dentro del texto: líneas larguísimas sin un solo espacio. No son texto, no se
// pueden citar y inflaban un artículo a 328 mil caracteres. Se quitan y se cuenta cuántas.
function quitarImagenesIncrustadas(texto) {
  let quitadas = 0
  const limpio = String(texto ?? '')
    .split('\n')
    .filter((l) => {
      const esImagen = /^[A-Za-z0-9+/=\s]{0,4}[A-Za-z0-9+/=]{60,}\s*$/.test(l) && !/\s/.test(l.trim())
      if (esImagen) quitadas += 1
      return !esImagen
    })
    .join('\n')
  return { texto: limpio, quitadas }
}

// Parte un texto en artículos. Devuelve { articulos, advertencias }.
// Cada artículo: { clave, etiqueta, seccion, texto } — `texto` es el cuerpo tal
// como venía (saltos de línea conservados, espacios dobles colapsados).
// Las advertencias son para que una persona mire la vista previa: números que
// retroceden o se saltan casi siempre significan que un encabezado no se reconoció
// y el artículo quedó pegado al anterior.
function partirArticulos(texto) {
  const lineas = String(texto ?? '').replace(/\r\n?/g, '\n').split('\n')
  const articulos = []
  const advertencias = []
  let actual = null
  let seccion = ''
  let enTransitorias = false
  let lineasSueltas = 0
  let esperandoTituloSeccion = false

  const cerrar = () => {
    if (!actual) return
    actual.texto = actual.partes
      .join('\n')
      .replace(/[ \t ]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    delete actual.partes
    articulos.push(actual)
    actual = null
  }

  for (const cruda of lineas) {
    const linea = cruda.trim()
    if (!linea) {
      if (actual) actual.partes.push('')
      continue
    }

    if (RE_TRANSITORIAS.test(linea)) {
      cerrar()
      enTransitorias = true
      seccion = linea
      continue
    }

    if (RE_SECCION.test(linea)) {
      cerrar()
      if (/^\s*t[ií]tulo/i.test(linea)) enTransitorias = false
      seccion = linea
      esperandoTituloSeccion = true
      continue
    }

    const enc = leerEncabezado(linea)
    if (enc) {
      cerrar()
      esperandoTituloSeccion = false
      actual = {
        clave: claveDe(enc, enTransitorias),
        etiqueta: enc.etiqueta,
        seccion,
        partes: enc.cuerpo ? [enc.cuerpo] : [],
        _valor: enc.valor,
        _transitorio: enc.transitorio || enTransitorias,
      }
      continue
    }

    // La línea corta que sigue a "TÍTULO II" es su nombre ("De los gastos comunes").
    if (esperandoTituloSeccion && !actual && linea.length <= 90) {
      seccion = `${seccion}. ${linea}`
      esperandoTituloSeccion = false
      continue
    }
    esperandoTituloSeccion = false

    if (actual) actual.partes.push(linea)
    else lineasSueltas += 1
  }
  cerrar()

  // Chequeos de secuencia, solo dentro de cada bloque (permanentes / transitorios).
  let previo = null
  for (const art of articulos) {
    const { _valor: v, _transitorio: t } = art
    if (previo && previo.t === t) {
      if (v < previo.v) advertencias.push(`La numeración retrocede: "${art.etiqueta}" aparece después de "${previo.etiqueta}".`)
      else if (v > previo.v + 1) advertencias.push(`Se salta del artículo ${previo.v} al ${v}: ¿falta alguno, o no se reconoció su encabezado?`)
      else if (v === previo.v && art.clave === previo.clave) advertencias.push(`"${art.etiqueta}" aparece repetido.`)
    }
    previo = { v, t, etiqueta: art.etiqueta }
  }
  for (const art of articulos) {
    delete art._valor
    delete art._transitorio
    if (!art.texto) advertencias.push(`"${art.etiqueta}" quedó sin texto.`)
  }
  if (articulos.length === 0 && String(texto ?? '').trim()) {
    advertencias.push('No se reconoció ningún artículo. Cada uno debe comenzar con "Artículo 1°.-", "Art. 2" o "ARTÍCULO PRIMERO" al inicio de una línea.')
  } else if (lineasSueltas > 3) {
    advertencias.push(`${lineasSueltas} líneas antes del primer artículo no se guardaron (preámbulo, título del documento).`)
  }
  return { articulos, advertencias }
}

// La propiedad que hace segura la cita: cada artículo guardado tiene que ser un
// fragmento literal del texto de origen (ignorando solo espacios y saltos).
// Devuelve los artículos que NO lo cumplen; vacío = todo verificado.
function verificarArticulos(articulos, textoOrigen) {
  const fuente = normalizarEspacios(textoOrigen)
  return articulos.filter((a) => !fuente.includes(normalizarEspacios(a.texto)))
}

// ───────────────────────── Búsqueda ─────────────────────────

const PALABRAS_VACIAS = new Set(
  ('a al algo algun alguna algunas alguno algunos ante antes aqui asi aun cada como con contra cual cuales cuando cuanto de del desde donde el ella ellas ello ellos en entre era es esa esas ese eso esos esta estan estar este esto estos fue ha hay la las le les lo los me mi mis mucho muy ni no nos nuestro o os otra otro para pero poco por porque que quien quienes quiero quiere se sea segun ser si sin sobre son su sus tambien te tengo tiene tienen todo todos tu tus un una unas uno unos usted va vecino vecina vecinos puedo puede pueden podemos debo debe deben hacer hacerlo tener tenemos mismo mi mio ya y yo')
    .split(/\s+/),
)

// Raíz de cortesía: no es lingüística, solo junta formas de la misma palabra
// ("paga", "pagarán", "pagos", "pagado" → "pag"; "multas" → "mult"). Quita el
// sufijo más largo que deje al menos 3 letras. Se aplica igual a los artículos,
// a la consulta y a los sinónimos, así que lo que importa es que sea consistente.
const SUFIJOS_RAIZ = [
  'aciones', 'iciones', 'ciones', 'acion', 'icion', 'cion', 'aremos', 'eremos', 'iendo', 'ando',
  'aran', 'eran', 'aron', 'ieron', 'amos', 'emos', 'ados', 'idos', 'ado', 'ido', 'ara', 'era',
  'ar', 'er', 'ir', 'an', 'en', 'as', 'es', 'os', 'a', 'e', 'o', 's',
]

function raiz(palabra) {
  for (const suf of SUFIJOS_RAIZ) {
    if (palabra.length - suf.length >= 3 && palabra.endsWith(suf)) return palabra.slice(0, -suf.length)
  }
  return palabra
}

function tokenizar(texto) {
  return normalizar(texto)
    .split(' ')
    .filter((t) => t.length > 1 && !PALABRAS_VACIAS.has(t))
    .map(raiz)
}

// Grupos de términos que, en un reglamento de condominio, hablan de lo mismo.
// Quien pregunta por "perro" busca el artículo que dice "tenencia responsable de
// mascotas". Cada grupo se lee como "si preguntan por uno, mira también los otros".
const GRUPOS_SINONIMOS = [
  'mascota perro gato animal tenencia responsable ladrido ladra mordedura excremento',
  'ruido ruidos molestos bulla musica fiesta silencio volumen horario descanso',
  'visita visitante invitado ingreso porteria conserjeria anunciar aviso avisar informar',
  'multa sancion infraccion recargo interes mora',
  'gasto cuota cobro pago pagar deuda moroso morosidad mora interes',
  'estacionamiento bodega vehiculo auto cochera aparcamiento',
  'arriendo arrendatario arrendar subarriendo arrendador temporal airbnb',
  'obra remodelacion reparacion modificacion ampliacion fachada alteracion',
  'basura residuo reciclaje desecho escombro',
  'administrador administracion comite asamblea',
  'asamblea junta votacion quorum citacion acta',
  'piscina quincho multiuso gimnasio sala espacio',
  'seguridad incendio extintor evacuacion ascensor emergencia',
  'terraza balcon ropa tendido colgar jardinera',
  'fondo reserva',
  'derecho obligacion deber prohibicion',
].map((g) => [...new Set(tokenizar(g))])

const PESO_SINONIMO = 0.45
const TOPE_SINONIMOS = 1.6
const K1 = 1.4
const B = 0.75

// Índice BM25 de una lista de artículos. Se arma en el navegador: son unos
// cientos de artículos, milisegundos.
function construirIndice(articulos) {
  const docs = articulos.map((a) => {
    const tokens = tokenizar(`${a.seccion ?? ''} ${a.texto}`)
    const tf = new Map()
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1)
    return { tf, largo: tokens.length }
  })
  const df = new Map()
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1)
  const promedio = docs.reduce((s, d) => s + d.largo, 0) / (docs.length || 1)
  return { articulos, docs, df, promedio: promedio || 1 }
}

function terminosDeConsulta(consulta) {
  const originales = [...new Set(tokenizar(consulta))]
  const pesos = new Map(originales.map((t) => [t, 1]))
  for (const t of originales) {
    for (const grupo of GRUPOS_SINONIMOS) {
      if (!grupo.includes(t)) continue
      for (const s of grupo) if (!pesos.has(s)) pesos.set(s, PESO_SINONIMO)
    }
  }
  return { originales, pesos }
}

const UMBRAL_MINIMO = 1.2
const FRACCION_DEL_MEJOR = 0.45

// Busca. Devuelve { resultados, sinRespuesta }. Un resultado es
// { articulo, puntaje, terminos } con el artículo SIN tocar. Si nada alcanza el
// umbral, `sinRespuesta` es true y no hay resultados: es preferible callar a
// mostrar un artículo que no tiene que ver.
function buscar(indice, consulta, { max = 3 } = {}) {
  const { originales, pesos } = terminosDeConsulta(consulta)
  if (originales.length === 0 || indice.articulos.length === 0) return { resultados: [], sinRespuesta: true, terminos: [] }

  const N = indice.docs.length
  const puntuados = indice.docs.map((doc, i) => {
    let propio = 0
    let ajeno = 0
    const coincidencias = []
    for (const [t, peso] of pesos) {
      const f = doc.tf.get(t)
      if (!f) continue
      const n = indice.df.get(t) ?? 0
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5))
      const aporte = peso * idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * doc.largo) / indice.promedio)))
      if (peso === 1) propio += aporte
      else ajeno += aporte
      coincidencias.push(t)
    }
    // Los sinónimos ayudan a encontrar, pero no pueden pesar más que las palabras
    // que el vecino escribió: un tope evita que un artículo que acumula muchos
    // términos vecinos le gane a uno que contiene lo que se preguntó.
    const puntaje = propio + Math.min(ajeno, TOPE_SINONIMOS)
    return { articulo: indice.articulos[i], puntaje, terminos: coincidencias }
  })

  const ordenados = puntuados.filter((r) => r.puntaje > 0).sort((a, b) => b.puntaje - a.puntaje)
  const mejor = ordenados[0]?.puntaje ?? 0
  if (mejor < UMBRAL_MINIMO) return { resultados: [], sinRespuesta: true, terminos: [...pesos.keys()] }

  const resultados = ordenados
    .filter((r) => r.puntaje >= mejor * FRACCION_DEL_MEJOR && r.puntaje >= UMBRAL_MINIMO)
    .slice(0, max)
  return { resultados, sinRespuesta: false, terminos: [...pesos.keys()] }
}

// Parte un texto en trozos para resaltar las palabras que coincidieron con la
// consulta. No altera el texto: la concatenación de los trozos es el original.
function resaltar(texto, terminos) {
  const buscados = new Set(terminos)
  return String(texto)
    .split(/([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+)/)
    .filter((t) => t !== '')
    .map((t) => ({ t, resaltado: /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+$/.test(t) && buscados.has(raiz(normalizar(t))) }))
}

module.exports = { sinTildes, normalizar, normalizarEspacios, leerEncabezado, quitarImagenesIncrustadas, partirArticulos, verificarArticulos, raiz, tokenizar, construirIndice, terminosDeConsulta, UMBRAL_MINIMO, FRACCION_DEL_MEJOR, buscar, resaltar }
