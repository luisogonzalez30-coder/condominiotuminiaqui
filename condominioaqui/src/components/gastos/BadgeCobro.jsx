import { AlertCircle, CheckCircle2, Clock, Hourglass } from 'lucide-react'
import { ESTADO_VISIBLE } from '../../utils/gastosComunes'

// El estado de un cobro, siempre con ícono y palabra: el color solo nunca carga
// el significado (lo leen también personas que no distinguen rojo de verde).
const ESTILOS = {
  [ESTADO_VISIBLE.PAGADO]: { texto: 'Pagado', Icono: CheckCircle2, clases: 'bg-green-100 text-green-800' },
  [ESTADO_VISIBLE.EN_REVISION]: { texto: 'En revisión', Icono: Hourglass, clases: 'bg-blue-100 text-blue-800' },
  [ESTADO_VISIBLE.POR_PAGAR]: { texto: 'Por pagar', Icono: Clock, clases: 'bg-gray-100 text-tinta' },
  [ESTADO_VISIBLE.VENCIDO]: { texto: 'Vencido', Icono: AlertCircle, clases: 'bg-red-100 text-red-800' },
}

export default function BadgeCobro({ estado }) {
  const { texto, Icono, clases } = ESTILOS[estado] || ESTILOS[ESTADO_VISIBLE.POR_PAGAR]
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${clases}`}>
      <Icono size={13} aria-hidden="true" />
      {texto}
    </span>
  )
}
