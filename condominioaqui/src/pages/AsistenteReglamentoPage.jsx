import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, MapPinOff } from 'lucide-react'
import { useCondominio } from '../hooks/useCondominio'
import { cargarLey, obtenerReglamento } from '../services/reglamentoService'
import { formatearFechaISO } from '../utils/gastosComunes'
import Spinner from '../components/common/Spinner'
import BuscadorReglamento from '../components/reglamento/BuscadorReglamento'

// Asistente de reglamento y Ley 21.442: "/:condominioSlug/reglamento". Sin login.
//
// Busca en dos documentos y cita el artículo exacto, textual:
//   - El reglamento de copropiedad que cargó la administración (1 lectura de
//     Firestore, y solo si lo marcó como público).
//   - La Ley 21.442, importada de la BCN (archivo estático: 0 lecturas).
// No usa IA generativa: ver utils/reglamento.js.

function fechaDe(ts) {
  const d = ts?.toDate?.()
  return d ? formatearFechaISO(d.toISOString().slice(0, 10)) : null
}

export default function AsistenteReglamentoPage() {
  const { condominioSlug } = useParams()
  const { condominio, cargando, noEncontrado } = useCondominio(condominioSlug)
  const [docs, setDocs] = useState(null)
  const [fallo, setFallo] = useState(false)

  useEffect(() => {
    if (!condominio) return undefined
    let cancelado = false
    Promise.all([obtenerReglamento(condominio.id), cargarLey()])
      .then(([reglamento, ley]) => { if (!cancelado) setDocs({ reglamento, ley }) })
      .catch(() => { if (!cancelado) setFallo(true) })
    return () => { cancelado = true }
  }, [condominio])

  const fuentes = useMemo(() => {
    if (!docs) return []
    const lista = []
    if (docs.reglamento.estado === 'ok') {
      const al = fechaDe(docs.reglamento.actualizado_en)
      lista.push({
        id: 'reglamento',
        nombre: `Reglamento de ${condominio.nombre}`,
        articulos: docs.reglamento.articulos,
        pie: al ? `Texto cargado por la administración el ${al}.` : 'Texto cargado por la administración.',
      })
    }
    if (docs.ley) {
      lista.push({
        id: 'ley',
        nombre: 'Ley 21.442',
        articulos: docs.ley.articulos,
        pie: `Texto de la Biblioteca del Congreso Nacional (LeyChile), consultado el ${formatearFechaISO(docs.ley.fuente.consultada_en)}. Verifica siempre la versión vigente en leychile.cl.`,
      })
    }
    return lista
  }, [docs, condominio])

  if (cargando || (condominio && !docs && !fallo)) {
    return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>
  }
  if (noEncontrado || !condominio) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        <MapPinOff size={32} className="text-gray-400" />
        <p className="text-sm text-gray-600">No encontramos el condominio. Revisa el link que te compartieron.</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="sticky top-0 z-30 border-b border-borde bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-3">
          <Link to={`/${condominioSlug}`} className="toque -ml-2 rounded-xl text-tinta hover:bg-tinta-fuerte/5" aria-label="Volver a la portada">
            <ArrowLeft size={20} />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-tinta-fuerte">Reglamento y Ley 21.442</h1>
            <p className="truncate text-xs text-tinta-suave">{condominio.nombre}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-5">
        {fallo && (
          <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>No pudimos cargar los documentos. Revisa tu conexión e intenta de nuevo.</span>
          </div>
        )}

        {docs && docs.reglamento.estado !== 'ok' && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            La administración todavía no publicó el reglamento de este condominio aquí.
            {docs.ley ? ' Mientras tanto puedes consultar la Ley 21.442.' : ''}
          </p>
        )}
        {docs && !docs.ley && (
          <p className="rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-900">
            La Ley 21.442 aún no está cargada en este asistente, por lo que no se responde sobre ella.
          </p>
        )}

        {fuentes.length > 0 && <BuscadorReglamento fuentes={fuentes} />}
      </main>
    </div>
  )
}
