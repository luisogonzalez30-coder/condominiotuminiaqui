import { useMemo, useState } from 'react'
import { BookOpen, Search, SearchX } from 'lucide-react'
import { buscar, construirIndice, resaltar } from '../../utils/reglamento'

// Buscador de artículos, compartido por la pantalla real y por el recorrido demo.
// No genera texto: cada resultado es el artículo copiado tal cual del documento
// cargado, con su número. Si nada es relevante, lo dice en vez de adivinar.
//
// `fuentes`: [{ id, nombre, articulos, pie }] — una por documento (reglamento, ley).

const EJEMPLOS = ['¿Puedo tener un perro?', 'Horario de ruidos', 'Multas', 'Visitas y estacionamientos', 'Atraso en gastos comunes']

function Articulo({ fuente, resultado, terminos }) {
  const { articulo } = resultado
  return (
    <article className="rounded-2xl border border-borde bg-white p-4 shadow-tarjeta">
      <p className="text-xs font-medium uppercase tracking-wide text-primary">{fuente.nombre}</p>
      <h3 className="mt-0.5 font-semibold text-tinta-fuerte">{articulo.etiqueta}</h3>
      {articulo.seccion && <p className="text-xs text-tinta-suave">{articulo.seccion}</p>}
      <blockquote className="mt-3 whitespace-pre-line border-l-4 border-primary/30 pl-3 text-sm leading-relaxed text-tinta">
        {resaltar(articulo.texto, terminos).map((trozo, i) =>
          trozo.resaltado ? <mark key={i} className="rounded bg-yellow-100 px-0.5">{trozo.t}</mark> : trozo.t,
        )}
      </blockquote>
    </article>
  )
}

export default function BuscadorReglamento({ fuentes }) {
  const [entrada, setEntrada] = useState('')
  const [consulta, setConsulta] = useState(null)
  const indices = useMemo(() => fuentes.map((f) => construirIndice(f.articulos)), [fuentes])

  const respuestas = useMemo(
    () => (consulta ? fuentes.map((f, i) => ({ fuente: f, ...buscar(indices[i], consulta, { max: 3 }) })) : []),
    [consulta, fuentes, indices],
  )
  const hayResultados = respuestas.some((r) => r.resultados.length > 0)

  function enviar(texto) {
    const limpio = texto.trim()
    if (limpio) setConsulta(limpio)
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        onSubmit={(e) => { e.preventDefault(); enviar(entrada) }}
        className="flex flex-col gap-3 rounded-2xl border border-borde bg-white p-4 shadow-tarjeta"
      >
        <label htmlFor="pregunta" className="flex items-center gap-2 font-semibold text-tinta-fuerte">
          <BookOpen size={18} className="text-primary" /> ¿Qué quieres saber?
        </label>
        <div className="flex gap-2">
          <input
            id="pregunta"
            type="search"
            value={entrada}
            onChange={(e) => setEntrada(e.target.value)}
            placeholder="Ej.: ¿hasta qué hora puedo hacer ruido?"
            maxLength={200}
            className="min-h-[48px] min-w-0 flex-1 rounded-2xl border border-gray-300 px-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <button
            type="submit"
            disabled={!entrada.trim()}
            className="toque flex min-h-[48px] items-center gap-2 rounded-2xl bg-gradient-to-b from-primary to-primary-dark px-4 font-medium text-white disabled:opacity-50"
          >
            <Search size={17} /> Buscar
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {EJEMPLOS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => { setEntrada(e); enviar(e) }}
              className="min-h-[36px] rounded-full bg-tinta-fuerte/[0.06] px-3 text-xs font-medium text-tinta hover:bg-tinta-fuerte/10"
            >
              {e}
            </button>
          ))}
        </div>
      </form>

      {consulta && !hayResultados && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-dashed border-gray-300 bg-white p-4 text-sm text-tinta">
          <SearchX size={20} className="mt-0.5 shrink-0 text-tinta-suave" />
          <div>
            <p className="font-medium text-tinta-fuerte">No encontré nada sobre eso.</p>
            <p className="mt-1 text-tinta-suave">
              Prueba con otras palabras (por ejemplo "mascotas" en vez de "perro grande"), o consulta directamente
              a la administración: el asistente solo muestra lo que está escrito en los documentos cargados.
            </p>
          </div>
        </div>
      )}

      {respuestas.map(({ fuente, resultados, terminos }) =>
        resultados.length > 0 && (
          <section key={fuente.id} className="flex flex-col gap-3" aria-label={fuente.nombre}>
            {resultados.map((r) => (
              <Articulo key={`${fuente.id}-${r.articulo.clave}-${r.articulo.etiqueta}`} fuente={fuente} resultado={r} terminos={terminos} />
            ))}
            {fuente.pie && <p className="text-xs text-tinta-suave">{fuente.pie}</p>}
          </section>
        ),
      )}

      <p className="text-center text-xs text-tinta-tenue">
        Se muestra el texto textual de cada artículo, sin resumir ni interpretar. Es una orientación de lectura, no
        asesoría legal: ante un conflicto, consulta a la administración o a un abogado.
      </p>
    </div>
  )
}
