import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Megaphone } from 'lucide-react'
import { suscribirComunicadosPublicados } from '../../services/comunicadosService'
import { destacados, fechaComunicado } from '../../utils/comunicados'

// Los comunicados más importantes, arriba en la portada del edificio. Si no hay ninguno
// publicado, no ocupa espacio. Si la lectura falla, tampoco: la portada sigue sirviendo.
export default function AvisosDestacados({ condominioId, condominioSlug }) {
  const [lista, setLista] = useState([])
  useEffect(() => suscribirComunicadosPublicados(condominioId, setLista, () => setLista([])), [condominioId])

  const visibles = destacados(lista, Date.now(), 3)
  if (visibles.length === 0) return null

  return (
    <section aria-label="Avisos de la administración" className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-4 text-left shadow-sm">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
        <Megaphone size={16} className="text-primary" /> Avisos de la administración
      </h2>
      <ul className="mt-3 flex flex-col gap-3">
        {visibles.map((c) => (
          <li key={c.id} className={`rounded-xl px-3 py-2 ${c.importancia === 'urgente' ? 'bg-amber-50' : 'bg-gray-50'}`}>
            <p className="text-sm font-medium text-gray-900">
              {c.importancia === 'urgente' && <span className="mr-1 text-amber-700">Urgente:</span>}
              {c.titulo}
            </p>
            <p className="mt-0.5 line-clamp-2 text-xs text-gray-600">{c.texto}</p>
            <p className="mt-1 text-[11px] text-gray-400">{fechaComunicado(c.creado_en)}</p>
          </li>
        ))}
      </ul>
      {lista.length > visibles.length && (
        <Link to={`/${condominioSlug}/avisos`} className="mt-3 inline-block text-sm font-medium text-primary hover:underline">
          Ver todos los avisos ({lista.length})
        </Link>
      )}
    </section>
  )
}
