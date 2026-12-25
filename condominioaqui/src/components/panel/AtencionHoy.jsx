import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, ChevronRight, ReceiptText, ShieldAlert } from 'lucide-react'
import { suscribirCobrosPendientes } from '../../services/gastosComunesService'
import { formatearMonto } from '../../utils/gastosComunes'
import { resumenAtencion } from '../../utils/atencionHoy'

// "¿Qué necesita mi atención hoy?" cruzando módulos. Los indicadores de abajo hablan de reportes;
// esto agrega lo que vive en otras pantallas (cobros y Ley 21.442) para que el administrador no
// tenga que entrar a cada una a mirar. Solo muestra lo que tiene algo pendiente.
const TARJETAS = {
  comprobantes: {
    icono: ReceiptText,
    titulo: (i) => `${i.cantidad} ${i.cantidad === 1 ? 'comprobante' : 'comprobantes'} por revisar`,
    detalle: () => 'Confirma el pago o recházalo.',
  },
  vencidos: {
    icono: AlertTriangle,
    titulo: (i) => `${i.cantidad} ${i.cantidad === 1 ? 'cobro vencido' : 'cobros vencidos'}`,
    detalle: (i) => `${formatearMonto(i.monto)} sin cobrar.`,
  },
  ley: {
    icono: ShieldAlert,
    titulo: (i) => `${i.cantidad} ${i.cantidad === 1 ? 'obligación' : 'obligaciones'} sin respaldo vigente`,
    detalle: () => 'Ley 21.442: mantenciones y certificaciones.',
  },
}

const CLASE_TONO = {
  critico: 'text-estado-critico ring-estado-critico/25',
  serio: 'text-[#b4501f] ring-estado-serio/30',
  atencion: 'text-tinta-fuerte ring-estado-atencion/40',
}

export default function AtencionHoy({ condominioId, sinRespaldoLey }) {
  const [cobros, setCobros] = useState(null) // null = aún cargando

  useEffect(() => {
    if (!condominioId) return undefined
    return suscribirCobrosPendientes(condominioId, setCobros)
  }, [condominioId])

  const items = useMemo(
    () => resumenAtencion({ cobrosPendientes: cobros ?? [], sinRespaldoLey }),
    [cobros, sinRespaldoLey],
  )

  // Mientras llegan los cobros no se afirma "todo al día": se calla en vez de mentir.
  if (cobros === null && items.length === 0) return null

  return (
    <section aria-label="Atención hoy" className="px-4 pt-4 sm:px-6">
      <h2 className="text-sm font-semibold text-tinta-fuerte">Atención hoy</h2>
      {items.length === 0 ? (
        <p className="mt-2 flex items-center gap-2 rounded-2xl bg-white p-3 text-sm text-tinta ring-1 ring-borde">
          <CheckCircle2 size={18} className="text-estado-bueno" />
          Sin comprobantes por revisar, cobros vencidos ni obligaciones sin respaldo.
        </p>
      ) : (
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          {items.map((item) => {
            const { icono: Icono, titulo, detalle } = TARJETAS[item.id]
            return (
              <Link
                key={item.id}
                to={item.to}
                className={`group flex items-start gap-3 rounded-2xl bg-white p-4 shadow-tarjeta ring-1 transition-all hover:brightness-[0.98] active:scale-[0.99] ${CLASE_TONO[item.tono]}`}
              >
                <Icono size={22} className="mt-0.5 shrink-0" />
                <span className="flex-1">
                  <span className="block text-sm font-semibold text-tinta-fuerte">{titulo(item)}</span>
                  <span className="mt-0.5 block text-xs text-tinta-suave">{detalle(item)}</span>
                </span>
                <ChevronRight size={16} className="mt-1 text-tinta-tenue transition-transform group-hover:translate-x-0.5" />
              </Link>
            )
          })}
        </div>
      )}
    </section>
  )
}
