import { CheckCircle2, Clock, RotateCcw, XCircle } from 'lucide-react'
import { ESTADO_PAGO_EN_LINEA } from '../../utils/gastosComunes'

// El estado del pago en línea (Mercado Pago o Khipu), siempre con ícono y palabra. Va aparte del estado del
// cobro: un cobro puede estar "Por pagar" con un intento de pago en línea rechazado.
const ESTILOS = {
  [ESTADO_PAGO_EN_LINEA.PENDIENTE]: { texto: 'Pago en línea pendiente', Icono: Clock, clases: 'bg-amber-100 text-amber-900' },
  [ESTADO_PAGO_EN_LINEA.APROBADO]: { texto: 'Pagado en línea', Icono: CheckCircle2, clases: 'bg-green-100 text-green-800' },
  [ESTADO_PAGO_EN_LINEA.RECHAZADO]: { texto: 'Pago en línea rechazado', Icono: XCircle, clases: 'bg-red-100 text-red-800' },
  [ESTADO_PAGO_EN_LINEA.DEVUELTO]: { texto: 'Pago en línea devuelto', Icono: RotateCcw, clases: 'bg-amber-100 text-amber-900' },
  [ESTADO_PAGO_EN_LINEA.CONTRACARGO]: { texto: 'Contracargo del pago', Icono: XCircle, clases: 'bg-red-100 text-red-800' },
}

export default function BadgePagoEnLinea({ estado }) {
  const e = ESTILOS[estado]
  if (!e) return null
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${e.clases}`}>
      <e.Icono size={13} aria-hidden="true" />
      {e.texto}
    </span>
  )
}
