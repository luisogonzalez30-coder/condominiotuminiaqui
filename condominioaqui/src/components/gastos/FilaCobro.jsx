import { Paperclip } from 'lucide-react'
import { estadoPagoEnLinea, estadoVisible, etiquetaPeriodo, formatearFechaISO, formatearMonto } from '../../utils/gastosComunes'
import BadgeCobro from './BadgeCobro'
import BadgePagoEnLinea from './BadgePagoEnLinea'

// Una línea de la lista de cobros. Es un botón entero: en un celular, apuntar a
// un ícono chico dentro de una fila es la forma segura de tocar la fila de al lado.
export default function FilaCobro({ cobro, hoy, onAbrir, mostrarPeriodo = false }) {
  const estado = estadoVisible(cobro, hoy)

  return (
    <li>
      <button
        type="button"
        onClick={() => onAbrir(cobro)}
        className="flex min-h-[56px] w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-borde bg-white px-4 py-3 text-left shadow-tarjeta transition-colors hover:border-primary/40 sm:flex-nowrap"
      >
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate font-semibold text-tinta-fuerte">{cobro.unidad_etiqueta}</p>
          <p className="truncate text-xs text-tinta-suave">
            {mostrarPeriodo && `${etiquetaPeriodo(cobro.periodo)} · `}
            Vence {formatearFechaISO(cobro.vencimiento)}
          </p>
        </div>
        {cobro.comprobante_url && (
          <Paperclip size={16} className="shrink-0 text-tinta-suave" aria-label="Tiene comprobante" />
        )}
        <p className="shrink-0 font-semibold tabular-nums text-tinta-fuerte">{formatearMonto(cobro.monto)}</p>
        <BadgePagoEnLinea estado={estadoPagoEnLinea(cobro)} />
        <BadgeCobro estado={estado} />
      </button>
    </li>
  )
}
