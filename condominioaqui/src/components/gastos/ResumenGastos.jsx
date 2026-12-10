import { formatearMonto } from '../../utils/gastosComunes'

// Los cuatro números con los que el administrador abre el mes. Se calculan en
// resumenCobros() (con pruebas); acá solo se muestran.
function Dato({ titulo, valor, detalle, resaltado }) {
  return (
    <div className="rounded-2xl border border-borde bg-white p-4 shadow-tarjeta">
      <p className="text-xs font-medium text-tinta-suave">{titulo}</p>
      <p className={`mt-1 text-xl font-bold tabular-nums ${resaltado ? 'text-estado-critico' : 'text-tinta-fuerte'}`}>
        {valor}
      </p>
      {detalle && <p className="mt-0.5 text-xs text-tinta-suave">{detalle}</p>}
    </div>
  )
}

export default function ResumenGastos({ resumen }) {
  const pluralCobros = (n) => `${n} ${n === 1 ? 'cobro' : 'cobros'}`
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Dato titulo="Emitido" valor={formatearMonto(resumen.emitido)} detalle={pluralCobros(resumen.cantidad)} />
      <Dato
        titulo="Cobrado"
        valor={formatearMonto(resumen.cobrado)}
        detalle={`${resumen.porcentajeCobrado}% · ${pluralCobros(resumen.cantidadPagados)}`}
      />
      <Dato
        titulo="Por cobrar"
        valor={formatearMonto(resumen.porCobrar)}
        detalle={resumen.vencido > 0 ? `${formatearMonto(resumen.vencido)} vencido` : 'Nada vencido'}
        resaltado={resumen.vencido > 0}
      />
      <Dato
        titulo="Comprobantes por revisar"
        valor={String(resumen.cantidadEnRevision)}
        detalle={resumen.cantidadEnRevision > 0 ? formatearMonto(resumen.enRevision) : 'Todo revisado'}
      />
    </div>
  )
}
