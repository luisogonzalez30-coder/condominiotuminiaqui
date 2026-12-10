// Pruebas del motor del asistente de reglamento (src/utils/reglamento.js).
// Corre con `npm run probar:logica`. Lo central: CADA cita que devuelve el
// buscador es un fragmento literal del documento cargado, y lo que no sabe, lo calla.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  partirArticulos, verificarArticulos, construirIndice, buscar, resaltar, leerEncabezado, normalizarEspacios,
} from '../src/utils/reglamento.js'
import { REGLAMENTO_DEMO } from '../src/data/reglamentoDemo.js'

const { articulos, advertencias } = partirArticulos(REGLAMENTO_DEMO)
const indice = construirIndice(articulos)
const claves = (rs) => rs.map((r) => r.articulo.clave)

describe('partirArticulos: reglamento de muestra', () => {
  it('reconoce los 16 artículos y el transitorio, sin advertencias', () => {
    assert.equal(articulos.length, 17)
    assert.deepEqual(advertencias, [])
    assert.equal(articulos[0].clave, '1')
    assert.equal(articulos[15].clave, '16')
    assert.equal(articulos[16].clave, '1 transitorio')
  })

  it('asigna la sección a cada artículo', () => {
    assert.match(articulos[0].seccion, /TÍTULO I\. DE LOS DERECHOS/)
    assert.match(articulos[5].seccion, /TÍTULO II\. DE LOS GASTOS COMUNES/)
    assert.match(articulos[16].seccion, /TRANSITORIAS/)
  })

  it('el texto no arrastra el encabezado ni el título de la sección siguiente', () => {
    assert.ok(!articulos[4].texto.includes('TÍTULO'))
    assert.ok(articulos[2].texto.startsWith('Los ruidos molestos'))
  })

  it('todos los artículos son fragmentos literales del documento', () => {
    assert.deepEqual(verificarArticulos(articulos, REGLAMENTO_DEMO), [])
  })

  it('verificarArticulos detecta un texto alterado', () => {
    const adulterado = articulos.map((a) => (a.clave === '3' ? { ...a, texto: a.texto.replace('22:00', '23:00') } : a))
    assert.deepEqual(verificarArticulos(adulterado, REGLAMENTO_DEMO).map((a) => a.clave), ['3'])
  })
})

describe('partirArticulos: formas de encabezado', () => {
  const caso = (linea) => leerEncabezado(linea)

  it('formas numéricas', () => {
    assert.equal(caso('Artículo 12°.- Texto').valor, 12)
    assert.equal(caso('ARTÍCULO 12. Texto').valor, 12)
    assert.equal(caso('Art. 7º: Texto').valor, 7)
    assert.equal(caso('Artículo 3').valor, 3)
    assert.equal(caso('Artículo 12 bis.- Texto').sufijo, 'bis')
  })

  it('ordinales en palabras, simples y compuestos', () => {
    assert.equal(caso('ARTÍCULO PRIMERO.- Texto').valor, 1)
    assert.equal(caso('Artículo décimo tercero: Texto').valor, 13)
    assert.equal(caso('ARTÍCULO DECIMOTERCERO.- Texto').valor, 13)
    assert.equal(caso('Artículo vigésimo segundo.- Texto').valor, 22)
    assert.equal(caso('Artículo duodécimo.- Texto').valor, 12)
    assert.equal(caso('Artículo trigésimo.- Texto').valor, 30)
  })

  it('marca transitorio', () => {
    const e = caso('Artículo primero transitorio.- Texto')
    assert.equal(e.valor, 1)
    assert.equal(e.transitorio, true)
    assert.equal(e.cuerpo, 'Texto')
  })

  it('NO toma como encabezado una referencia que cayó al inicio de una línea', () => {
    assert.equal(caso('Artículo 12 establece que los vecinos'), null)
    assert.equal(caso('Artículo 5° de la ley dispone'), null)
    assert.equal(caso('Artículo anterior'), null)
    assert.equal(caso('Los artículos 5 y 6'), null)
  })

  it('una referencia a mitad de párrafo queda dentro del artículo', () => {
    const t = 'Artículo 1°.- Uno\ncomo dice el\nArtículo 12 establece que algo\nArtículo 2°.- Dos'
    const { articulos: a } = partirArticulos(t)
    assert.equal(a.length, 2)
    assert.match(a[0].texto, /Artículo 12 establece/)
  })

  it('advierte cuando la numeración se salta o retrocede', () => {
    const { advertencias: adv } = partirArticulos('Artículo 1.- a\nArtículo 3.- b\nArtículo 2.- c')
    assert.equal(adv.length, 2)
    assert.match(adv[0], /salta del artículo 1 al 3/)
    assert.match(adv[1], /retrocede/)
  })

  it('avisa si no reconoce nada', () => {
    const { articulos: a, advertencias: adv } = partirArticulos('Texto sin estructura alguna.')
    assert.equal(a.length, 0)
    assert.match(adv[0], /No se reconoció ningún artículo/)
  })

  it('una referencia que quedó al inicio de una línea por el corte a ~60 columnas NO parte el artículo (caso real de la Ley 21.442)', () => {
    const t = [
      'Artículo 16.- La asamblea podrá ocurrir al juez conforme a lo previsto en el',
      'artículo 44',
      'de esta ley, y a lo dispuesto por el',
      'artículo 136.',
      'Artículo 17.- Siguiente.',
    ].join('\n')
    const { articulos: a, advertencias: adv } = partirArticulos(t)
    assert.deepEqual(a.map((x) => x.clave), ['16', '17'])
    assert.deepEqual(adv, [])
    assert.match(a[0].texto, /artículo 44\nde esta ley/)
  })

  it('maneja CRLF y espacios raros', () => {
    const { articulos: a } = partirArticulos('Artículo 1°.-  Uno   dos\r\n\r\nArtículo 2°.- Tres cuatro')
    assert.equal(a.length, 2)
    assert.equal(a[0].texto, 'Uno dos')
    assert.equal(a[1].texto, 'Tres cuatro')
  })
})

// Preguntas como las escribiría un vecino → artículo que debe aparecer primero.
const PREGUNTAS = [
  ['¿Puedo tener un perro en mi departamento?', '4'],
  ['mi vecino tiene un gato que ladra todo el día', '4'],
  ['hasta qué hora puedo hacer ruido', '3'],
  ['a qué hora puedo poner música fuerte', '3'],
  ['cuánto es la multa si no cumplo el reglamento', '14'],
  ['qué pasa si me atraso en el pago de los gastos comunes', '7'],
  ['puedo estacionar a mis visitas', '10'],
  ['debo avisar cuando viene una visita', '9'],
  ['quiero reservar el quincho', '11'],
  ['puedo remodelar mi cocina', '12'],
  ['dónde dejo los escombros', '13'],
  ['puedo arrendar mi depto por Airbnb', '15'],
  ['puedo colgar ropa en el balcón', '5'],
  ['para qué sirve el fondo de reserva', '8'],
  ['quién fiscaliza al administrador', '16'],
]

describe('buscar: preguntas reales', () => {
  for (const [pregunta, esperado] of PREGUNTAS) {
    it(`"${pregunta}" → artículo ${esperado}`, () => {
      const r = buscar(indice, pregunta)
      assert.equal(r.sinRespuesta, false, 'debió encontrar algo')
      assert.equal(r.resultados[0].articulo.clave, esperado, `devolvió ${claves(r.resultados)}`)
    })
  }
})

// Preguntas que dos artículos contestan a medias: basta con que el correcto
// aparezca entre los resultados, el vecino los ve todos.
describe('buscar: preguntas ambiguas', () => {
  it('"cuándo se paga el gasto común" incluye el artículo 6 (plazo) y el 7 (atraso)', () => {
    const k = claves(buscar(indice, 'cuándo se paga el gasto común').resultados)
    assert.ok(k.includes('6') && k.includes('7'), `devolvió ${k}`)
  })
})

describe('buscar: lo que no sabe, lo calla', () => {
  for (const pregunta of [
    'receta de lasaña',
    'cuál es la clave del wifi',
    'quién ganó el mundial',
    'asdf qwer',
    '¿?',
    '',
    'cómo cambio mi contraseña',
  ]) {
    it(`"${pregunta}" → sin respuesta`, () => {
      const r = buscar(indice, pregunta)
      assert.equal(r.sinRespuesta, true, `devolvió ${claves(r.resultados)}`)
      assert.deepEqual(r.resultados, [])
    })
  }

  it('un índice vacío no responde', () => {
    assert.equal(buscar(construirIndice([]), 'perro').sinRespuesta, true)
  })
})

describe('buscar: la cita es siempre textual', () => {
  it('todo resultado de todas las preguntas es el artículo original, sin tocar, y verificable', () => {
    for (const [pregunta] of PREGUNTAS) {
      for (const r of buscar(indice, pregunta, { max: 5 }).resultados) {
        assert.ok(articulos.includes(r.articulo), 'debe ser el mismo objeto cargado, no una copia modificada')
        assert.deepEqual(verificarArticulos([r.articulo], REGLAMENTO_DEMO), [])
        assert.ok(normalizarEspacios(REGLAMENTO_DEMO).includes(normalizarEspacios(r.articulo.texto)))
      }
    }
  })

  it('devuelve como máximo `max` resultados', () => {
    assert.ok(buscar(indice, 'ruido mascota multa visita gasto', { max: 2 }).resultados.length <= 2)
  })

  it('es determinista', () => {
    const a = buscar(indice, 'perro ladra')
    const b = buscar(indice, 'perro ladra')
    assert.deepEqual(claves(a.resultados), claves(b.resultados))
  })
})

describe('resaltar', () => {
  it('no altera el texto: la concatenación es el original', () => {
    const t = articulos[3].texto
    const trozos = resaltar(t, buscar(indice, 'perro correa').terminos)
    assert.equal(trozos.map((x) => x.t).join(''), t)
    assert.ok(trozos.some((x) => x.resaltado))
  })
})

// ───────── Importador de la ley ─────────
// OJO: este XML es SINTÉTICO, armado a mano con la estructura que se espera de
// la BCN (elementos <Texto> en orden de lectura). No es la ley. Prueba el
// mecanismo; que el formato real coincida solo lo confirma la primera
// importación real, y por eso el script se niega a escribir si no cuadra.
import { bcnATexto, construirLey, MINIMO_ARTICULOS, MAXIMO_CARACTERES_ARTICULO } from '../scripts/importar-ley-21442.mjs'

const articulosSinteticos = Array.from({ length: 25 }, (_, i) => `<EstructuraFuncional tipoParte="Artículo"><Texto>Artículo ${i + 1}°.- Texto de prueba número ${i + 1} sobre copropiedad inmobiliaria &amp; ley 21.442.</Texto></EstructuraFuncional>`).join('\n')
const XML_SINTETICO = `<?xml version="1.0"?><Norma><Metadatos><Texto>ignorar esto</Texto></Metadatos><EstructuraFuncional tipoParte="Título"><Texto>TÍTULO I
Disposiciones generales</Texto></EstructuraFuncional>${articulosSinteticos}</Norma>`

describe('importador de la ley', () => {
  it('extrae el texto de los elementos <Texto> y decodifica entidades', () => {
    const t = bcnATexto(XML_SINTETICO)
    assert.match(t, /Artículo 1°\.- Texto de prueba número 1 sobre copropiedad inmobiliaria & ley 21\.442\./)
  })

  it('un texto plano pasa sin cambios', () => {
    assert.equal(bcnATexto('Artículo 1.- Hola'), 'Artículo 1.- Hola')
  })

  it('construye la ley con huella y fecha cuando todo cuadra', () => {
    const { ley, problemas } = construirLey(bcnATexto(XML_SINTETICO), { idNorma: '1174663', fecha: '2026-12-10' })
    assert.deepEqual(problemas, [])
    assert.equal(ley.cargada, true)
    assert.equal(ley.articulos.length, 25)
    assert.equal(ley.fuente.consultada_en, '2026-12-10')
    assert.match(ley.fuente.huella_sha256, /^[0-9a-f]{64}$/)
  })

  it(`se niega si hay menos de ${MINIMO_ARTICULOS} artículos`, () => {
    const { ley, problemas } = construirLey('Artículo 1.- Ley 21.442 copropiedad inmobiliaria', { idNorma: '1', fecha: '2026-12-10' })
    assert.equal(ley.cargada, false)
    assert.match(problemas[0], /Solo se reconocieron 1/)
  })

  it('se niega si no parece la ley correcta', () => {
    const otra = Array.from({ length: 25 }, (_, i) => `Artículo ${i + 1}.- Algo sobre otra cosa`).join('\n')
    const { problemas } = construirLey(otra, { idNorma: '1', fecha: '2026-12-10' })
    assert.ok(problemas.some((p) => /probablemente no es la ley/.test(p)))
  })
})

describe('importador: imágenes incrustadas y artículos sospechosos', () => {
  const base64 = 'kdQDtbHrg+lSqY8fLtwPSvIbf4P3lh8RdZ8TQizF/qui2mmnU0llWa0lhjnQuiHIcHzI8ZII2nOawNa+CfiO/0SfT7SS'
  const relleno = Array.from({ length: 25 }, (_, i) => `Artículo ${i + 1}°.- Texto sobre copropiedad inmobiliaria, ley 21.442, número ${i + 1}.`)

  it('quita las líneas base64, las cuenta y avisa; el artículo queda limpio y verificable', () => {
    const conImagen = [...relleno.slice(0, 14), base64, base64, ...relleno.slice(14)].join('\n')
    const { ley, problemas } = construirLey(conImagen, { idNorma: '1', fecha: '2026-12-10' })
    assert.deepEqual(problemas, [])
    assert.match(ley.advertencias[0], /Se omitieron 2 líneas de imagen/)
    assert.ok(!ley.articulos.some((a) => a.texto.includes('kdQDtbHrg')))
    assert.ok(ley.articulos.every((a) => a.texto.length < 200))
  })

  it('una línea normal larga con espacios no se confunde con una imagen', () => {
    const larga = 'palabra '.repeat(40)
    const { ley } = construirLey([...relleno, larga].join('\n'), { idNorma: '1', fecha: '2026-12-10' })
    assert.ok(ley.articulos.at(-1).texto.includes('palabra palabra'))
  })

  it('se niega si un artículo supera el máximo razonable', () => {
    const enorme = `Artículo 1°.- ley 21.442 copropiedad inmobiliaria ${'texto '.repeat(MAXIMO_CARACTERES_ARTICULO / 6 + 10)}\n${relleno.slice(1).join('\n')}`
    const { ley, problemas } = construirLey(enorme, { idNorma: '1', fecha: '2026-12-10' })
    assert.equal(ley.cargada, false)
    assert.match(problemas.join(' '), /sospechosamente largos/)
  })
})
