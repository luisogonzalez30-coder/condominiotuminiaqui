import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, MapPinOff, Megaphone } from 'lucide-react'
import { useCondominio } from '../hooks/useCondominio'
import { suscribirComunicadosPublicados } from '../services/comunicadosService'
import { fechaComunicado } from '../utils/comunicados'
import Spinner from '../components/common/Spinner'

// Todos los comunicados publicados del edificio: "/:condominioSlug/avisos". Sin cuenta:
// es el diario mural, y es el enlace que el administrador pega en el grupo de WhatsApp.
export default function AvisosResidentePage() {
  const { condominioSlug } = useParams()
  const { condominio, cargando, noEncontrado, error } = useCondominio(condominioSlug)
  const [lista, setLista] = useState(null)
  const [errorLista, setErrorLista] = useState(null)

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirComunicadosPublicados(condominio.id, setLista, () => {
      setErrorLista('No pudimos cargar los avisos. Revisa tu conexión.')
      setLista([])
    })
  }, [condominio?.id])

  if (cargando) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>
  if (error || noEncontrado) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        {noEncontrado ? <MapPinOff size={32} className="text-gray-400" /> : <AlertTriangle size={32} className="text-red-500" />}
        <p className="text-sm text-gray-600">
          {noEncontrado ? <>No encontramos el condominio «{condominioSlug}». Revisa el link que te compartieron.</> : error}
        </p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-10">
      <header className="border-b border-borde bg-white">
        <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-3">
          <Link to={`/${condominioSlug}`} className="toque -ml-2 rounded-xl text-tinta hover:bg-tinta-fuerte/5" aria-label="Volver a la portada">
            <ArrowLeft size={20} />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-tinta-fuerte">Avisos de la administración</h1>
            <p className="truncate text-xs text-tinta-suave">{condominio.nombre}</p>
          </div>
        </div>
      </header>
      <main className="mx-auto flex max-w-md flex-col gap-3 px-4 py-5">
        {lista === null ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : lista.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-gray-300 bg-white py-10 text-center">
            <Megaphone className="text-tinta-tenue" size={28} />
            <p className="text-sm text-tinta-suave">{errorLista || 'No hay avisos publicados por ahora.'}</p>
          </div>
        ) : (
          lista.map((c) => (
            <article key={c.id} className={`rounded-2xl border bg-white p-5 shadow-tarjeta ${c.importancia === 'urgente' ? 'border-amber-300' : 'border-borde'}`}>
              <p className="text-xs text-tinta-suave">
                {c.importancia === 'urgente' && <span className="mr-2 rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">Urgente</span>}
                {fechaComunicado(c.creado_en)}
              </p>
              <h2 className="mt-2 font-semibold text-tinta-fuerte">{c.titulo}</h2>
              <p className="mt-1 whitespace-pre-line text-sm text-tinta">{c.texto}</p>
            </article>
          ))
        )}
      </main>
    </div>
  )
}
