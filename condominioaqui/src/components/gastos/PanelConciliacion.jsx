import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileUp } from 'lucide-react'
import { marcarPagado, obtenerCobrosDePeriodos } from '../../services/gastosComunesService'
import { CONFIANZA, conciliar, fechaDePago, parsearCartola, periodosAConsultar } from '../../utils/conciliacion'
import { etiquetaPeriodo, formatearFechaISO, formatearMonto } from '../../utils/gastosComunes'
import Boton from '../common/Boton'

// Conciliación bancaria: la cartola del banco (CSV) contra los cobros pendientes.
//
// Esto NO se conecta al banco: la administración descarga la cartola y la sube
// acá. El sistema propone qué abono corresponde a qué cobro; la persona confirma.
// Nada se marca solo: los abonos con unidad y monto coincidentes vienen
// preseleccionados, el resto hay que marcarlo a mano.

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const ETIQUETA = {
  [CONFIANZA.ALTA]: ['Monto y unidad coinciden', 'bg-green-100 text-green-800'],
  [CONFIANZA.MEDIA]: ['Solo el monto coincide', 'bg-amber-100 text-amber-800'],
  [CONFIANZA.AMBIGUA]: ['Varios cobros posibles', 'bg-amber-100 text-amber-800'],
  [CONFIANZA.MONTO_DISTINTO]: ['La unidad no calza en monto', 'bg-red-100 text-red-800'],
  [CONFIANZA.YA_REGISTRADO]: ['Ya registrado', 'bg-gray-100 text-gray-700'],
  [CONFIANZA.SIN_COINCIDENCIA]: ['Sin coincidencia', 'bg-gray-100 text-gray-700'],
}

const nombreCobro = (c) => `${c.unidad_etiqueta} · ${etiquetaPeriodo(c.periodo)}`

export default function PanelConciliacion({ condominioId, pendientes, uid, hoy }) {
  const [texto, setTexto] = useState('')
  const [analisis, setAnalisis] = useState(null) // { resultados, resumen, cargosIgnorados, filasIgnoradas }
  const [elegidos, setElegidos] = useState({}) // clave del abono → id del cobro, o ''
  const [error, setError] = useState('')
  const [informe, setInforme] = useState(null) // { ok, fallos }

  async function leerArchivo(evento) {
    const archivo = evento.target.files?.[0]
    if (!archivo) return
    try {
      setTexto(await archivo.text())
      setError('')
    } catch {
      setError('No se pudo leer el archivo.')
    }
    evento.target.value = ''
  }

  async function analizar() {
    setError('')
    setInforme(null)
    const lectura = parsearCartola(texto)
    if (lectura.error) return setError(lectura.error)
    if (lectura.movimientos.length === 0) {
      return setError('No encontré abonos en el archivo. Revisa que sea la cartola y que tenga las columnas de fecha y abono (o monto).')
    }
    try {
      const traidos = await obtenerCobrosDePeriodos(condominioId, periodosAConsultar(lectura.movimientos))
      const porId = new Map([...pendientes, ...traidos].map((c) => [c.id, c]))
      const { resultados, resumen } = conciliar(lectura.movimientos, [...porId.values()], { hoy })
      const inicial = {}
      for (const r of resultados) inicial[r.movimiento.clave] = r.confianza === CONFIANZA.ALTA ? r.cobro.id : ''
      setElegidos(inicial)
      setAnalisis({ resultados, resumen, cargosIgnorados: lectura.cargosIgnorados, filasIgnoradas: lectura.filasIgnoradas })
    } catch (e) {
      setError(e.message)
    }
  }

  // Un cobro no puede quedar elegido por dos abonos a la vez.
  const repetidos = useMemo(() => {
    const cuenta = {}
    for (const id of Object.values(elegidos)) if (id) cuenta[id] = (cuenta[id] || 0) + 1
    return new Set(Object.keys(cuenta).filter((id) => cuenta[id] > 1))
  }, [elegidos])

  const aplicables = useMemo(() => {
    if (!analisis) return []
    const porId = new Map()
    for (const r of analisis.resultados) for (const c of [r.cobro, ...(r.opciones || [])]) if (c) porId.set(c.id, c)
    return analisis.resultados
      .filter((r) => elegidos[r.movimiento.clave])
      .map((r) => ({ movimiento: r.movimiento, cobro: porId.get(elegidos[r.movimiento.clave]) }))
  }, [analisis, elegidos])

  async function aplicar() {
    const ok = []
    const fallos = []
    for (const { movimiento, cobro } of aplicables) {
      try {
        await marcarPagado(cobro, { fechaPago: fechaDePago(movimiento, hoy), uid })
        ok.push(cobro.id)
      } catch (e) {
        console.error('[conciliacion] No se pudo marcar el cobro', cobro.id, e)
        fallos.push(nombreCobro(cobro))
      }
    }
    setInforme({ ok: ok.length, fallos })
    setAnalisis(null)
    setTexto('')
  }

  function cambiar(clave, id) {
    setElegidos((previo) => ({ ...previo, [clave]: id }))
  }

  if (informe) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-5 shadow-tarjeta">
        <p className="flex items-center gap-2 font-semibold text-tinta-fuerte">
          <CheckCircle2 size={20} className="text-green-600" /> {informe.ok} {informe.ok === 1 ? 'cobro marcado' : 'cobros marcados'} como pagados
        </p>
        {informe.fallos.length > 0 && (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            No se pudieron marcar: {informe.fallos.join(', ')}. Vuelve a subir la cartola: lo ya pagado se reconoce y no se duplica.
          </p>
        )}
        <div>
          <Boton variante="secundario" onClick={() => setInforme(null)}>Conciliar otra cartola</Boton>
        </div>
      </div>
    )
  }

  if (!analisis) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-5 shadow-tarjeta">
        <div>
          <h3 className="text-base font-semibold text-tinta-fuerte">Conciliar con la cartola del banco</h3>
          <p className="mt-1 text-sm text-tinta-suave">
            Descarga la cartola de tu banco en CSV (o Excel guardado como CSV) y súbela aquí. Solo se leen los abonos.
            Se propone qué abono paga cada cobro; nada se marca hasta que lo confirmes.
          </p>
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 self-start rounded-2xl border border-dashed border-gray-300 px-4 text-sm font-medium text-primary hover:bg-primary/5">
          <FileUp size={18} /> Elegir archivo
          <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={leerArchivo} className="sr-only" />
        </label>
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={7}
          placeholder={'…o pega aquí el contenido de la cartola:\nFecha;Descripción;Cargo;Abono;Saldo\n03/11/2026;TRANSF DEPTO 101 TORRE A;;45.000;1.045.000'}
          className={`${campo} font-mono`}
          aria-label="Contenido de la cartola"
        />
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div>
          <Boton onClick={analizar} disabled={!texto.trim()}>Analizar cartola</Boton>
        </div>
      </div>
    )
  }

  const { resumen } = analisis
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl bg-white p-4 shadow-tarjeta">
        <p className="text-sm text-tinta">
          <strong>{analisis.resultados.length}</strong> abonos leídos
          {analisis.cargosIgnorados > 0 && ` · ${analisis.cargosIgnorados} cargos ignorados`}
          {analisis.filasIgnoradas > 0 && ` · ${analisis.filasIgnoradas} filas sin fecha o monto`}.{' '}
          {resumen[CONFIANZA.ALTA]} coinciden en monto y unidad; {resumen[CONFIANZA.YA_REGISTRADO]} ya estaban registrados.
        </p>
        {repetidos.size > 0 && (
          <p className="mt-2 flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <AlertTriangle size={16} /> Hay un cobro elegido por dos abonos. Corrígelo para poder confirmar.
          </p>
        )}
      </div>

      <ul className="flex flex-col gap-2">
        {analisis.resultados.map((r) => {
          const { movimiento: m } = r
          const [textoEtiqueta, clase] = ETIQUETA[r.confianza]
          const propuestos = r.opciones || (r.cobro ? [r.cobro] : [])
          const aplicable = [CONFIANZA.ALTA, CONFIANZA.MEDIA, CONFIANZA.AMBIGUA].includes(r.confianza)
          return (
            <li key={m.clave} className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-tarjeta">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-tinta-fuerte">{formatearMonto(m.monto)}</p>
                  <p className="break-words text-sm text-tinta-suave">{formatearFechaISO(m.fecha)} · {m.descripcion || 'Sin descripción'}</p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${clase}`}>{textoEtiqueta}</span>
              </div>

              {aplicable && (
                <select
                  value={elegidos[m.clave] || ''}
                  onChange={(e) => cambiar(m.clave, e.target.value)}
                  className={campo}
                  aria-label={`Cobro que paga el abono de ${formatearMonto(m.monto)} del ${formatearFechaISO(m.fecha)}`}
                >
                  <option value="">No marcar ningún cobro</option>
                  {propuestos.map((c) => (
                    <option key={c.id} value={c.id}>{nombreCobro(c)} · {formatearMonto(c.monto)}</option>
                  ))}
                </select>
              )}
              {aplicable && repetidos.has(elegidos[m.clave]) && (
                <p className="text-xs text-red-700">Este cobro ya está elegido por otro abono.</p>
              )}
              {r.confianza === CONFIANZA.MONTO_DISTINTO && (
                <p className="text-sm text-red-800">
                  La descripción nombra {nombreCobro(r.cobro)}, pero cobra {formatearMonto(r.cobro.monto)} y el abono es de {formatearMonto(m.monto)}
                  {' '}({r.diferencia > 0 ? '+' : '−'}{formatearMonto(Math.abs(r.diferencia))}). No se marca solo: revísalo con el residente.
                </p>
              )}
              {r.confianza === CONFIANZA.YA_REGISTRADO && (
                <p className="text-sm text-tinta-suave">Coincide con {nombreCobro(r.cobro)}, que ya figura pagado ese día.</p>
              )}
            </li>
          )
        })}
      </ul>

      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-tarjeta">
        <Boton variante="secundario" onClick={() => setAnalisis(null)}>Volver</Boton>
        <Boton
          onClick={aplicar}
          disabled={aplicables.length === 0 || repetidos.size > 0}
          textoCargando="Marcando…"
        >
          Marcar {aplicables.length} como {aplicables.length === 1 ? 'pagado' : 'pagados'}
        </Boton>
      </div>
    </div>
  )
}
