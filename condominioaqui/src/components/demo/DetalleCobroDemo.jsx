import { useState } from 'react'
import { CheckCircle2, FileImage, RotateCcw } from 'lucide-react'
import { estadoVisible, etiquetaPeriodo, formatearFechaISO, formatearMonto } from '../../utils/gastosComunes'
import Modal from '../common/Modal'
import Boton from '../common/Boton'
import BadgeCobro from '../gastos/BadgeCobro'

// Detalle de un cobro en la demo. Hace lo mismo que ModalCobro del panel real,
// pero sobre el estado en memoria: no importa ningún servicio de datos.
export default function DetalleCobroDemo({ cobro, hoy, onCerrar, onAprobar, onRechazar, onRegistrarPago }) {
  const [motivo, setMotivo] = useState('')
  const [rechazando, setRechazando] = useState(false)
  const estado = estadoVisible(cobro, hoy)

  return (
    <Modal onCerrar={onCerrar} titulo={`${cobro.unidad_etiqueta} · ${etiquetaPeriodo(cobro.periodo)}`}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-2xl font-bold tabular-nums text-tinta-fuerte">{formatearMonto(cobro.monto)}</p>
          <BadgeCobro estado={estado} />
        </div>
        <p className="text-sm text-tinta-suave">{cobro.concepto} · vence {formatearFechaISO(cobro.vencimiento)}</p>

        {cobro.estado === 'Comprobante enviado' && (
          <div data-demo="revision" className="flex flex-col gap-3 rounded-2xl bg-blue-50 p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-blue-900">
              <FileImage size={16} /> El residente subió un comprobante
            </p>
            <div className="flex h-28 items-center justify-center rounded-xl border border-blue-200 bg-white text-xs text-tinta-suave">
              (Comprobante de ejemplo — en el sistema real ves aquí la imagen o el PDF)
            </div>
            {rechazando ? (
              <>
                <label htmlFor="motivo-demo" className="text-sm font-medium text-tinta">¿Por qué lo rechazas? El residente lo leerá.</label>
                <input
                  id="motivo-demo"
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Ej.: el monto no coincide con el cobro"
                  className="min-h-[44px] rounded-xl border border-gray-300 px-3 text-sm"
                />
                <div className="flex gap-2">
                  <Boton variante="secundario" onClick={() => setRechazando(false)}>Cancelar</Boton>
                  <Boton onClick={() => { onRechazar(cobro, motivo.trim()); onCerrar() }} disabled={!motivo.trim()}>Rechazar comprobante</Boton>
                </div>
              </>
            ) : (
              <div className="flex gap-2">
                <Boton onClick={() => { onAprobar(cobro); onCerrar() }}>
                  <CheckCircle2 size={16} /> Aprobar y marcar pagado
                </Boton>
                <Boton variante="secundario" onClick={() => setRechazando(true)}>
                  <RotateCcw size={16} /> Rechazar
                </Boton>
              </div>
            )}
          </div>
        )}

        {cobro.estado === 'Pendiente' && (
          <Boton variante="secundario" onClick={() => { onRegistrarPago(cobro); onCerrar() }}>
            Registrar pago recibido (transferencia, efectivo…)
          </Boton>
        )}

        {cobro.estado === 'Pagado' && (
          <p className="rounded-xl bg-green-50 p-3 text-sm text-green-800">Pagado el {formatearFechaISO(cobro.pagado_el)}.</p>
        )}
        <p className="text-xs text-tinta-tenue">Demo: este cambio vive solo en tu navegador y se pierde al recargar.</p>
      </div>
    </Modal>
  )
}
