import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ClipboardPaste } from 'lucide-react'
import { crearCobros, obtenerCobrosDePeriodos } from '../../services/gastosComunesService'
import { interesMoraParaPeriodo } from '../../utils/cobranza'
import {
  esFechaISOValida,
  etiquetaPeriodo,
  formatearMonto,
  hoyISO,
  leerMonto,
  parsearMontosCsv,
  sumarMeses,
  vencimientoPorDefecto,
} from '../../utils/gastosComunes'
import Modal from '../common/Modal'
import Boton from '../common/Boton'

// Generar los cobros de un mes: un monto por unidad, con vista previa editable.
//
// Casi ningún condominio cobra lo mismo a todos: el gasto común se reparte por
// alícuota (el porcentaje de copropiedad de cada unidad). Por eso hay tres formas
// de fijar el monto, de menos a más trabajo:
//   1. un monto base para todas,
//   2. pegar la planilla del administrador (torre; unidad; monto),
//   3. corregir una a una en la vista previa.
//
// Solo se generan las unidades con código activo que todavía no tienen cobro en
// el mes. Volver a pulsar "Crear" completa lo que falte y nunca duplica ni pisa.
//
// Si el edificio configuró el interés por mora (configMora, ver utils/cobranza.js), a cada
// unidad se le suma lo que corrió desde el último corte por sus cobros atrasados de los últimos
// 12 meses. La vista previa lo muestra aparte, y la administración puede no sumarlo este mes.

const MESES_MORA = 12

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const porEtiqueta = (a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es', { numeric: true })

export default function ModalGenerarCobros({ condominio, periodo, unidades, cobrosDelPeriodo, uid, configMora = null, onCerrar }) {
  const yaCargados = useMemo(() => new Set(cobrosDelPeriodo.map((c) => c.codigo_unidad)), [cobrosDelPeriodo])
  const filas = useMemo(
    () => unidades.filter((u) => u.activa && !yaCargados.has(u.codigo)).sort(porEtiqueta),
    [unidades, yaCargados],
  )

  const [concepto, setConcepto] = useState('Gasto común')
  const [montoBase, setMontoBase] = useState('')
  const [vencimiento, setVencimiento] = useState(vencimientoPorDefecto(periodo))
  const [linkPago, setLinkPago] = useState('')
  const [instrucciones, setInstrucciones] = useState('')
  const [pegando, setPegando] = useState(false)
  const [textoPlanilla, setTextoPlanilla] = useState('')
  const [corregidos, setCorregidos] = useState({}) // codigo → texto escrito a mano en la vista previa
  const [progreso, setProgreso] = useState(null)
  const [error, setError] = useState(null)
  const [hoy] = useState(() => hoyISO())
  const [sumarMora, setSumarMora] = useState(true)
  const [anteriores, setAnteriores] = useState(null) // Map codigo → cobros de meses anteriores
  const [errorMora, setErrorMora] = useState(null)

  useEffect(() => {
    if (!configMora) return
    let cancelado = false
    const periodos = Array.from({ length: MESES_MORA }, (_, i) => sumarMeses(periodo, -(i + 1)))
    obtenerCobrosDePeriodos(condominio.id, periodos)
      .then((lista) => {
        if (cancelado) return
        const porUnidad = new Map()
        for (const c of lista) {
          if (!porUnidad.has(c.codigo_unidad)) porUnidad.set(c.codigo_unidad, [])
          porUnidad.get(c.codigo_unidad).push(c)
        }
        setAnteriores(porUnidad)
      })
      .catch(() => { if (!cancelado) setErrorMora('No se pudieron leer los meses anteriores para calcular el interés por mora.') })
    return () => { cancelado = true }
  }, [configMora, condominio.id, periodo])

  const conMora = Boolean(configMora) && sumarMora && anteriores !== null

  const planilla = useMemo(
    () => (textoPlanilla.trim() ? parsearMontosCsv(textoPlanilla, filas) : { montos: {}, errores: [] }),
    [textoPlanilla, filas],
  )

  // Orden de precedencia del monto de cada unidad: lo escrito a mano, lo que
  // trajo la planilla, el monto base.
  const detalle = filas.map((u) => {
    const texto = corregidos[u.codigo] ?? (planilla.montos[u.codigo] ? String(planilla.montos[u.codigo]) : montoBase)
    const interes = conMora ? interesMoraParaPeriodo(anteriores.get(u.codigo) || [], { periodo, hoy, config: configMora }).total : 0
    return { ...u, texto, monto: leerMonto(texto), interes }
  })
  const sinMonto = detalle.filter((f) => f.monto === null)
  const totalMora = detalle.reduce((suma, f) => suma + (f.interes || 0), 0)
  const total = detalle.reduce((suma, f) => suma + (f.monto || 0) + (f.interes || 0), 0)
  const esperandoMora = Boolean(configMora) && sumarMora && anteriores === null && !errorMora

  const linkValido = linkPago.trim() === '' || /^https:\/\/\S+$/.test(linkPago.trim())
  const encabezadoValido =
    concepto.trim().length > 0 && concepto.trim().length <= 80 && esFechaISOValida(vencimiento) && linkValido && instrucciones.trim().length <= 600
  const puedeCrear = filas.length > 0 && sinMonto.length === 0 && encabezadoValido && !progreso && !esperandoMora && !(sumarMora && errorMora)

  async function crear() {
    setError(null)
    setProgreso({ hechos: 0, total: filas.length })
    try {
      await crearCobros({
        condominioId: condominio.id,
        periodo,
        filas: detalle.map((f) => ({ codigo: f.codigo, etiqueta: f.etiqueta, monto: f.monto + (f.interes || 0), interes: f.interes || 0 })),
        yaCargados,
        datos: {
          concepto: concepto.trim(),
          vencimiento,
          linkPago: linkPago.trim(),
          instruccionesPago: instrucciones.trim(),
          moraHasta: conMora ? hoy : null,
        },
        uid,
        onProgreso: (hechos, totalFilas) => setProgreso({ hechos, total: totalFilas }),
      })
      onCerrar()
    } catch (err) {
      console.error('[ModalGenerarCobros] Error al crear los cobros:', err)
      setProgreso(null)
      const parcial = err.creados > 0 ? ` Se crearon ${err.creados} de ${err.total}; pulsa «Crear» otra vez para completar los que faltan.` : ''
      setError(`No se pudieron crear todos los cobros.${parcial}`)
    }
  }

  return (
    <Modal titulo={`Generar cobros · ${etiquetaPeriodo(periodo)}`} subtitulo={condominio.nombre} onCerrar={onCerrar} ancho="lg">
      <div className="flex flex-col gap-4">
        {filas.length === 0 ? (
          <p className="rounded-xl bg-gray-50 p-4 text-sm text-tinta">
            {unidades.some((u) => u.activa)
              ? 'Todas las unidades con código ya tienen su cobro de este mes.'
              : 'Primero hay que crear los códigos de las unidades (pestaña «Unidades y códigos»).'}
          </p>
        ) : (
          <>
            <div>
              <label htmlFor="g-concepto" className="mb-1 block text-sm font-medium text-tinta">Concepto</label>
              <input id="g-concepto" type="text" maxLength={80} value={concepto} onChange={(e) => setConcepto(e.target.value)} className={campo} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="g-monto" className="mb-1 block text-sm font-medium text-tinta">Monto base ($)</label>
                <input id="g-monto" type="text" inputMode="numeric" placeholder="45000" value={montoBase} onChange={(e) => setMontoBase(e.target.value)} className={campo} />
              </div>
              <div>
                <label htmlFor="g-venc" className="mb-1 block text-sm font-medium text-tinta">Vence</label>
                <input id="g-venc" type="date" value={vencimiento} onChange={(e) => setVencimiento(e.target.value)} className={campo} />
              </div>
            </div>

            <div>
              <label htmlFor="g-link" className="mb-1 block text-sm font-medium text-tinta">Link de pago (opcional)</label>
              <input id="g-link" type="url" placeholder="https://" value={linkPago} onChange={(e) => setLinkPago(e.target.value)} className={`${campo} ${linkValido ? '' : 'border-red-400'}`} />
              <p className={`mt-1 text-xs ${linkValido ? 'text-tinta-tenue' : 'text-red-600'}`}>
                {linkValido ? 'Se le muestra a cada residente como botón «Pagar en línea».' : 'Tiene que empezar con https://'}
              </p>
            </div>

            <div>
              <label htmlFor="g-instr" className="mb-1 block text-sm font-medium text-tinta">Cómo pagar (opcional)</label>
              <textarea
                id="g-instr"
                rows={3}
                maxLength={600}
                value={instrucciones}
                onChange={(e) => setInstrucciones(e.target.value)}
                placeholder={'Transferencia a Condominio Parque Los Almendros\nBanco Estado · Cta. Vista 123456789\nRUT 76.000.000-0 · pagos@almendros.cl'}
                className={campo}
              />
              <p className="mt-1 text-xs text-tinta-tenue">
                Va dentro de cada cobro, que solo ve quien tiene el código de esa unidad: no queda publicado para cualquiera.
              </p>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setPegando((v) => !v)}
                className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                <ClipboardPaste size={15} /> {pegando ? 'Ocultar la planilla' : 'Pegar los montos desde Excel'}
              </button>
              {pegando && (
                <div className="mt-2">
                  <textarea
                    rows={5}
                    value={textoPlanilla}
                    onChange={(e) => setTextoPlanilla(e.target.value)}
                    placeholder={'Torre A;101;45000\nTorre A;102;48500\nTorre B;101;52000'}
                    className={`${campo} font-mono text-sm`}
                    aria-label="Montos por unidad"
                  />
                  <p className="mt-1 text-xs text-tinta-tenue">
                    Una unidad por línea: torre, unidad y monto, separados por «;» o tabulación (lo que entrega Excel
                    al copiar). También sirve «Torre A · 101;45000».
                  </p>
                  {planilla.errores.length > 0 && (
                    <ul className="mt-2 flex flex-col gap-1 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                      {planilla.errores.slice(0, 6).map((e) => (
                        <li key={e.linea}>Línea {e.linea}: {e.motivo}</li>
                      ))}
                      {planilla.errores.length > 6 && <li>…y {planilla.errores.length - 6} más.</li>}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {configMora && (
              <div className="rounded-2xl border border-borde bg-gray-50 p-3">
                <label className="flex items-start gap-3 text-sm text-tinta">
                  <input type="checkbox" checked={sumarMora} onChange={(e) => setSumarMora(e.target.checked)} className="mt-1 h-4 w-4 accent-primary" />
                  <span>
                    <span className="font-medium text-tinta-fuerte">Sumar el interés por mora</span> de los meses atrasados
                    ({String(configMora.tasaMensual).replace('.', ',')}% mensual según el reglamento).
                    {esperandoMora && <span className="block text-xs text-tinta-suave">Calculando con los últimos {MESES_MORA} meses…</span>}
                    {conMora && (
                      <span className="block text-xs text-tinta-suave">
                        {totalMora > 0 ? `${formatearMonto(totalMora)} en total, ya incluido en los montos de abajo.` : 'Ninguna unidad tiene mora que sumar este mes.'}
                      </span>
                    )}
                    {!sumarMora && <span className="block text-xs text-tinta-suave">No se pierde: se sumará el mes que lo vuelvas a incluir.</span>}
                    {errorMora && sumarMora && <span className="block text-xs text-red-600">{errorMora} Desmarca la casilla para generar sin interés.</span>}
                  </span>
                </label>
              </div>
            )}

            <div>
              <div className="mb-1 flex items-baseline justify-between">
                <h4 className="text-sm font-medium text-tinta">Vista previa · {filas.length} unidades</h4>
                <span className="text-sm font-semibold tabular-nums text-tinta-fuerte">{formatearMonto(total)}</span>
              </div>
              <ul className="max-h-64 divide-y divide-borde overflow-y-auto rounded-2xl border border-borde">
                {detalle.map((f) => (
                  <li key={f.codigo} className="flex items-center gap-3 px-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-sm text-tinta">
                      {f.etiqueta}
                      {f.interes > 0 && <span className="block text-xs text-amber-700">+ {formatearMonto(f.interes)} de mora</span>}
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={`Monto de ${f.etiqueta}`}
                      value={f.texto}
                      onChange={(e) => setCorregidos((previo) => ({ ...previo, [f.codigo]: e.target.value }))}
                      className={`w-28 rounded-xl border p-2 text-right text-sm tabular-nums focus:outline-none focus:ring-2 ${
                        f.monto === null ? 'border-red-400 focus:ring-red-200' : 'border-gray-300 focus:border-primary focus:ring-primary/30'
                      }`}
                    />
                  </li>
                ))}
              </ul>
              {sinMonto.length > 0 && (
                <p className="mt-1 text-xs text-red-600">
                  {sinMonto.length} {sinMonto.length === 1 ? 'unidad no tiene' : 'unidades no tienen'} un monto válido.
                </p>
              )}
            </div>
          </>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {progreso && (
          <div role="status" className="rounded-xl bg-blue-50 p-3 text-sm text-blue-800">
            Creando cobros… {progreso.hechos} de {progreso.total}
          </div>
        )}

        <div className="flex gap-3 pt-1">
          <Boton variante="secundario" onClick={onCerrar} disabled={Boolean(progreso)}>Cancelar</Boton>
          {filas.length > 0 && (
            <Boton className="flex-1" disabled={!puedeCrear} onClick={crear} textoCargando="Creando…">
              {`Crear ${filas.length} ${filas.length === 1 ? 'cobro' : 'cobros'}`}
            </Boton>
          )}
        </div>
      </div>
    </Modal>
  )
}
