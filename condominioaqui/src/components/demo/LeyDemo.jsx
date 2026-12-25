import { useMemo, useState } from 'react'
import { BellRing } from 'lucide-react'
import { planMantenciones, resumenCumplimiento } from '../../utils/mantenciones'
import { CONDOMINIO_DEMO } from '../../data/demoDatos'
import ResumenCumplimiento from '../cumplimiento/ResumenCumplimiento'
import TarjetaObligacion from '../cumplimiento/TarjetaObligacion'

// Cumplimiento de la Ley 21.442 en la demo: el mismo semáforo y las mismas tarjetas del panel
// real, sobre registros en memoria. "Registrar" marca la obligación como hecha hoy, sin abrir
// el formulario real (que sube un documento y escribe en la base).
export default function LeyDemo({ registros, hoy, onRegistrar }) {
  const [filtro, setFiltro] = useState(null)
  const plan = useMemo(() => planMantenciones(CONDOMINIO_DEMO, registros, hoy), [registros, hoy])
  const resumen = useMemo(() => resumenCumplimiento(plan), [plan])
  const visibles = filtro ? plan.filter((o) => o.estado === filtro) : plan

  return (
    <div className="flex flex-col gap-4" data-demo="vista-ley">
      <ResumenCumplimiento resumen={resumen} filtroActivo={filtro} onFiltrar={setFiltro} />

      <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <BellRing size={16} className="mt-0.5 shrink-0" />
        Cada obligación se enciende en amarillo 60 días antes de vencer: alcanza para cotizar, aprobarlo en el comité y
        agendar al proveedor.
      </p>

      <ul className="grid gap-3 md:grid-cols-2">
        {visibles.map((item) => (
          <TarjetaObligacion
            key={item.id}
            item={item}
            puedeRegistrar
            demo
            onRegistrar={() => onRegistrar(item.id)}
            onVerHistorial={() => {}}
          />
        ))}
      </ul>

      <p className="rounded-xl bg-tinta-fuerte/[0.04] px-4 py-3 text-xs leading-relaxed text-tinta-suave">
        Proveedores y fechas ficticias. Las periodicidades son un punto de partida editable por cada condominio; la
        herramienta lleva el calendario y avisa antes del vencimiento, no constituye asesoría legal.
      </p>
    </div>
  )
}
