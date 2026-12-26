import { MapPin } from 'lucide-react'
import BadgeEstado from '../common/BadgeEstado'
import { etiquetaCategoria } from '../../utils/categorias'
import { lugarDeSolicitud } from '../../utils/unidades'

export default function TarjetaTarea({ solicitud, onClick }) {
  return (
    <button
      onClick={onClick}
      className="w-full rounded-xl border border-gray-200 bg-white p-4 text-left shadow-sm active:bg-gray-50"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold text-gray-900">{etiquetaCategoria(solicitud.categoria)}</span>
        <BadgeEstado estado={solicitud.estado} />
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-sm text-gray-500">
        <MapPin size={14} />
        <span className="truncate">{lugarDeSolicitud(solicitud)}</span>
      </div>
    </button>
 )
}
