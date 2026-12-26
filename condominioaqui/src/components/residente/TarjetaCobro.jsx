import { useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, CreditCard, ExternalLink, Info, Upload } from 'lucide-react'
import {
  ESTADO_VISIBLE,
  ESTADO_PAGO_EN_LINEA,
  estadoPagoEnLinea,
  estadoVisible,
  etiquetaPeriodo,
  formatearFechaISO,
  formatearMonto,
} from '../../utils/gastosComunes'
import BadgeCobro from '../gastos/BadgeCobro'

// Un mes del estado de cuenta, tal como lo ve el residente.
//
// Lo que puede hacer depende del estado:
//   por pagar / vencido → pagar en línea (si hay link), ver cómo pagar, y subir el
//                         comprobante cuando ya pagó
//   en revisión         → solo esperar: la administración lo está mirando
//   pagado              → nada; se muestra desde cuándo
//
// Si la administración rechazó un comprobante, el cobro vuelve a "por pagar" y
// acá aparece el motivo, para que el residente sepa qué corregir.
//
// `onPagarEnLinea` es opcional y solo lo usa la demo: reemplaza el enlace externo de pago por
// un pago simulado en memoria, para que quien recorre la demo no termine en una página ajena.

const TIPOS = 'application/pdf,image/jpeg,image/png,image/webp'

export default function TarjetaCobro({ cobro, hoy, onSubirComprobante, onPagarEnLinea }) {
  const estado = estadoVisible(cobro, hoy)
  const [verInstrucciones, setVerInstrucciones] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [pagando, setPagando] = useState(false)
  const [error, setError] = useState(null)
  const campoArchivo = useRef(null)

  const debe = estado === ESTADO_VISIBLE.POR_PAGAR || estado === ESTADO_VISIBLE.VENCIDO
  const pagoEnLinea = estadoPagoEnLinea(cobro)

  async function elegirArchivo(evento) {
    const archivo = evento.target.files?.[0]
    if (!archivo) return
    setError(null)
    setSubiendo(true)
    try {
      await onSubirComprobante(cobro, archivo)
    } catch (err) {
      setError(err.message || 'No se pudo enviar el comprobante. Intenta de nuevo.')
    } finally {
      setSubiendo(false)
      // Sin esto, elegir el MISMO archivo otra vez tras un error no dispara nada.
      if (campoArchivo.current) campoArchivo.current.value = ''
    }
  }

  async function pagarEnLinea() {
    setError(null)
    setPagando(true)
    try {
      await onPagarEnLinea(cobro)
    } catch (err) {
      setError(err.message || 'No se pudo completar el pago. Intenta de nuevo.')
    } finally {
      setPagando(false)
    }
  }

  return (
    <li className="rounded-2xl border border-borde bg-white p-4 shadow-tarjeta">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-tinta-fuerte">{etiquetaPeriodo(cobro.periodo)}</h3>
          <p className="truncate text-xs text-tinta-suave">{cobro.concepto}</p>
        </div>
        <BadgeCobro estado={estado} />
      </div>

      <p className="mt-2 text-2xl font-bold tabular-nums text-tinta-fuerte">{formatearMonto(cobro.monto)}</p>
      <p className="text-xs text-tinta-suave">
        {estado === ESTADO_VISIBLE.PAGADO && cobro.pagado_el
          ? `Pagado el ${formatearFechaISO(cobro.pagado_el)}`
          : `${estado === ESTADO_VISIBLE.VENCIDO ? 'Venció' : 'Vence'} el ${formatearFechaISO(cobro.vencimiento)}`}
      </p>

      {debe && cobro.motivo_rechazo && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <Info size={16} className="mt-0.5 shrink-0" />
          <span>
            La administración no pudo validar tu comprobante: <strong>{cobro.motivo_rechazo}</strong> Puedes subir otro.
          </span>
        </p>
      )}

      {debe && pagoEnLinea === ESTADO_PAGO_EN_LINEA.PENDIENTE && (
        <p role="status" className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <Info size={16} className="mt-0.5 shrink-0" />
          <span>Tu pago en línea está pendiente de confirmación. Cuando Mercado Pago lo acredite, el cobro aparecerá como pagado.</span>
        </p>
      )}

      {debe && pagoEnLinea === ESTADO_PAGO_EN_LINEA.RECHAZADO && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>Tu último intento de pago en línea fue rechazado. Mercado Pago no lo acreditó: puedes intentar de nuevo o pagar de otra forma.</span>
        </p>
      )}

      {debe && pagoEnLinea === ESTADO_PAGO_EN_LINEA.DEVUELTO && (
        <p role="status" className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <Info size={16} className="mt-0.5 shrink-0" />
          <span>Tu pago en línea fue devuelto, así que este cobro volvió a quedar pendiente. Puedes pagarlo de nuevo.</span>
        </p>
      )}

      {debe && pagoEnLinea === ESTADO_PAGO_EN_LINEA.CONTRACARGO && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>Tu banco desconoció el pago en línea (contracargo), por lo que este cobro volvió a quedar pendiente. Contacta a la administración.</span>
        </p>
      )}

      {estado === ESTADO_VISIBLE.EN_REVISION && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-blue-50 p-3 text-sm text-blue-900">
          <Info size={16} className="mt-0.5 shrink-0" />
          <span>Recibimos tu comprobante. La administración lo está revisando; cuando lo confirme, aparecerá como pagado.</span>
        </p>
      )}

      {debe && (
        <div className="mt-3 flex flex-col gap-2">
          {onPagarEnLinea ? (
            <button
              type="button"
              onClick={pagarEnLinea}
              disabled={pagando}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-primary to-primary-dark px-4 py-3 font-medium text-white shadow-md shadow-primary/25 transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-70"
            >
              <CreditCard size={17} /> {pagando ? 'Procesando pago…' : 'Pagar en línea'}
            </button>
          ) : cobro.link_pago && (
            <a
              href={cobro.link_pago}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-primary to-primary-dark px-4 py-3 font-medium text-white shadow-md shadow-primary/25 transition-all hover:brightness-110 active:scale-[0.98]"
            >
              <ExternalLink size={17} /> Pagar en línea
            </a>
          )}

          {cobro.instrucciones_pago && (
            <div>
              <button
                type="button"
                onClick={() => setVerInstrucciones((v) => !v)}
                aria-expanded={verInstrucciones}
                className="flex min-h-[44px] w-full items-center justify-between rounded-2xl bg-tinta-fuerte/[0.05] px-4 text-sm font-medium text-tinta"
              >
                Cómo pagar
                <ChevronDown size={18} className={`transition-transform ${verInstrucciones ? 'rotate-180' : ''}`} />
              </button>
              {verInstrucciones && (
                <p className="mt-2 whitespace-pre-line rounded-xl bg-gray-50 p-3 text-sm text-tinta">{cobro.instrucciones_pago}</p>
              )}
            </div>
          )}

          <label
            className={`flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-gray-300 px-4 py-3 text-sm font-medium text-tinta transition-colors hover:border-primary hover:text-primary ${subiendo ? 'pointer-events-none opacity-60' : ''}`}
          >
            <Upload size={16} />
            {subiendo ? 'Enviando comprobante…' : 'Ya pagué: subir comprobante'}
            <input
              ref={campoArchivo}
              type="file"
              accept={TIPOS}
              onChange={elegirArchivo}
              disabled={subiendo}
              className="sr-only"
            />
          </label>
        </div>
      )}

      {error && (
        <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </li>
  )
}
