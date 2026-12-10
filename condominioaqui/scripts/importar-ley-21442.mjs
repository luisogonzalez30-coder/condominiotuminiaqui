// Importa la Ley 21.442 (copropiedad inmobiliaria) desde la Biblioteca del
// Congreso Nacional y la deja en public/ley-21442.json, de donde la lee el
// asistente de reglamento. El texto de la ley NUNCA se escribe a mano ni de
// memoria: lo que el asistente cita tiene que ser, palabra por palabra, lo que
// publica la BCN, con la fecha de consulta y una huella para poder comprobarlo.
//
// Uso (desde condominioaqui/):
//   node scripts/importar-ley-21442.mjs                    # descarga de la BCN
//   node scripts/importar-ley-21442.mjs --archivo ley.xml  # desde un archivo que bajaste tú
//   node scripts/importar-ley-21442.mjs --id 1174663       # otra norma o versión
//
// Se puede correr sin instalar nada en GitHub: Actions → "Importar Ley 21.442".
// Después de importar, una persona debe revisar el diff antes de fusionarlo.
//
// El script se niega a escribir si algo no cuadra (muy pocos artículos, un artículo
// que no es fragmento literal del texto, no parece la ley correcta): preferible
// no tener la ley a tener una ley mal cargada que se cita como textual.

import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { partirArticulos, quitarImagenesIncrustadas, verificarArticulos } from '../src/utils/reglamento.js'

export const ID_NORMA_POR_DEFECTO = '1174663'
export const MINIMO_ARTICULOS = 20
// Un artículo de ley real no pasa de unas pocas decenas de miles de caracteres; más que eso
// casi seguro es basura pegada (una imagen, un encabezado no reconocido que absorbió todo).
export const MAXIMO_CARACTERES_ARTICULO = 40_000
const URLS = (id) => [
  `https://www.bcn.cl/leychile/consulta/obtxml?opt=7&idNorma=${id}`,
  `https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=${id}`,
  `https://nuevo.leychile.cl/servicios/Consulta/obtxml?opt=7&idNorma=${id}`,
]

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
function decodificar(t) {
  return t
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n.toLowerCase()] ?? m)
}

// El XML de la BCN trae el texto de cada parte de la norma en elementos <Texto>,
// en orden de lectura. Se toman esos y se descarta todo lo demás (metadatos,
// anotaciones). Si el archivo no es XML se usa tal cual: sirve para un .txt
// copiado desde la web.
export function bcnATexto(contenido) {
  if (!/^\s*<\?xml|^\s*<[A-Za-z]/.test(contenido)) return contenido
  const trozos = []
  const re = /<Texto\b[^>]*>([\s\S]*?)<\/Texto>/g
  let m
  while ((m = re.exec(contenido))) {
    const limpio = decodificar(
      m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''),
    ).trim()
    if (limpio) trozos.push(limpio)
  }
  if (trozos.length === 0) {
    return decodificar(contenido.replace(/<[^>]+>/g, '\n')).replace(/\n\s*\n+/g, '\n')
  }
  return trozos.join('\n')
}

export function construirLey(textoCrudo, { idNorma, fecha }) {
  const { texto, quitadas } = quitarImagenesIncrustadas(textoCrudo)
  const { articulos, advertencias } = partirArticulos(texto)
  const problemas = []
  if (quitadas > 0) advertencias.unshift(`Se omitieron ${quitadas} líneas de imagen incrustada (no son texto citable). Revisa en la BCN el artículo que la contenía.`)

  const enormes = articulos.filter((a) => a.texto.length > MAXIMO_CARACTERES_ARTICULO)
  if (enormes.length) {
    problemas.push(`${enormes.length} artículo(s) son sospechosamente largos (más de ${MAXIMO_CARACTERES_ARTICULO} caracteres): ${enormes.map((a) => a.etiqueta).join(', ')}.`)
  }

  if (articulos.length < MINIMO_ARTICULOS) {
    problemas.push(`Solo se reconocieron ${articulos.length} artículos (mínimo esperado: ${MINIMO_ARTICULOS}). El formato del texto no es el que se esperaba.`)
  }
  const noLiterales = verificarArticulos(articulos, texto)
  if (noLiterales.length) {
    problemas.push(`${noLiterales.length} artículo(s) no son fragmento literal del texto: ${noLiterales.map((a) => a.etiqueta).join(', ')}.`)
  }
  if (!/21\.?442/.test(texto) && !/copropiedad inmobiliaria/i.test(texto)) {
    problemas.push('El texto no menciona "21.442" ni "copropiedad inmobiliaria": probablemente no es la ley correcta.')
  }

  const ley = {
    cargada: problemas.length === 0,
    fuente: {
      nombre: 'Ley 21.442 — Nueva Ley de Copropiedad Inmobiliaria',
      organismo: 'Biblioteca del Congreso Nacional de Chile (LeyChile)',
      idNorma: String(idNorma ?? ''),
      url: idNorma ? `https://www.bcn.cl/leychile/navegar?idNorma=${idNorma}` : '',
      consultada_en: fecha,
      huella_sha256: createHash('sha256').update(JSON.stringify(articulos)).digest('hex'),
    },
    advertencias,
    articulos,
  }
  return { ley, problemas }
}

async function descargar(id) {
  const errores = []
  for (const url of URLS(id)) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'condominioaqui-importador/1.0', Accept: 'application/xml,text/xml,*/*' } })
      if (!r.ok) { errores.push(`${url} → HTTP ${r.status}`); continue }
      const cuerpo = await r.text()
      if (cuerpo.length < 5000) { errores.push(`${url} → respuesta demasiado corta (${cuerpo.length} bytes)`); continue }
      return cuerpo
    } catch (e) {
      errores.push(`${url} → ${e.message}`)
    }
  }
  throw new Error(`No se pudo descargar la norma ${id}:\n  ${errores.join('\n  ')}`)
}

function arg(nombre) {
  const i = process.argv.indexOf(nombre)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function principal() {
  const id = arg('--id') ?? ID_NORMA_POR_DEFECTO
  const archivo = arg('--archivo')
  const salida = resolve(dirname(fileURLToPath(import.meta.url)), '..', arg('--salida') ?? 'public/ley-21442.json')

  const bruto = archivo ? await readFile(archivo, 'utf8') : await descargar(id)
  const texto = bcnATexto(bruto)
  const { ley, problemas } = construirLey(texto, { idNorma: id, fecha: new Date().toISOString().slice(0, 10) })

  if (problemas.length) {
    console.error('NO se escribió nada. Problemas:')
    for (const p of problemas) console.error(`  - ${p}`)
    process.exit(1)
  }

  await mkdir(dirname(salida), { recursive: true })
  await writeFile(salida, `${JSON.stringify(ley, null, 1)}\n`)
  console.log(`Ley 21.442 importada: ${ley.articulos.length} artículos → ${salida}`)
  console.log(`Huella: ${ley.fuente.huella_sha256}`)
  if (ley.advertencias.length) {
    console.log(`\n${ley.advertencias.length} advertencia(s) para revisar a mano:`)
    for (const a of ley.advertencias) console.log(`  - ${a}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().catch((e) => { console.error(e.message); process.exit(1) })
}
