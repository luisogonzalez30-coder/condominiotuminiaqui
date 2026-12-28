import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Plus, Send, Sparkles, Trash2 } from 'lucide-react'
import {
  borrarPresupuesto, decidirPresupuesto, guardarPresupuesto, leerEgresosDePeriodos,
  suscribirConfigFondo, suscribirMovimientosFondo, suscribirPresupuestos,
} from '../../services/finanzasService'
import { etiquetaPeriodo, formatearMonto, hoyISO, periodoDe, sumarMeses } from '../../utils/gastosComunes'
import { CATEGORIAS_EGRESO } from '../../utils/finanzas'
import { leerConfigFondo, saldoFondo } from '../../utils/fondoReserva'
import {
  DIAS_ANTICIPACION_LEGAL, ESTADO_PRESUPUESTO, NOTA_PRESUPUESTO_MAXIMA, balanceProyectado, diasParaInicio, ejecucion,
  estaDesviada, etiquetaRango, mesesDelPresupuesto, partidasDesdeHistoria, presupuestoEditable, totalPartidas,
  validarPresupuesto,
} from '../../utils/presupuesto'
import Boton from '../common/Boton'
import Modal from '../common/Modal'
import Spinner from '../common/Spinner'

// Presupuesto anual contra gasto real (Ley 21.442 art. 22). La administración lo confecciona y
// lo envía; el comité lo aprueba u observa. Lo real sale de los egresos de la cuenta del mes.

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const campoChico = 'w-full rounded-xl border border-gray-300 px-3 py-2 text-right text-sm tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const COLOR_ESTADO = {
  [ESTADO_PRESUPUESTO.BORRADOR]: 'bg-gray-50 text-tinta-suave ring-borde',
  [ESTADO_PRESUPUESTO.ENVIADO]: 'bg-blue-50 text-blue-800 ring-blue-200',
  [ESTADO_PRESUPUESTO.OBSERVADO]: 'bg-amber-50 text-amber-800 ring-amber-200',
  [ESTADO_PRESUPUESTO.APROBADO]: 'bg-green-50 text-green-800 ring-green-200',
}

const fechaLarga = (t) => {
  const d = t?.toDate?.() ?? (t instanceof Date ? t : null)
  return d ? d.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' }) : 'recién'
}

// El próximo período sin presupuesto: el enero siguiente, o el mes después del último.
function proximoInicio(presupuestos) {
  if (presupuestos.length === 0) return `${new Date().getFullYear() + 1}-01`
  return sumarMeses(presupuestos[0].desde, 12)
}

export default function Presupuesto({ condominio, esAdministracion, esComite }) {
  const [presupuestos, setPresupuestos] = useState(null)
  const [seleccion, setSeleccion] = useState(null) // desde
  const [nuevoDesde, setNuevoDesde] = useState(null)
  const [egresos, setEgresos] = useState(null)
  const [fondoDoc, setFondoDoc] = useState(null)
  const [movFondo, setMovFondo] = useState([])
  const [decidiendo, setDecidiendo] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [error, setError] = useState(null)
  const periodoActual = periodoDe(new Date())

  useEffect(() => {
    const fallo = () => setError('No pudimos leer todos los datos. Revisa tu conexión.')
    const quitar = [
      suscribirPresupuestos(condominio.id, setPresupuestos, fallo),
      suscribirConfigFondo(condominio.id, setFondoDoc, fallo),
      suscribirMovimientosFondo(condominio.id, setMovFondo, fallo),
    ]
    return () => quitar.forEach((q) => q())
  }, [condominio.id])

  // Si no hay selección, se abre el presupuesto del período en curso o el más nuevo.
  useEffect(() => {
    if (!presupuestos || seleccion || nuevoDesde) return
    const vigente = presupuestos.find((p) => mesesDelPresupuesto(p.desde).includes(periodoActual)) || presupuestos[0]
    if (vigente) setSeleccion(vigente.desde)
  }, [presupuestos, seleccion, nuevoDesde, periodoActual])

  const actual = nuevoDesde ? null : presupuestos?.find((p) => p.desde === seleccion) || null
  const desde = nuevoDesde || actual?.desde || null

  // Los egresos de los doce meses del período y de los doce anteriores (para proponer partidas).
  useEffect(() => {
    if (!desde) return undefined
    let vigente = true
    setEgresos(null)
    leerEgresosDePeriodos(condominio.id, [...mesesDelPresupuesto(sumarMeses(desde, -12)), ...mesesDelPresupuesto(desde)])
      .then((l) => vigente && setEgresos(l))
      .catch(() => { if (vigente) { setEgresos([]); setError('No pudimos leer los egresos para comparar.') } })
    return () => { vigente = false }
  }, [condominio.id, desde])

  const fondo = useMemo(() => saldoFondo(leerConfigFondo(fondoDoc), movFondo), [fondoDoc, movFondo])
  const editable = esAdministracion && presupuestoEditable(actual) && Boolean(desde)

  if (presupuestos === null) return <div className="flex justify-center py-10"><Spinner /></div>

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        {presupuestos.map((p) => (
          <button key={p.id} type="button" onClick={() => { setNuevoDesde(null); setSeleccion(p.desde) }}
            className={`min-h-[40px] rounded-full px-4 text-sm font-medium ring-1 ${!nuevoDesde && seleccion === p.desde ? 'bg-primary text-white ring-primary' : 'bg-white text-tinta ring-borde hover:ring-primary/40'}`}>
            {etiquetaRango(p.desde, etiquetaPeriodo)}
          </button>
        ))}
        {esAdministracion && !nuevoDesde && (
          <Boton variante="secundario" onClick={() => setNuevoDesde(proximoInicio(presupuestos))}><Plus size={15} /> Nuevo presupuesto</Boton>
        )}
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {aviso && <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">{aviso}</p>}

      {!desde ? (
        <div className="tarjeta flex flex-col items-center gap-2 py-10 text-center">
          <p className="font-medium text-tinta-fuerte">Todavía no hay presupuesto</p>
          <p className="max-w-md text-sm text-tinta-suave">
            {esAdministracion
              ? 'Crea el de los próximos doce meses. La app propone cada partida desde lo gastado en la cuenta del mes.'
              : 'La administración todavía no envía un presupuesto al comité.'}
          </p>
        </div>
      ) : (
        <>
          <Encabezado presupuesto={actual} desde={desde} />

          {editable ? (
            <FormularioPresupuesto
              key={`${desde}-${actual?.envios ?? 'nuevo'}-${actual?.estado ?? ''}`}
              condominioId={condominio.id}
              desde={desde}
              existente={actual}
              egresos={egresos}
              fondoDisponible={fondo.saldo}
              onCambiarDesde={nuevoDesde ? setNuevoDesde : null}
              onListo={(texto, nuevo) => { setAviso(texto); if (nuevo) { setNuevoDesde(null); setSeleccion(nuevo) } }}
              onBorrado={() => { setSeleccion(null); setAviso('Borramos el borrador.') }}
              onCancelarNuevo={nuevoDesde ? () => setNuevoDesde(null) : null}
            />
          ) : actual && (
            <Resumen presupuesto={actual} />
          )}

          {esComite && actual?.estado === ESTADO_PRESUPUESTO.ENVIADO && (
            <div className="flex flex-wrap gap-2">
              <Boton onClick={() => setDecidiendo('aprobar')}><CheckCircle2 size={15} /> Aprobar el presupuesto</Boton>
              <Boton variante="secundario" onClick={() => setDecidiendo('observar')}><AlertTriangle size={15} /> Observar</Boton>
            </div>
          )}

          {actual && (egresos === null ? <div className="flex justify-center py-6"><Spinner /></div> : (
            <Ejecucion presupuesto={actual} egresos={egresos} periodoActual={periodoActual} />
          ))}
        </>
      )}

      <p className="text-xs text-tinta-tenue">
        Ley 21.442, art. 22: el administrador confecciona un presupuesto de doce meses con el promedio de los gastos comunes
        del período anterior, las mantenciones y reparaciones programadas y lo extraordinario que pueda estimar; informa el saldo
        del fondo de reserva y si se proyecta usarlo, los ingresos esperados y si hace falta un recargo. Lo envía al comité y a cada
        copropietario al menos {DIAS_ANTICIPACION_LEGAL} días antes de que empiece, y lo aprueba el comité. Enviarlo a los copropietarios
        sigue siendo tarea de la administración.
      </p>

      {decidiendo && actual && (
        <ModalDecision
          presupuesto={actual}
          aprobar={decidiendo === 'aprobar'}
          onCerrar={() => setDecidiendo(null)}
          onListo={(texto) => { setDecidiendo(null); setAviso(texto) }}
        />
      )}
    </div>
  )
}

function Encabezado({ presupuesto, desde }) {
  const hoy = hoyISO()
  const dias = diasParaInicio(desde, hoy)
  const sinEnviar = !presupuesto || presupuesto.estado === ESTADO_PRESUPUESTO.BORRADOR
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-tinta-fuerte">{etiquetaRango(desde, etiquetaPeriodo)}</h2>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${COLOR_ESTADO[presupuesto?.estado || ESTADO_PRESUPUESTO.BORRADOR]}`}>
          {presupuesto?.estado === ESTADO_PRESUPUESTO.ENVIADO ? 'Enviado, esperando al comité' : presupuesto?.estado || 'Sin guardar'}
        </span>
      </div>
      {sinEnviar && dias < DIAS_ANTICIPACION_LEGAL && (
        <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          {dias > 0
            ? `Faltan ${dias} ${dias === 1 ? 'día' : 'días'} para que empiece: la ley pide enviarlo con al menos ${DIAS_ANTICIPACION_LEGAL} días de anticipación (art. 22).`
            : 'El período ya empezó y el presupuesto no se ha enviado al comité.'}
        </p>
      )}
      {presupuesto?.revision && (
        <div className={`flex items-start gap-2 rounded-2xl p-3 text-sm ${presupuesto.estado === ESTADO_PRESUPUESTO.APROBADO ? 'bg-green-50 text-green-900' : 'bg-amber-50 text-amber-900'}`}>
          {presupuesto.estado === ESTADO_PRESUPUESTO.APROBADO ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" /> : <AlertTriangle size={18} className="mt-0.5 shrink-0" />}
          <div>
            <p className="font-medium">
              {presupuesto.estado === ESTADO_PRESUPUESTO.APROBADO
                ? `Aprobado por el comité el ${fechaLarga(presupuesto.revision.en)}.`
                : `El comité lo observó el ${fechaLarga(presupuesto.revision.en)}${presupuesto.estado === ESTADO_PRESUPUESTO.ENVIADO ? ' (ya se corrigió y se reenvió)' : ''}.`}
            </p>
            {presupuesto.revision.nota && <p className="mt-1 whitespace-pre-line">{presupuesto.revision.nota}</p>}
          </div>
        </div>
      )}
    </div>
  )
}

function FormularioPresupuesto({ condominioId, desde, existente, egresos, fondoDisponible, onCambiarDesde, onListo, onBorrado, onCancelarNuevo }) {
  const [form, setForm] = useState(() => ({
    desde,
    partidas: Object.fromEntries(Object.keys(CATEGORIAS_EGRESO).map((c) => [c, existente?.partidas?.[c] ? String(existente.partidas[c]) : ''])),
    ingresos_proyectados: existente?.ingresos_proyectados ? String(existente.ingresos_proyectados) : '',
    uso_fondo_proyectado: existente?.uso_fondo_proyectado ? String(existente.uso_fondo_proyectado) : '',
    recargo_pct: existente?.recargo_pct ? String(existente.recargo_pct).replace('.', ',') : '',
    nota: existente?.nota || '',
  }))
  const [error, setError] = useState(null)
  const historia = useMemo(() => partidasDesdeHistoria(egresos, desde), [egresos, desde])
  const hayHistoria = Object.keys(historia).length > 0
  const validacion = validarPresupuesto({ ...form, desde })
  const balance = validacion.datos ? balanceProyectado({ partidas: validacion.datos.partidas, ingresosProyectados: validacion.datos.ingresos_proyectados, usoFondo: validacion.datos.uso_fondo_proyectado }) : null

  const cambiarPartida = (c) => (e) => setForm((f) => ({ ...f, partidas: { ...f.partidas, [c]: e.target.value } }))
  const cambiar = (n) => (e) => setForm((f) => ({ ...f, [n]: e.target.value }))

  function proponer() {
    setForm((f) => ({ ...f, partidas: Object.fromEntries(Object.keys(CATEGORIAS_EGRESO).map((c) => [c, historia[c] ? String(historia[c]) : f.partidas[c]])) }))
  }

  async function guardar(enviar) {
    setError(null)
    const { datos, error: problema } = validarPresupuesto({ ...form, desde })
    if (problema) return setError(problema)
    if (datos.uso_fondo_proyectado > fondoDisponible) return setError('El uso proyectado del fondo es mayor que su saldo actual.')
    try {
      if (!existente) await guardarPresupuesto(condominioId, datos, { fondoDisponible })
      if (existente || enviar) {
        await guardarPresupuesto(condominioId, datos, { existente: existente || { envios: 0 }, fondoDisponible, enviar })
      }
      onListo(enviar ? 'Quedó enviado al comité.' : 'Quedó guardado como borrador.', existente ? null : desde)
    } catch {
      setError('No se pudo guardar. Revisa tu conexión; si ya hay un presupuesto que parte ese mes, ábrelo desde arriba.')
    }
  }

  async function borrar() {
    if (!window.confirm('¿Borrar este borrador?')) return
    try {
      await borrarPresupuesto(existente.id)
      onBorrado()
    } catch {
      setError('No se pudo borrar.')
    }
  }

  return (
    <section className="tarjeta flex flex-col gap-4 p-4">
      {onCambiarDesde && (
        <div className="max-w-xs">
          <label htmlFor="pres-desde" className="mb-1 block text-sm font-medium text-tinta">Empieza en</label>
          <input id="pres-desde" type="month" value={desde} onChange={(e) => e.target.value && onCambiarDesde(e.target.value)} className={campo} />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-tinta-fuerte">Partidas de gasto (monto anual)</h3>
        {hayHistoria && (
          <Boton variante="secundario" onClick={proponer}><Sparkles size={15} /> Proponer desde los últimos 12 meses</Boton>
        )}
      </div>
      <ul className="divide-y divide-borde">
        {Object.entries(CATEGORIAS_EGRESO).map(([c, texto]) => (
          <li key={c} className="grid grid-cols-[1fr_9rem] items-center gap-3 py-2 sm:grid-cols-[1fr_8rem_9rem]">
            <label htmlFor={`pres-${c}`} className="text-sm text-tinta">{texto}</label>
            <span className="hidden text-right text-xs tabular-nums text-tinta-tenue sm:block">
              {historia[c] ? `año anterior ${formatearMonto(historia[c])}` : ''}
            </span>
            <input id={`pres-${c}`} inputMode="numeric" value={form.partidas[c]} onChange={cambiarPartida(c)} placeholder="0" className={campoChico} />
          </li>
        ))}
      </ul>
      <p className="text-xs text-tinta-tenue">
        La propuesta repite lo gastado el año anterior según la cuenta del mes. Súmale las mantenciones y reparaciones
        programadas y lo extraordinario que puedas estimar.
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <Campo id="pres-ingresos" etiqueta="Ingresos proyectados (año)">
          <input id="pres-ingresos" inputMode="numeric" value={form.ingresos_proyectados} onChange={cambiar('ingresos_proyectados')} className={campo} />
        </Campo>
        <Campo id="pres-fondo" etiqueta={`Uso del fondo de reserva (saldo hoy ${formatearMonto(fondoDisponible)})`}>
          <input id="pres-fondo" inputMode="numeric" value={form.uso_fondo_proyectado} onChange={cambiar('uso_fondo_proyectado')} placeholder="0" className={campo} />
        </Campo>
        <Campo id="pres-recargo" etiqueta="Recargo en el cobro (%)">
          <input id="pres-recargo" inputMode="decimal" value={form.recargo_pct} onChange={cambiar('recargo_pct')} placeholder="0" className={campo} />
        </Campo>
      </div>

      {balance && (
        <ul className="divide-y divide-borde rounded-2xl bg-gray-50 px-3 text-sm">
          <Linea texto="Gastos proyectados" monto={balance.gastos} />
          {balance.gastos !== balance.aCubrir && <Linea texto="Menos uso del fondo" monto={balance.gastos - balance.aCubrir} />}
          <Linea texto="Ingresos proyectados" monto={balance.ingresos} />
          <Linea texto={balance.deficit > 0 ? 'Falta cubrir' : 'Alcanza'} monto={balance.deficit} fuerte={balance.deficit > 0} />
        </ul>
      )}
      {balance?.deficit > 0 && balance.ingresos > 0 && (
        <p className="text-sm text-amber-800">
          Para cubrirlo con el cobro haría falta un recargo cercano al {Math.ceil((balance.deficit / balance.ingresos) * 1000) / 10}% sobre lo proyectado. La ley pide decirlo en el presupuesto.
        </p>
      )}

      <Campo id="pres-nota" etiqueta="Nota para el comité (opcional)">
        <textarea id="pres-nota" rows={3} maxLength={NOTA_PRESUPUESTO_MAXIMA} value={form.nota} onChange={cambiar('nota')} placeholder="Por ejemplo: incluye la pintura de fachada que aprobó la asamblea." className={campo} />
      </Campo>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {onCancelarNuevo && <Boton variante="secundario" onClick={onCancelarNuevo}>Cancelar</Boton>}
        <Boton variante="secundario" onClick={() => guardar(false)} textoCargando="Guardando…">Guardar borrador</Boton>
        <Boton onClick={() => guardar(true)} textoCargando="Enviando…"><Send size={15} /> {existente?.estado === ESTADO_PRESUPUESTO.OBSERVADO ? 'Reenviar al comité' : 'Enviar al comité'}</Boton>
        {existente?.estado === ESTADO_PRESUPUESTO.BORRADOR && existente.envios === 0 && (
          <Boton variante="secundario" onClick={borrar}><Trash2 size={15} /> Borrar</Boton>
        )}
      </div>
    </section>
  )
}

function Resumen({ presupuesto }) {
  const balance = balanceProyectado({ partidas: presupuesto.partidas, ingresosProyectados: presupuesto.ingresos_proyectados, usoFondo: presupuesto.uso_fondo_proyectado })
  return (
    <section className="tarjeta grid gap-4 p-4 lg:grid-cols-2">
      <div>
        <h3 className="font-semibold text-tinta-fuerte">Partidas (anual)</h3>
        <ul className="mt-2 divide-y divide-borde text-sm">
          {Object.entries(CATEGORIAS_EGRESO).filter(([c]) => presupuesto.partidas?.[c]).map(([c, texto]) => (
            <Linea key={c} texto={texto} monto={presupuesto.partidas[c]} />
          ))}
          <Linea texto="Total" monto={totalPartidas(presupuesto.partidas)} fuerte />
        </ul>
      </div>
      <div>
        <h3 className="font-semibold text-tinta-fuerte">Cómo se financia</h3>
        <ul className="mt-2 divide-y divide-borde text-sm">
          <Linea texto="Ingresos proyectados" monto={presupuesto.ingresos_proyectados} />
          <Linea texto={`Fondo de reserva al enviarlo`} monto={presupuesto.fondo_disponible} />
          <Linea texto="Uso proyectado del fondo" monto={presupuesto.uso_fondo_proyectado} />
          <Linea texto={balance.deficit > 0 ? 'Falta cubrir' : 'Alcanza'} monto={balance.deficit} fuerte={balance.deficit > 0} />
        </ul>
        <p className="mt-2 text-sm text-tinta">
          {presupuesto.recargo_pct > 0 ? `Propone un recargo de ${String(presupuesto.recargo_pct).replace('.', ',')}% en el cobro.` : 'No propone recargo en el cobro.'}
        </p>
        {presupuesto.nota && <p className="mt-2 rounded-xl bg-gray-50 p-2 text-sm text-tinta">{presupuesto.nota}</p>}
      </div>
    </section>
  )
}

function Ejecucion({ presupuesto, egresos, periodoActual }) {
  const e = useMemo(() => ejecucion({ partidas: presupuesto.partidas, movimientos: egresos, desde: presupuesto.desde, periodoActual }), [presupuesto, egresos, periodoActual])
  const maximoMes = Math.max(1, ...e.porMes.map((m) => Math.max(m.real, m.presupuesto)))

  return (
    <section className="tarjeta overflow-hidden">
      <div className="border-b border-borde px-4 py-3">
        <h3 className="font-semibold text-tinta-fuerte">Presupuesto contra gasto real</h3>
        <p className="text-xs text-tinta-suave">
          {e.transcurridos === 0
            ? 'El período todavía no empieza.'
            : `${e.transcurridos} de 12 meses corridos. Lo real sale de los egresos anotados en la cuenta de cada mes.`}
        </p>
      </div>
      {e.transcurridos > 0 && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="bg-gray-50 text-left text-xs text-tinta-suave">
                <tr>
                  <th className="px-4 py-2 font-medium">Partida</th>
                  <th className="px-2 py-2 text-right font-medium">Anual</th>
                  <th className="px-2 py-2 text-right font-medium">A la fecha</th>
                  <th className="px-2 py-2 text-right font-medium">Real</th>
                  <th className="px-4 py-2 font-medium">Ejecución</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {e.filas.map((f) => (
                  <tr key={f.categoria} className={estaDesviada(f) ? 'bg-amber-50/60' : ''}>
                    <td className="px-4 py-2 text-tinta">{CATEGORIAS_EGRESO[f.categoria]}{f.sinPresupuesto && <span className="block text-xs text-amber-800">Sin presupuesto</span>}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatearMonto(f.anual)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatearMonto(f.aLaFecha)}</td>
                    <td className="px-2 py-2 text-right font-medium tabular-nums">{formatearMonto(f.real)}</td>
                    <td className="px-4 py-2"><Barra porcentaje={f.porcentaje} desviada={estaDesviada(f)} /></td>
                  </tr>
                ))}
                <tr className="bg-gray-50 font-semibold">
                  <td className="px-4 py-2">Total</td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatearMonto(e.total.anual)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatearMonto(e.total.aLaFecha)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatearMonto(e.total.real)}</td>
                  <td className="px-4 py-2"><Barra porcentaje={e.total.porcentaje} desviada={e.total.porcentaje > 110} /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="border-t border-borde px-4 py-3">
            <p className="mb-2 text-xs text-tinta-suave">Gasto real por mes contra la cuota mensual del presupuesto</p>
            <div className="flex h-28 items-end gap-1" role="img" aria-label="Gasto real por mes">
              {e.porMes.map((m) => (
                <div key={m.periodo} className="relative flex flex-1 flex-col items-center justify-end" title={`${etiquetaPeriodo(m.periodo)}: ${formatearMonto(m.real)} de ${formatearMonto(m.presupuesto)}`}>
                  <div className="absolute w-full border-t border-dashed border-tinta-tenue" style={{ bottom: `${(m.presupuesto / maximoMes) * 100}%` }} />
                  <div className={`w-full rounded-t ${m.real > m.presupuesto * 1.1 ? 'bg-amber-500' : 'bg-primary/70'}`} style={{ height: `${(m.real / maximoMes) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-1 text-[10px] text-tinta-tenue">
              {e.porMes.map((m) => <span key={m.periodo} className="flex-1 text-center">{etiquetaPeriodo(m.periodo).slice(0, 3)}</span>)}
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function Barra({ porcentaje, desviada }) {
  if (porcentaje === null) return <span className="text-xs text-tinta-tenue">—</span>
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
        <div className={`h-full rounded-full ${desviada ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${Math.min(100, porcentaje)}%` }} />
      </div>
      <span className={`w-11 text-right text-xs tabular-nums ${desviada ? 'font-semibold text-amber-800' : 'text-tinta-suave'}`}>{porcentaje}%</span>
    </div>
  )
}

function Linea({ texto, monto, fuerte = false }) {
  return (
    <li className={`flex items-start justify-between gap-3 py-2 ${fuerte ? 'font-semibold' : ''}`}>
      <span className="text-tinta">{texto}</span>
      <span className="shrink-0 tabular-nums text-tinta-fuerte">{formatearMonto(monto)}</span>
    </li>
  )
}

function ModalDecision({ presupuesto, aprobar, onCerrar, onListo }) {
  const [nota, setNota] = useState('')
  const [error, setError] = useState(null)

  async function decidir() {
    setError(null)
    try {
      await decidirPresupuesto(presupuesto.id, { aprobar, nota })
      onListo(aprobar ? 'El presupuesto quedó aprobado por el comité.' : 'El presupuesto quedó observado. La administración puede corregirlo y reenviarlo.')
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  return (
    <Modal titulo={aprobar ? 'Aprobar el presupuesto' : 'Observar el presupuesto'} subtitulo={etiquetaRango(presupuesto.desde, etiquetaPeriodo)} onCerrar={onCerrar}>
      <div className="flex flex-col gap-3">
        <Campo id="pres-dec" etiqueta={aprobar ? 'Comentario (opcional)' : 'Qué hay que corregir'}>
          <textarea id="pres-dec" rows={4} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} className={campo} />
        </Campo>
        <p className="text-xs text-tinta-tenue">
          {aprobar ? 'Si el presupuesto incluye algo que requiere acuerdo de asamblea, ese acuerdo se toma aparte (art. 22).' : 'La administración verá la observación y podrá corregir y reenviar.'}
        </p>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div className="flex gap-3 pt-1">
          <Boton variante="secundario" onClick={onCerrar}>Cancelar</Boton>
          <Boton className="flex-1" onClick={decidir} disabled={!aprobar && !nota.trim()} textoCargando="Guardando…">{aprobar ? 'Aprobar' : 'Observar'}</Boton>
        </div>
      </div>
    </Modal>
  )
}

function Campo({ id, etiqueta, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-tinta">{etiqueta}</label>
      {children}
    </div>
  )
}
