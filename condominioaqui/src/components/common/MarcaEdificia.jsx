import { Link } from 'react-router-dom'
import { Building2 } from 'lucide-react'

// Marca de Edificia: isotipo + nombre. Una sola pieza para la portada, el ingreso, el menú del
// panel y la demo, para que el producto se vea igual en todas partes.
//
// `enlace`: si va, la marca lleva al inicio (lo normal en encabezados). `compacta`: solo el
// isotipo, para espacios angostos. `clara`: nombre en blanco, para fondos de color.
export default function MarcaEdificia({ enlace = '/', compacta = false, clara = false, className = '' }) {
  const contenido = (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <span className={`flex h-8 w-8 items-center justify-center rounded-lg text-white shadow-sm ${clara ? 'bg-white/20' : 'bg-gradient-to-br from-primary to-primary-dark shadow-primary/30'}`}>
        <Building2 size={18} strokeWidth={2.25} />
      </span>
      {!compacta && <span className={`text-lg font-bold tracking-tight ${clara ? 'text-white' : 'text-gray-900'}`}>Edificia</span>}
    </span>
  )

  if (!enlace) return contenido
  return (
    <Link to={enlace} aria-label="Edificia, ir al inicio" className="rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
      {contenido}
    </Link>
  )
}
