import { useState } from 'react'
import { AlertTriangle, ExternalLink, Info } from 'lucide-react'
import {
  corregirCobro,
  eliminarCobro,
  marcarPagado,
  reabrirCobro,
  rechazarComprobante,
} from '../../services/gastosComunesService'
import {
  ESTADO_VISIBLE,
  esFechaISOValida,
  estadoPagoEnLinea,
  estadoVisible,
  etiquetaPeriodo,
  formatearFechaISO,
  formatearMonto,
  leerMonto,
} from '../../utils/gastosComunes'
import Modal from '../common/Modal'
import Boton from '../common/Boton'
import BadgeCobro from './BadgeCobro'
import BadgePagoEnLinea from './BadgePagoEnLinea'

// Un cobro: ver su detalle y, para la administración, actuar sobre él.
//
//   En revisión → aprobar (queda pagado) o rechazar (vuelve a pendiente, con motivo)
//   Pendiente   → marcar pagado (transferencia sin comprobante, efectivo), corregir, eliminar
//   Pagado      → reabrir (deshacer un pago marcado por error)
//
// El comité ve el detalle y los respaldos pero no actúa: fiscaliza. Las reglas
// de Firestore lo impiden igual; acá solo se evita mostrar botones que fallarían.

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

function Dato({ titulo, children }) {
  return (
    <div>
      <dt className="text-xs text-tinta-suave">{titulo}</dt>
      <dd className="text-sm font-medium text-tinta-fuerte">{children}</dd>
    </div>
  )
}

// Cloudinary sirve las fotos y los PDF bajo /image/upload/. Solo las imágenes
// se pueden mostrar de miniatura.
function esImagen(url) {
  return /\/image\/upload\//.test(url) && !/\.pdf($|\?)/i.test(url)
}

function mensajeDeError(error) {
  if (error?.code === 'permission-denied') {
    return 'No se pudo guardar: el cobro cambió o no tienes permiso. Ciérralo y ábrelo de nuevo.'
  }
  return error?.message || 'No se pudo completar la acción.'
}

export default function ModalCobro({ cobro, hoy, puedeEditar, uid, onCerrar }) {
  const estado = estadoVisible(cobro, hoy)
  const [modo, setModo] = useState('detalle') // detalle | pagar | rechazar | editar | eliminar | reabrir
  const [error, setError] = useState(null)

  const [fechaPago, setFechaPago] = useState(hoy)
  const [motivo, setMotivo] = useState('')
  const [monto, setMonto] = useState(String(cobro.monto))
  const [vencimiento, setVencimiento] = useState(cobro.vencimiento)
  const [concepto, setConcepto] = useState(cobro.concepto)
  const [linkPago, setLinkPago] = useState(cobro.link_pago || '')
  const [instrucciones, setInstrucciones] = useState(cobro.instrucciones_pago || '')

  async function ejecutar(accion) {
    setError(null)
    try {
      await accion()
      onCerrar()
    } catch (err) {
      console.error('[ModalCobro] Error:', err)
      setError(mensajeDeError(err))
    }
  }

  const fechaPagoValida = esFechaISOValida(fechaPago) && fechaPago <= hoy
  const montoLeido = leerMonto(monto)
  const linkValido = linkPago.trim() === '' || /^https:\/\/\S+$/.test(linkPago.trim())
  const edicionValida =
    montoLeido !== null &&
    esFechaISOValida(vencimiento) &&
    concepto.trim().length > 0 &&
    concepto.trim().length <= 80 &&
    linkValido &&
    linkPago.trim().length <= 500 &&
    instrucciones.trim().length <= 600

  const titulo = `${cobro.unidad_etiqueta} · ${etiquetaPeriodo(cobro.periodo)}`

  return (
    <Modal titulo={titulo} subtitulo={cobro.concepto} onCerrar={onCerrar} ancho="lg">
      <div className="flex flex-col gap-4">
        {modo === 'detalle' && (
          <>
            <dl className="grid grid-cols-2 gap-3">
              <Dato titulo="Monto">{formatearMonto(cobro.monto)}</Dato>
              {cobro.interes_mora > 0 && <Dato titulo="Incluye mora">{formatearMonto(cobro.interes_mora)}</Dato>}
              <Dato titulo="Estado"><BadgeCobro estado={estado} /></Dato>
              {estadoPagoEnLinea(cobro) && <Dato titulo="Pago en línea"><BadgePagoEnLinea estado={estadoPagoEnLinea(cobro)} /></Dato>}
              <Dato titulo="Vencimiento">{formatearFechaISO(cobro.vencimiento)}</Dato>
              {cobro.pagado_el && <Dato titulo="Pagado el">{formatearFechaISO(cobro.pagado_el)}</Dato>}
            </dl>

            {cobro.link_pago && (
              <a
                href={cobro.link_pago}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                <ExternalLink size={15} /> Link de pago
              </a>
            )}
            {cobro.instrucciones_pago && (
              <p className="whitespace-pre-line rounded-xl bg-gray-50 p-3 text-sm text-tinta">{cobro.instrucciones_pago}</p>
            )}

            {estado === ESTADO_VISIBLE.POR_PAGAR || estado === ESTADO_VISIBLE.VENCIDO
              ? cobro.motivo_rechazo && (
                  <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                    <Info size={16} className="mt-0.5 shrink-0" />
                    <span>Comprobante anterior rechazado: {cobro.motivo_rechazo}</span>
                  </p>
                )
              : null}

            {cobro.comprobante_url && (
              <div>
                <p className="mb-1 text-xs text-tinta-suave">Comprobante enviado por el residente</p>
                {esImagen(cobro.comprobante_url) && (
                  <a href={cobro.comprobante_url} target="_blank" rel="noopener noreferrer">
                    <img
                      src={cobro.comprobante_url}
                      alt="Comprobante de pago"
                      className="max-h-60 w-full rounded-xl border border-borde bg-gray-50 object-contain"
                    />
                  </a>
                )}
                <a
                  href={cobro.comprobante_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                >
                  <ExternalLink size={15} /> Abrir comprobante
                </a>
              </div>
            )}

            {!puedeEditar && (
              <p className="rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-800">
                Estás viendo esto como Comité de Administración: puedes revisar el cobro y su respaldo, pero
                registrar los pagos le corresponde a la administración.
              </p>
            )}

            {puedeEditar && (
              <div className="flex flex-wrap gap-2 pt-1">
                {estado === ESTADO_VISIBLE.EN_REVISION && (
                  <>
                    <Boton className="flex-1" onClick={() => setModo('pagar')}>Aprobar pago</Boton>
                    <Boton variante="secundario" onClick={() => setModo('rechazar')}>Rechazar</Boton>
                  </>
                )}
                {(estado === ESTADO_VISIBLE.POR_PAGAR || estado === ESTADO_VISIBLE.VENCIDO) && (
                  <>
                    <Boton className="flex-1" onClick={() => setModo('pagar')}>Marcar como pagado</Boton>
                    <Boton variante="secundario" onClick={() => setModo('editar')}>Corregir</Boton>
                    <Boton variante="secundario" onClick={() => setModo('eliminar')}>Eliminar</Boton>
                  </>
                )}
                {estado === ESTADO_VISIBLE.PAGADO && (
                  <Boton variante="secundario" onClick={() => setModo('reabrir')}>Deshacer el pago</Boton>
                )}
              </div>
            )}
          </>
        )}

        {modo === 'pagar' && (
          <>
            <div>
              <label htmlFor="fecha-pago" className="mb-1 block text-sm font-medium text-tinta">¿Cuándo se pagó?</label>
              <input
                id="fecha-pago"
                type="date"
                value={fechaPago}
                max={hoy}
                onChange={(e) => setFechaPago(e.target.value)}
                className={campo}
              />
              <p className="mt-1 text-xs text-tinta-tenue">La fecha en que llegó el dinero, no la de hoy si fue antes.</p>
            </div>
            <Acciones
              onVolver={() => setModo('detalle')}
              deshabilitado={!fechaPagoValida}
              textoCargando="Guardando…"
              onConfirmar={() => ejecutar(() => marcarPagado(cobro, { fechaPago, uid }))}
            >
              Confirmar pago
            </Acciones>
          </>
        )}

        {modo === 'rechazar' && (
          <>
            <div>
              <label htmlFor="motivo-rechazo" className="mb-1 block text-sm font-medium text-tinta">
                ¿Por qué no corresponde?
              </label>
              <textarea
                id="motivo-rechazo"
                rows={3}
                maxLength={300}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Ej: La transferencia es por $40.000 y el gasto común es $45.000."
                className={campo}
              />
              <p className="mt-1 text-xs text-tinta-tenue">El residente lo va a leer, y podrá subir otro comprobante.</p>
            </div>
            <Acciones
              onVolver={() => setModo('detalle')}
              deshabilitado={motivo.trim().length === 0}
              textoCargando="Guardando…"
              onConfirmar={() => ejecutar(() => rechazarComprobante(cobro, { motivo, uid }))}
            >
              Rechazar comprobante
            </Acciones>
          </>
        )}

        {modo === 'editar' && (
          <>
            <div>
              <label htmlFor="concepto" className="mb-1 block text-sm font-medium text-tinta">Concepto</label>
              <input id="concepto" type="text" maxLength={80} value={concepto} onChange={(e) => setConcepto(e.target.value)} className={campo} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="monto" className="mb-1 block text-sm font-medium text-tinta">Monto ($)</label>
                <input id="monto" type="text" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} className={`${campo} ${montoLeido === null ? 'border-red-400' : ''}`} />
              </div>
              <div>
                <label htmlFor="vencimiento" className="mb-1 block text-sm font-medium text-tinta">Vence</label>
                <input id="vencimiento" type="date" value={vencimiento} onChange={(e) => setVencimiento(e.target.value)} className={campo} />
              </div>
            </div>
            <div>
              <label htmlFor="link-pago" className="mb-1 block text-sm font-medium text-tinta">Link de pago (opcional)</label>
              <input id="link-pago" type="url" value={linkPago} onChange={(e) => setLinkPago(e.target.value)} placeholder="https://" className={`${campo} ${linkValido ? '' : 'border-red-400'}`} />
              {!linkValido && <p className="mt-1 text-xs text-red-600">Tiene que empezar con https://</p>}
            </div>
            <div>
              <label htmlFor="instrucciones" className="mb-1 block text-sm font-medium text-tinta">Cómo pagar (opcional)</label>
              <textarea id="instrucciones" rows={3} maxLength={600} value={instrucciones} onChange={(e) => setInstrucciones(e.target.value)} className={campo} />
            </div>
            <Acciones
              onVolver={() => setModo('detalle')}
              deshabilitado={!edicionValida}
              textoCargando="Guardando…"
              onConfirmar={() =>
                ejecutar(() =>
                  corregirCobro(cobro, {
                    monto: montoLeido,
                    vencimiento,
                    concepto: concepto.trim(),
                    linkPago: linkPago.trim(),
                    instruccionesPago: instrucciones.trim(),
                    uid,
                  }),
                )
              }
            >
              Guardar cambios
            </Acciones>
          </>
        )}

        {modo === 'eliminar' && (
          <>
            <p className="text-sm text-tinta">
              Se borra el cobro de <strong>{cobro.unidad_etiqueta}</strong> de {etiquetaPeriodo(cobro.periodo)}. Úsalo
              solo para una carga equivocada: lo que ya se pagó no se puede eliminar.
            </p>
            <Acciones
              peligro
              onVolver={() => setModo('detalle')}
              textoCargando="Eliminando…"
              onConfirmar={() => ejecutar(() => eliminarCobro(cobro))}
            >
              Eliminar cobro
            </Acciones>
          </>
        )}

        {modo === 'reabrir' && (
          <>
            <p className="text-sm text-tinta">
              El cobro vuelve a <strong>Pendiente</strong>
              {cobro.comprobante_url ? ' y se descarta su comprobante' : ''}. Queda registrado quién lo hizo.
            </p>
            <Acciones
              onVolver={() => setModo('detalle')}
              textoCargando="Guardando…"
              onConfirmar={() => ejecutar(() => reabrirCobro(cobro, { uid }))}
            >
              Deshacer el pago
            </Acciones>
          </>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </Modal>
  )
}

function Acciones({ children, onVolver, onConfirmar, deshabilitado = false, peligro = false, textoCargando }) {
  return (
    <div className="flex gap-3 pt-1">
      <Boton variante="secundario" onClick={onVolver}>Volver</Boton>
      <Boton
        className="flex-1"
        variante={peligro ? 'peligro' : 'primario'}
        disabled={deshabilitado}
        onClick={onConfirmar}
        textoCargando={textoCargando}
      >
        {children}
      </Boton>
    </div>
  )
}
