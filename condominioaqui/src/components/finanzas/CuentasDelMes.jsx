import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Download, FileText, Import, Paperclip, Pencil, Plus, Send, Trash2 } from 'lucide-react'
import { obtenerCobrosDePeriodos } from '../../services/gastosComunesService'
import { suscribirSolicitudes } from '../../services/solicitudesService'
import {
  borrarMovimiento, decidirRendicion, enviarRendicion, guardarMovimiento, importarEgresos,
  suscribirMovimientosDelMes, suscribirRendiciones,
} from '../../services/finanzasService'
import { etiquetaPeriodo, formatearFechaISO, formatearMonto, hoyISO, periodoDe, sumarMeses } from '../../utils/gastosComunes'
import {
  CATEGORIAS_EGRESO, CATEGORIAS_INGRESO, CONCEPTO_MAXIMO, ESTADO_RENDICION, NOTA_RENDICION_MAXIMA, TIPOS_DOCUMENTO,
  TIPO_MOVIMIENTO, armarRendicion, diferenciaDesdeEnvio, egresosDesdeSolicitudes, etiquetaCategoria, leerSaldo,
  periodoEditable, periodosParaIngresos, saldoInicialSugerido, textoEstadoRendicion, validarMovimiento,
} from '../../utils/finanzas'
import { descargarCsv } from '../../utils/descargarCsv'
import Boton from '../common/Boton'
import Modal from '../common/Modal'
import Spinner from '../common/Spinner'

// Cuenta del mes (Ley 21.442 art. 21): la administración anota ingresos y egresos con su
// documento, envía la cuenta al comité y el comité la aprueba u observa. Mientras el comité la
// tiene, el mes queda congelado (lo exige firestore.rules, no solo esta pantalla).

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const COLOR_ESTADO = {
  [ESTADO_RENDICION.APROBADA]: 'bg-green-50 text-green-800 ring-green-200',
  [ESTADO_RENDICION.OBSERVADA]: 'bg-amber-50 text-amber-800 ring-amber-200',
  [ESTADO_RENDICION.ENVIADA]: 'bg-blue-50 text-blue-800 ring-blue-200',
}

const fechaLarga = (t) => {
  const d = t?.toDate?.() ?? (t instanceof Date ? t : null)
  return d ? d.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' }) : 'recién'
}

export default function CuentasDelMes({ condominio, esAdministracion, esComite }) {
  const [periodo, setPeriodo] = useState(() => periodoDe(new Date()))
  const [movimientos, setMovimientos] = useState(null)
  const [rendiciones, setRendiciones] = useState(null)
  const [cobros, setCobros] = useState(null)
  const [resueltas, setResueltas] = useState([])
  const [editando, setEditando] = useState(null) // null | {} (nuevo) | movimiento
  const [enviando, setEnviando] = useState(false)
  const [decidiendo, setDecidiendo] = useState(null) // 'aprobar' | 'observar'
  const [aviso, setAviso] = useState(null)
  const [error, setError] = useState(null)
  const [recarga, setRecarga] = useState(0)

  useEffect(() => {
    const fallo = () => setError('No pudimos leer todos los datos. Revisa tu conexión.')
    setMovimientos(null)
    return suscribirMovimientosDelMes(condominio.id, periodo, setMovimientos, fallo)
  }, [condominio.id, periodo])

  useEffect(() => suscribirRendiciones(condominio.id, setRendiciones, () => setError('No pudimos leer las cuentas enviadas.')), [condominio.id])

  // Solo la administración importa gastos de reportes: el comité no los necesita para revisar.
  useEffect(() => {
    if (!esAdministracion) return undefined
    return suscribirSolicitudes(setResueltas, 'Resuelto', condominio.id)
  }, [condominio.id, esAdministracion])

  useEffect(() => {
    let vigente = true
    setCobros(null)
    obtenerCobrosDePeriodos(condominio.id, periodosParaIngresos(periodo))
      .then((lista) => vigente && setCobros(lista))
      .catch((e) => { if (vigente) { setCobros([]); setError(e.message) } })
    return () => { vigente = false }
  }, [condominio.id, periodo, recarga])

  const rendicion = rendiciones?.get(periodo) || null
  const anterior = rendiciones?.get(sumarMeses(periodo, -1)) || null
  const editable = periodoEditable(rendicion)
  const saldoSugerido = saldoInicialSugerido(anterior)

  const calculo = useMemo(() => {
    if (!movimientos || !cobros) return null
    return armarRendicion({ periodo, saldoInicial: rendicion?.saldo_inicial ?? saldoSugerido ?? 0, cobros, movimientos })
  }, [periodo, movimientos, cobros, rendicion?.saldo_inicial, saldoSugerido])

  // Lo que se muestra: la foto enviada si la hay (es lo que el comité revisa), si no el cálculo vivo.
  const cuenta = rendicion && !editable ? rendicion : calculo
  const diferencia = rendicion && calculo ? diferenciaDesdeEnvio(rendicion, calculo) : 0

  const porImportar = useMemo(() => {
    if (!movimientos || !editable) return []
    const ya = new Set(movimientos.map((m) => m.id))
    return egresosDesdeSolicitudes(resueltas, periodo).filter((e) => !ya.has(e.id))
  }, [resueltas, periodo, movimientos, editable])

  async function importar() {
    setError(null)
    try {
      await importarEgresos(condominio.id, porImportar)
      setAviso(`Importamos ${porImportar.length} ${porImportar.length === 1 ? 'gasto' : 'gastos'} de reportes cerrados. Revisa su categoría y agrega el documento.`)
    } catch {
      setError('No se pudieron importar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  async function borrar(m) {
    if (!window.confirm(`¿Borrar «${m.concepto}» por ${formatearMonto(m.monto)}?`)) return
    try {
      await borrarMovimiento(m.id)
    } catch {
      setError('No se pudo borrar. Si el mes ya se envió al comité, está congelado.')
    }
  }

  function exportar() {
    const filas = (movimientos || []).map((m) => [
      formatearFechaISO(m.fecha), m.tipo === TIPO_MOVIMIENTO.INGRESO ? 'Ingreso' : 'Egreso', etiquetaCategoria(m.tipo, m.categoria),
      m.concepto, m.proveedor || '', TIPOS_DOCUMENTO[m.documento_tipo] || '', m.documento_numero || '',
      m.tipo === TIPO_MOVIMIENTO.INGRESO ? m.monto : -m.monto,
    ])
    descargarCsv(`cuenta-${condominio.id}-${periodo}.csv`, ['Fecha', 'Tipo', 'Categoría', 'Concepto', 'Proveedor', 'Documento', 'N°', 'Monto'], filas)
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Mes anterior" onClick={() => setPeriodo((p) => sumarMeses(p, -1))} className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-tinta-fuerte/5"><ChevronLeft size={18} /></button>
          <h2 className="min-w-[10rem] text-center text-lg font-semibold text-tinta-fuerte">{etiquetaPeriodo(periodo)}</h2>
          <button type="button" aria-label="Mes siguiente" onClick={() => setPeriodo((p) => sumarMeses(p, 1))} className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-tinta-fuerte/5"><ChevronRight size={18} /></button>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${rendicion ? COLOR_ESTADO[rendicion.estado] : 'bg-gray-50 text-tinta-suave ring-borde'}`}>
          {textoEstadoRendicion(rendicion)}
        </span>
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {aviso && <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">{aviso}</p>}

      {rendicion?.revision && (
        <div className={`flex items-start gap-2 rounded-2xl p-3 text-sm ${rendicion.estado === ESTADO_RENDICION.APROBADA ? 'bg-green-50 text-green-900' : 'bg-amber-50 text-amber-900'}`}>
          {rendicion.estado === ESTADO_RENDICION.APROBADA ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" /> : <AlertTriangle size={18} className="mt-0.5 shrink-0" />}
          <div>
            <p className="font-medium">
              {rendicion.revision.decision === 'aprobada' && rendicion.estado === ESTADO_RENDICION.APROBADA
                ? `Aprobada por el comité el ${fechaLarga(rendicion.revision.en)}.`
                : `El comité la observó el ${fechaLarga(rendicion.revision.en)}${rendicion.estado === ESTADO_RENDICION.ENVIADA ? ' (ya se corrigió y se reenvió)' : ''}.`}
            </p>
            {rendicion.revision.nota && <p className="mt-1 whitespace-pre-line">{rendicion.revision.nota}</p>}
          </div>
        </div>
      )}

      {rendicion && diferencia !== 0 && (
        <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          Desde que se envió la cuenta se registraron pagos fechados en este mes por {formatearMonto(Math.abs(diferencia))} {diferencia > 0 ? 'más' : 'menos'}.
          {editable ? ' Al reenviarla se incluyen.' : ' Quedan para la cuenta del mes siguiente o una corrección.'}
        </p>
      )}

      {!cuenta ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Cifra titulo="Saldo inicial" valor={formatearMonto(cuenta.saldo_inicial)} nota={rendicion ? 'Declarado al enviar' : saldoSugerido !== null ? 'Del mes anterior aprobado' : 'Se declara al enviar'} />
            <Cifra titulo="Ingresos" valor={formatearMonto(cuenta.ingresos.total)} />
            <Cifra titulo="Egresos" valor={formatearMonto(cuenta.egresos_total)} />
            <Cifra titulo="Saldo de caja" valor={formatearMonto(cuenta.saldo_final)} destacado={cuenta.saldo_final < 0} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="tarjeta p-4">
              <h3 className="font-semibold text-tinta-fuerte">Ingresos</h3>
              <ul className="mt-2 divide-y divide-borde text-sm">
                <Linea texto={`Gastos comunes cobrados (${cuenta.ingresos.pagos_recibidos} ${cuenta.ingresos.pagos_recibidos === 1 ? 'pago' : 'pagos'})`} monto={cuenta.ingresos.gastos_comunes} />
                <Linea texto="Intereses por mora cobrados" nota="Van al fondo común de reserva (art. 39)" monto={cuenta.ingresos.intereses_mora} />
                {Object.entries(cuenta.ingresos_por_categoria || {}).map(([cat, monto]) => (
                  <Linea key={cat} texto={CATEGORIAS_INGRESO[cat] || cat} monto={monto} />
                ))}
              </ul>
              <p className="mt-2 text-xs text-tinta-tenue">
                Los gastos comunes salen de los cobros marcados como pagados con fecha de pago en este mes (cuotas de hasta un año atrás).
              </p>
            </section>
            <section className="tarjeta p-4">
              <h3 className="font-semibold text-tinta-fuerte">Egresos por categoría</h3>
              {Object.keys(cuenta.egresos_por_categoria || {}).length === 0 ? (
                <p className="mt-2 text-sm text-tinta-suave">Sin egresos anotados.</p>
              ) : (
                <ul className="mt-2 divide-y divide-borde text-sm">
                  {Object.keys(CATEGORIAS_EGRESO).filter((c) => cuenta.egresos_por_categoria[c]).map((cat) => (
                    <Linea key={cat} texto={CATEGORIAS_EGRESO[cat]} monto={cuenta.egresos_por_categoria[cat]} />
                  ))}
                </ul>
              )}
              {cuenta.egresos_sin_documento > 0 && (
                <p className="mt-2 text-xs font-medium text-amber-800">
                  {cuenta.egresos_sin_documento} {cuenta.egresos_sin_documento === 1 ? 'egreso no tiene' : 'egresos no tienen'} documento de respaldo. La ley pide una cuenta documentada.
                </p>
              )}
            </section>
          </div>

          {rendicion?.nota_administracion && (
            <p className="rounded-2xl bg-gray-50 p-3 text-sm text-tinta"><span className="font-medium">Nota de la administración: </span>{rendicion.nota_administracion}</p>
          )}

          <div className="flex flex-wrap gap-2">
            {esAdministracion && editable && (
              <>
                <Boton onClick={() => setEditando({})}><Plus size={15} /> Anotar movimiento</Boton>
                {porImportar.length > 0 && (
                  <Boton variante="secundario" onClick={importar}><Import size={15} /> Importar {porImportar.length} de reportes cerrados</Boton>
                )}
                <Boton variante="secundario" onClick={() => setEnviando(true)} disabled={!calculo}>
                  <Send size={15} /> {rendicion ? 'Reenviar al comité' : 'Enviar al comité'}
                </Boton>
              </>
            )}
            {esComite && rendicion?.estado === ESTADO_RENDICION.ENVIADA && (
              <>
                <Boton onClick={() => setDecidiendo('aprobar')}><CheckCircle2 size={15} /> Aprobar la cuenta</Boton>
                <Boton variante="secundario" onClick={() => setDecidiendo('observar')}><AlertTriangle size={15} /> Observar</Boton>
              </>
            )}
            {(movimientos || []).length > 0 && (
              <Boton variante="secundario" onClick={exportar}><Download size={15} /> Descargar planilla</Boton>
            )}
          </div>

          <section className="tarjeta overflow-hidden">
            <h3 className="border-b border-borde px-4 py-3 font-semibold text-tinta-fuerte">Detalle del mes</h3>
            {(movimientos || []).length === 0 ? (
              <p className="px-4 py-6 text-sm text-tinta-suave">
                {esAdministracion ? 'Anota aquí cada pago del mes (sueldos, imposiciones, luz, mantenciones) con su boleta o factura.' : 'La administración todavía no anota movimientos este mes.'}
              </p>
            ) : (
              <ul className="divide-y divide-borde">
                {movimientos.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-medium text-tinta-fuerte">{m.concepto}</p>
                      <p className="text-xs text-tinta-suave">
                        {formatearFechaISO(m.fecha)} · {etiquetaCategoria(m.tipo, m.categoria)}
                        {m.proveedor ? ` · ${m.proveedor}` : ''}
                        {' · '}
                        <span className={m.documento_tipo === 'sin_documento' && m.tipo === TIPO_MOVIMIENTO.EGRESO ? 'font-medium text-amber-800' : ''}>
                          {TIPOS_DOCUMENTO[m.documento_tipo]}{m.documento_numero ? ` N° ${m.documento_numero}` : ''}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className={`mr-2 font-semibold tabular-nums ${m.tipo === TIPO_MOVIMIENTO.INGRESO ? 'text-green-700' : 'text-tinta-fuerte'}`}>
                        {m.tipo === TIPO_MOVIMIENTO.INGRESO ? '+' : '−'}{formatearMonto(m.monto)}
                      </span>
                      {m.respaldo_url && (
                        <a href={m.respaldo_url} target="_blank" rel="noopener noreferrer" aria-label="Ver respaldo" className="flex h-9 w-9 items-center justify-center rounded-lg text-primary hover:bg-primary/5"><FileText size={16} /></a>
                      )}
                      {esAdministracion && editable && (
                        <>
                          <button type="button" aria-label="Corregir" onClick={() => setEditando(m)} className="flex h-9 w-9 items-center justify-center rounded-lg text-tinta-suave hover:bg-tinta-fuerte/5"><Pencil size={15} /></button>
                          <button type="button" aria-label="Borrar" onClick={() => borrar(m)} className="flex h-9 w-9 items-center justify-center rounded-lg text-red-700 hover:bg-red-50"><Trash2 size={15} /></button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <p className="text-xs text-tinta-tenue">
        La Ley 21.442 (art. 21) obliga a la administración a rendir cuenta documentada al comité todos los meses: ingresos,
        gastos (incluidos sueldos e imposiciones) y saldo de caja, con las cartolas del banco y el respaldo de los seguros.
        Esta pantalla lleva la cuenta y la aprobación; las cartolas se adjuntan como respaldo de cada movimiento o se entregan aparte.
      </p>

      {editando && (
        <ModalMovimiento
          condominioId={condominio.id}
          periodo={periodo}
          movimiento={editando.id ? editando : null}
          onCerrar={() => setEditando(null)}
          onListo={(texto) => { setEditando(null); setAviso(texto) }}
        />
      )}
      {enviando && calculo && (
        <ModalEnviar
          condominioId={condominio.id}
          calculo={calculo}
          rendicion={rendicion}
          saldoSugerido={saldoSugerido}
          onCerrar={() => setEnviando(false)}
          onListo={() => { setEnviando(false); setRecarga((n) => n + 1); setAviso('La cuenta quedó enviada al comité. El mes queda congelado hasta que decida.') }}
        />
      )}
      {decidiendo && rendicion && (
        <ModalDecision
          rendicion={rendicion}
          aprobar={decidiendo === 'aprobar'}
          onCerrar={() => setDecidiendo(null)}
          onListo={(texto) => { setDecidiendo(null); setAviso(texto) }}
        />
      )}
    </div>
  )
}

function Cifra({ titulo, valor, nota, destacado = false }) {
  return (
    <div className="tarjeta p-4">
      <p className="text-xs text-tinta-suave">{titulo}</p>
      <p className={`mt-1 text-xl font-bold tabular-nums ${destacado ? 'text-red-700' : 'text-tinta-fuerte'}`}>{valor}</p>
      {nota && <p className="text-[11px] text-tinta-tenue">{nota}</p>}
    </div>
  )
}

function Linea({ texto, nota, monto }) {
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <span className="text-tinta">
        {texto}
        {nota && <span className="block text-xs text-tinta-tenue">{nota}</span>}
      </span>
      <span className="shrink-0 font-medium tabular-nums text-tinta-fuerte">{formatearMonto(monto)}</span>
    </li>
  )
}

function ModalMovimiento({ condominioId, periodo, movimiento, onCerrar, onListo }) {
  const hoy = hoyISO()
  const [form, setForm] = useState(() => ({
    tipo: movimiento?.tipo || TIPO_MOVIMIENTO.EGRESO,
    categoria: movimiento?.categoria || 'consumos',
    concepto: movimiento?.concepto || '',
    proveedor: movimiento?.proveedor || '',
    monto: movimiento ? String(movimiento.monto) : '',
    fecha: movimiento?.fecha || (hoy.startsWith(periodo) ? hoy : `${periodo}-01`),
    documento_tipo: movimiento?.documento_tipo || 'boleta',
    documento_numero: movimiento?.documento_numero || '',
  }))
  const [archivo, setArchivo] = useState(null)
  const [error, setError] = useState(null)
  const categorias = form.tipo === TIPO_MOVIMIENTO.INGRESO ? CATEGORIAS_INGRESO : CATEGORIAS_EGRESO
  const cambiar = (campoNombre) => (e) => setForm((f) => ({ ...f, [campoNombre]: e.target.value }))

  function cambiarTipo(tipo) {
    setForm((f) => ({ ...f, tipo, categoria: tipo === TIPO_MOVIMIENTO.INGRESO ? 'uso_espacios' : 'consumos' }))
  }

  async function guardar() {
    setError(null)
    const { datos, error: problema } = validarMovimiento(form, periodo)
    if (problema) return setError(problema)
    try {
      await guardarMovimiento(condominioId, datos, { id: movimiento?.id || null, archivo })
      onListo(movimiento ? 'Quedó corregido.' : 'Quedó anotado.')
    } catch {
      setError('No se pudo guardar. Revisa tu conexión; si el mes ya se envió al comité, está congelado.')
    }
  }

  return (
    <Modal titulo={movimiento ? 'Corregir movimiento' : 'Anotar movimiento'} subtitulo={etiquetaPeriodo(periodo)} onCerrar={onCerrar}>
      <div className="flex flex-col gap-3">
        {!movimiento?.solicitud_id && (
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo">
            {[[TIPO_MOVIMIENTO.EGRESO, 'Egreso (pago)'], [TIPO_MOVIMIENTO.INGRESO, 'Otro ingreso']].map(([valor, texto]) => (
              <button key={valor} type="button" role="radio" aria-checked={form.tipo === valor} onClick={() => cambiarTipo(valor)}
                className={`min-h-[44px] rounded-2xl text-sm font-medium ring-1 ${form.tipo === valor ? 'bg-primary text-white ring-primary' : 'bg-white text-tinta ring-borde'}`}>
                {texto}
              </button>
            ))}
          </div>
        )}
        <Campo id="mov-categoria" etiqueta="Categoría">
          <select id="mov-categoria" value={form.categoria} onChange={cambiar('categoria')} className={campo}>
            {Object.entries(categorias).map(([id, texto]) => <option key={id} value={id}>{texto}</option>)}
          </select>
        </Campo>
        <Campo id="mov-concepto" etiqueta="Concepto">
          <input id="mov-concepto" maxLength={CONCEPTO_MAXIMO} value={form.concepto} onChange={cambiar('concepto')} placeholder="Por ejemplo: luz de espacios comunes, noviembre" className={campo} />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo id="mov-monto" etiqueta="Monto">
            <input id="mov-monto" inputMode="numeric" value={form.monto} onChange={cambiar('monto')} placeholder="185.000" className={campo} />
          </Campo>
          <Campo id="mov-fecha" etiqueta="Fecha">
            <input id="mov-fecha" type="date" min={`${periodo}-01`} max={`${periodo}-31`} value={form.fecha} onChange={cambiar('fecha')} className={campo} />
          </Campo>
        </div>
        <Campo id="mov-proveedor" etiqueta={form.tipo === TIPO_MOVIMIENTO.INGRESO ? 'De quién (opcional)' : 'Proveedor (opcional)'}>
          <input id="mov-proveedor" maxLength={80} value={form.proveedor} onChange={cambiar('proveedor')} className={campo} />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo id="mov-doc" etiqueta="Documento">
            <select id="mov-doc" value={form.documento_tipo} onChange={cambiar('documento_tipo')} className={campo}>
              {Object.entries(TIPOS_DOCUMENTO).map(([id, texto]) => <option key={id} value={id}>{texto}</option>)}
            </select>
          </Campo>
          {form.documento_tipo !== 'sin_documento' && (
            <Campo id="mov-docnum" etiqueta="N° (opcional)">
              <input id="mov-docnum" maxLength={40} value={form.documento_numero} onChange={cambiar('documento_numero')} className={campo} />
            </Campo>
          )}
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-2xl border border-dashed border-gray-300 px-3 text-sm text-tinta hover:border-primary">
          <Paperclip size={15} />
          {archivo ? archivo.name : movimiento?.respaldo_url ? 'Cambiar la foto o PDF del respaldo' : 'Adjuntar foto o PDF del respaldo (opcional)'}
          <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => setArchivo(e.target.files?.[0] || null)} />
        </label>
        <p className="text-xs text-tinta-tenue">No escribas datos personales del personal (RUT, salud): basta el concepto y el documento.</p>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div className="flex gap-3 pt-1">
          <Boton variante="secundario" onClick={onCerrar}>Cancelar</Boton>
          <Boton className="flex-1" onClick={guardar} textoCargando="Guardando…">Guardar</Boton>
        </div>
      </div>
    </Modal>
  )
}

function ModalEnviar({ condominioId, calculo, rendicion, saldoSugerido, onCerrar, onListo }) {
  const fijo = saldoSugerido !== null && !rendicion
  const [saldo, setSaldo] = useState(String(rendicion?.saldo_inicial ?? saldoSugerido ?? ''))
  const [nota, setNota] = useState(rendicion?.nota_administracion || '')
  const [error, setError] = useState(null)
  const saldoLeido = leerSaldo(saldo)
  const foto = saldoLeido === null ? null : armarRendicionConSaldo(calculo, saldoLeido)

  async function enviar() {
    setError(null)
    if (!foto) return setError('El saldo inicial no es válido. Usa el saldo de la cartola al cierre del mes anterior.')
    try {
      await enviarRendicion(condominioId, foto, { nota, anterior: rendicion })
      onListo()
    } catch {
      setError('No se pudo enviar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  return (
    <Modal titulo={rendicion ? 'Reenviar la cuenta al comité' : 'Enviar la cuenta al comité'} subtitulo={etiquetaPeriodo(calculo.periodo)} onCerrar={onCerrar}>
      <div className="flex flex-col gap-3">
        <Campo id="env-saldo" etiqueta="Saldo inicial de caja">
          <input id="env-saldo" inputMode="numeric" value={saldo} onChange={(e) => setSaldo(e.target.value)} disabled={fijo} className={campo} />
        </Campo>
        <p className="text-xs text-tinta-tenue">
          {fijo ? 'Es el saldo final de la cuenta aprobada del mes anterior.' : 'El saldo de la cuenta bancaria del edificio al cierre del mes anterior (según la cartola).'}
        </p>
        {foto && (
          <ul className="divide-y divide-borde rounded-2xl bg-gray-50 px-3 text-sm">
            <Linea texto="Ingresos" monto={foto.ingresos.total} />
            <Linea texto="Egresos" monto={foto.egresos_total} />
            <Linea texto="Saldo de caja al cierre" monto={foto.saldo_final} />
          </ul>
        )}
        {calculo.egresos_sin_documento > 0 && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {calculo.egresos_sin_documento} {calculo.egresos_sin_documento === 1 ? 'egreso va' : 'egresos van'} sin documento. El comité podría observarlos.
          </p>
        )}
        <Campo id="env-nota" etiqueta="Nota para el comité (opcional)">
          <textarea id="env-nota" rows={3} maxLength={NOTA_RENDICION_MAXIMA} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Por ejemplo: la cartola de diciembre y la póliza van por correo." className={campo} />
        </Campo>
        <p className="text-xs text-tinta-tenue">Al enviarla, los movimientos del mes quedan congelados hasta que el comité apruebe u observe.</p>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div className="flex gap-3 pt-1">
          <Boton variante="secundario" onClick={onCerrar}>Cancelar</Boton>
          <Boton className="flex-1" onClick={enviar} disabled={!foto} textoCargando="Enviando…"><Send size={15} /> Enviar</Boton>
        </div>
      </div>
    </Modal>
  )
}

function armarRendicionConSaldo(calculo, saldoInicial) {
  return { ...calculo, saldo_inicial: saldoInicial, saldo_final: saldoInicial + calculo.ingresos.total - calculo.egresos_total }
}

function ModalDecision({ rendicion, aprobar, onCerrar, onListo }) {
  const [nota, setNota] = useState('')
  const [error, setError] = useState(null)

  async function decidir() {
    setError(null)
    try {
      await decidirRendicion(rendicion.id, { aprobar, nota })
      onListo(aprobar ? 'La cuenta quedó aprobada por el comité.' : 'La cuenta quedó observada. La administración ya puede corregir y reenviar.')
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  return (
    <Modal titulo={aprobar ? 'Aprobar la cuenta del mes' : 'Observar la cuenta del mes'} subtitulo={etiquetaPeriodo(rendicion.periodo)} onCerrar={onCerrar}>
      <div className="flex flex-col gap-3">
        <ul className="divide-y divide-borde rounded-2xl bg-gray-50 px-3 text-sm">
          <Linea texto="Ingresos" monto={rendicion.ingresos.total} />
          <Linea texto="Egresos" monto={rendicion.egresos_total} />
          <Linea texto="Saldo de caja al cierre" monto={rendicion.saldo_final} />
        </ul>
        <Campo id="dec-nota" etiqueta={aprobar ? 'Comentario (opcional)' : 'Qué hay que corregir'}>
          <textarea id="dec-nota" rows={4} maxLength={NOTA_RENDICION_MAXIMA} value={nota} onChange={(e) => setNota(e.target.value)}
            placeholder={aprobar ? 'Por ejemplo: revisada con la cartola.' : 'Por ejemplo: falta la boleta del gas y la cartola de diciembre.'} className={campo} />
        </Campo>
        <p className="text-xs text-tinta-tenue">
          {aprobar ? 'Una cuenta aprobada no se puede cambiar después. Queda registrado quién la aprobó y cuándo.' : 'La administración verá tu observación y podrá corregir y reenviar.'}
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
