import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, PiggyBank, Plus, ShieldCheck, Trash2, XCircle } from 'lucide-react'
import { obtenerCobrosDePeriodos } from '../../services/gastosComunesService'
import { suscribirAsambleas } from '../../services/asambleasService'
import {
  anotarMovimientoFondo, borrarMovimientoFondo, decidirUsoFondo, guardarConfigFondo,
  suscribirConfigFondo, suscribirMovimientosFondo,
} from '../../services/finanzasService'
import { etiquetaPeriodo, formatearFechaISO, formatearMonto, hoyISO, leerMonto, periodoDe } from '../../utils/gastosComunes'
import { ingresosPorGastosComunes, periodosParaIngresos } from '../../utils/finanzas'
import {
  CLASES_USO, CONCEPTO_FONDO_MAXIMO, ESTADO_USO, RECARGO_MINIMO_LEGAL, TIPOS_INGRESO_FONDO, acuerdosAprobados,
  alertasFondo, aporteSugerido, leerConfigFondo, leerPorcentaje, movimientoDelMes, saldoFondo, validarMovimientoFondo,
  yaRegistrado,
} from '../../utils/fondoReserva'
import Boton from '../common/Boton'
import Modal from '../common/Modal'
import Spinner from '../common/Spinner'

// Fondo común de reserva (Ley 21.442 art. 39): saldo, aportes del mes y usos. La administración
// anota y pide; el comité autoriza los usos. La base legal está en utils/fondoReserva.js.

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const COLOR_USO = {
  [ESTADO_USO.POR_AUTORIZAR]: 'bg-amber-50 text-amber-800 ring-amber-200',
  [ESTADO_USO.AUTORIZADO]: 'bg-green-50 text-green-800 ring-green-200',
  [ESTADO_USO.RECHAZADO]: 'bg-gray-100 text-tinta-suave ring-borde',
}

const pct = (n) => `${String(n).replace('.', ',')}%`

export default function FondoReserva({ condominio, esAdministracion, esComite }) {
  const [configDoc, setConfigDoc] = useState(undefined)
  const [movimientos, setMovimientos] = useState(null)
  const [asambleas, setAsambleas] = useState([])
  const [cobros, setCobros] = useState([])
  const [nuevo, setNuevo] = useState(null) // 'ingreso' | 'uso' | { tipo, monto, concepto } (sugerido)
  const [decidiendo, setDecidiendo] = useState(null) // { uso, autorizar }
  const [editandoConfig, setEditandoConfig] = useState(false)
  const [aviso, setAviso] = useState(null)
  const [error, setError] = useState(null)
  const periodo = periodoDe(new Date())

  useEffect(() => {
    const fallo = () => setError('No pudimos leer todos los datos del fondo. Revisa tu conexión.')
    const quitar = [
      suscribirConfigFondo(condominio.id, setConfigDoc, fallo),
      suscribirMovimientosFondo(condominio.id, setMovimientos, fallo),
      suscribirAsambleas(condominio.id, setAsambleas, fallo),
    ]
    return () => quitar.forEach((q) => q())
  }, [condominio.id])

  useEffect(() => {
    if (!esAdministracion) return undefined
    let vigente = true
    obtenerCobrosDePeriodos(condominio.id, periodosParaIngresos(periodo)).then((l) => vigente && setCobros(l)).catch(() => {})
    return () => { vigente = false }
  }, [condominio.id, periodo, esAdministracion])

  const config = useMemo(() => leerConfigFondo(configDoc), [configDoc])
  const saldo = useMemo(() => saldoFondo(config, movimientos), [config, movimientos])
  const delMes = useMemo(() => movimientoDelMes(movimientos, periodo), [movimientos, periodo])
  const alertas = configDoc === undefined ? [] : alertasFondo(config)
  const acuerdos = useMemo(() => acuerdosAprobados(asambleas), [asambleas])
  const porAutorizar = (movimientos || []).filter((m) => m.tipo === 'uso' && m.estado === ESTADO_USO.POR_AUTORIZAR)

  // Propuestas del mes para la administración: el aporte del recargo y los intereses cobrados.
  const sugerencias = useMemo(() => {
    if (!esAdministracion || !config || !movimientos) return []
    const lista = []
    const aporte = aporteSugerido({ cobros, periodo, porcentaje: config.porcentajeRecargo })
    if (aporte.monto > 0 && !yaRegistrado(movimientos, 'recargo', periodo)) {
      lista.push({ tipo: 'recargo', monto: aporte.monto, concepto: `Recargo ${pct(config.porcentajeRecargo)} · ${etiquetaPeriodo(periodo)}`, explica: `${pct(config.porcentajeRecargo)} sobre ${formatearMonto(aporte.base)} de gasto común emitido` })
    }
    const intereses = ingresosPorGastosComunes(cobros, periodo).intereses
    if (intereses > 0 && !yaRegistrado(movimientos, 'multas_intereses', periodo)) {
      lista.push({ tipo: 'multas_intereses', monto: intereses, concepto: `Intereses por mora cobrados · ${etiquetaPeriodo(periodo)}`, explica: 'Intereses que venían en los cobros pagados este mes' })
    }
    return lista
  }, [esAdministracion, config, movimientos, cobros, periodo])

  async function borrar(m) {
    if (!window.confirm(`¿Borrar «${m.concepto}» por ${formatearMonto(m.monto)}?`)) return
    try {
      await borrarMovimientoFondo(m.id)
    } catch {
      setError('No se pudo borrar. Un ingreso solo se borra dentro de las 24 horas, y un uso decidido nunca.')
    }
  }

  if (configDoc === undefined || movimientos === null) {
    return <div className="flex justify-center py-10"><Spinner /></div>
  }

  return (
    <div className="flex flex-col gap-5">
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {aviso && <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">{aviso}</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Cifra titulo="Saldo del fondo" valor={formatearMonto(saldo.saldo)} />
        <Cifra titulo="Reservado al personal" valor={formatearMonto(saldo.reservadoPersonal)} nota={config ? `${pct(config.porcentajePersonal)} del fondo` : 'Sin definir'} />
        <Cifra titulo="Disponible" valor={formatearMonto(saldo.disponible)} nota="Sin tocar la reserva del personal" />
        <Cifra titulo={`Este mes (${etiquetaPeriodo(periodo)})`} valor={`+${formatearMonto(delMes.aportes)}`} nota={delMes.usos ? `Usos: ${formatearMonto(delMes.usos)}` : 'Sin usos'} />
      </div>

      {alertas.map((a) => (
        <p key={a} className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {a}
        </p>
      ))}

      <section className="tarjeta p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <PiggyBank size={18} className="mt-0.5 shrink-0 text-primary" />
            <div>
              <h3 className="font-semibold text-tinta-fuerte">Cómo se forma</h3>
              <p className="text-sm text-tinta-suave">
                {config
                  ? `Recargo de ${pct(config.porcentajeRecargo)} sobre el gasto común. Parte con ${formatearMonto(config.saldoInicial)} al ${formatearFechaISO(config.saldoInicialFecha)}.`
                  : 'Todavía no se configura.'}
              </p>
            </div>
          </div>
          {esAdministracion && !editandoConfig && (
            <Boton variante="secundario" onClick={() => setEditandoConfig(true)}>{config ? 'Cambiar' : 'Configurar'}</Boton>
          )}
        </div>
        {editandoConfig && (
          <ConfigFondo condominioId={condominio.id} config={config} onCerrar={() => setEditandoConfig(false)} />
        )}
      </section>

      {sugerencias.length > 0 && (
        <section className="tarjeta p-4">
          <h3 className="font-semibold text-tinta-fuerte">Por registrar este mes</h3>
          <ul className="mt-2 divide-y divide-borde">
            {sugerencias.map((s) => (
              <li key={s.tipo} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="text-sm font-medium text-tinta">{TIPOS_INGRESO_FONDO[s.tipo]}: {formatearMonto(s.monto)}</p>
                  <p className="text-xs text-tinta-tenue">{s.explica}</p>
                </div>
                <Boton variante="secundario" onClick={() => setNuevo(s)}>Revisar y registrar</Boton>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        {esAdministracion && (
          <>
            <Boton onClick={() => setNuevo('ingreso')}><Plus size={15} /> Anotar ingreso</Boton>
            <Boton variante="secundario" onClick={() => setNuevo('uso')}>Pedir uso del fondo</Boton>
          </>
        )}
      </div>

      {porAutorizar.length > 0 && (
        <section className="tarjeta p-4 ring-2 ring-amber-200">
          <h3 className="font-semibold text-tinta-fuerte">Usos por autorizar</h3>
          <ul className="mt-2 divide-y divide-borde">
            {porAutorizar.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-tinta-fuerte">{u.concepto}</p>
                  <p className="text-xs text-tinta-suave">{formatearFechaISO(u.fecha)} · {CLASES_USO[u.clase]?.texto}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold tabular-nums">{formatearMonto(u.monto)}</span>
                  {esComite && (
                    <>
                      <Boton onClick={() => setDecidiendo({ uso: u, autorizar: true })}><CheckCircle2 size={15} /> Autorizar</Boton>
                      <Boton variante="secundario" onClick={() => setDecidiendo({ uso: u, autorizar: false })}><XCircle size={15} /> Rechazar</Boton>
                    </>
                  )}
                  {esAdministracion && (
                    <button type="button" aria-label="Retirar el pedido" onClick={() => borrar(u)} className="flex h-9 w-9 items-center justify-center rounded-lg text-red-700 hover:bg-red-50"><Trash2 size={15} /></button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {esAdministracion && <p className="mt-2 text-xs text-tinta-tenue">El comité es quien autoriza los usos del fondo (art. 39).</p>}
        </section>
      )}

      <section className="tarjeta overflow-hidden">
        <h3 className="border-b border-borde px-4 py-3 font-semibold text-tinta-fuerte">Movimientos del fondo</h3>
        {movimientos.length === 0 ? (
          <p className="px-4 py-6 text-sm text-tinta-suave">Sin movimientos todavía.</p>
        ) : (
          <ul className="divide-y divide-borde">
            {movimientos.filter((m) => !(m.tipo === 'uso' && m.estado === ESTADO_USO.POR_AUTORIZAR)).map((m) => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-tinta-fuerte">{m.concepto}</p>
                  <p className="text-xs text-tinta-suave">
                    {formatearFechaISO(m.fecha)} · {m.tipo === 'uso' ? CLASES_USO[m.clase]?.texto : TIPOS_INGRESO_FONDO[m.tipo]}
                    {m.clase === 'mantencion_ordinaria' && ' · acuerdo de asamblea'}
                  </p>
                  {m.autorizacion?.nota && <p className="mt-1 text-xs text-tinta">Comité: {m.autorizacion.nota}</p>}
                </div>
                <div className="flex items-center gap-2">
                  {m.tipo === 'uso' && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${COLOR_USO[m.estado]}`}>{m.estado}</span>}
                  <span className={`font-semibold tabular-nums ${m.tipo === 'uso' ? (m.estado === ESTADO_USO.AUTORIZADO ? 'text-tinta-fuerte' : 'text-tinta-tenue line-through') : 'text-green-700'}`}>
                    {m.tipo === 'uso' ? '−' : '+'}{formatearMonto(m.monto)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="flex items-start gap-2 text-xs text-tinta-tenue">
        <ShieldCheck size={14} className="mt-0.5 shrink-0" />
        Ley 21.442, art. 39: el fondo cubre gastos extraordinarios, urgentes o imprevistos y su uso lo autoriza el comité.
        Para mantención o reparación ordinaria hace falta un acuerdo de la asamblea por mayoría absoluta de los derechos, sin tocar
        la parte del personal. Se forma con un recargo de al menos {RECARGO_MINIMO_LEGAL}% del gasto común mensual, las multas e
        intereses y los aportes por uso exclusivo de bienes comunes (art. 28). Es una guía, no asesoría legal.
      </p>

      {nuevo && (
        <ModalMovimientoFondo
          condominioId={condominio.id}
          inicial={nuevo}
          saldo={saldo}
          acuerdos={acuerdos}
          onCerrar={() => setNuevo(null)}
          onListo={(texto) => { setNuevo(null); setAviso(texto) }}
        />
      )}
      {decidiendo && (
        <ModalDecisionUso
          {...decidiendo}
          onCerrar={() => setDecidiendo(null)}
          onListo={(texto) => { setDecidiendo(null); setAviso(texto) }}
        />
      )}
    </div>
  )
}

function Cifra({ titulo, valor, nota }) {
  return (
    <div className="tarjeta p-4">
      <p className="text-xs text-tinta-suave">{titulo}</p>
      <p className="mt-1 text-xl font-bold tabular-nums text-tinta-fuerte">{valor}</p>
      {nota && <p className="text-[11px] text-tinta-tenue">{nota}</p>}
    </div>
  )
}

function ConfigFondo({ condominioId, config, onCerrar }) {
  const [recargo, setRecargo] = useState(config ? String(config.porcentajeRecargo).replace('.', ',') : String(RECARGO_MINIMO_LEGAL))
  const [personal, setPersonal] = useState(config ? String(config.porcentajePersonal).replace('.', ',') : '')
  const [saldo, setSaldo] = useState(config ? String(config.saldoInicial) : '')
  const [fecha, setFecha] = useState(config?.saldoInicialFecha || hoyISO())
  const [error, setError] = useState(null)

  async function guardar() {
    setError(null)
    const r = leerPorcentaje(recargo)
    const p = personal.trim() === '' ? 0 : leerPorcentaje(personal)
    const s = saldo.trim() === '' || saldo.trim() === '0' ? 0 : leerMonto(saldo)
    if (r === null) return setError('El recargo es un porcentaje entre 0 y 100, por ejemplo 5.')
    if (p === null) return setError('La reserva del personal es un porcentaje entre 0 y 100.')
    if (s === null) return setError('El saldo de partida no es válido.')
    try {
      await guardarConfigFondo(condominioId, { porcentajeRecargo: r, porcentajePersonal: p, saldoInicial: s, saldoInicialFecha: fecha })
      onCerrar()
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-3 border-t border-borde pt-4">
      <div className="grid grid-cols-2 gap-3">
        <Campo id="fondo-recargo" etiqueta="Recargo sobre el gasto común (%)">
          <input id="fondo-recargo" inputMode="decimal" value={recargo} onChange={(e) => setRecargo(e.target.value)} className={campo} />
        </Campo>
        <Campo id="fondo-personal" etiqueta="Reserva para el personal (% del fondo)">
          <input id="fondo-personal" inputMode="decimal" value={personal} onChange={(e) => setPersonal(e.target.value)} placeholder="Lo fija la asamblea" className={campo} />
        </Campo>
        <Campo id="fondo-saldo" etiqueta="Saldo de partida">
          <input id="fondo-saldo" inputMode="numeric" value={saldo} onChange={(e) => setSaldo(e.target.value)} placeholder="Según la cartola" className={campo} />
        </Campo>
        <Campo id="fondo-fecha" etiqueta="Al día">
          <input id="fondo-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={campo} />
        </Campo>
      </div>
      <p className="text-xs text-tinta-tenue">
        Usa el recargo de tu reglamento de copropiedad o el que fijó la asamblea extraordinaria. El saldo de partida es lo que
        tiene el fondo el día que empiezas a llevarlo aquí; desde ahí se suman y restan los movimientos.
      </p>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <div className="flex gap-3">
        <Boton variante="secundario" onClick={onCerrar}>Cancelar</Boton>
        <Boton onClick={guardar} textoCargando="Guardando…">Guardar</Boton>
      </div>
    </div>
  )
}

function ModalMovimientoFondo({ condominioId, inicial, saldo, acuerdos, onCerrar, onListo }) {
  const esUso = inicial === 'uso'
  const sugerido = typeof inicial === 'object' ? inicial : null
  const [form, setForm] = useState({
    tipo: esUso ? 'uso' : sugerido?.tipo || 'recargo',
    clase: 'extraordinario',
    concepto: sugerido?.concepto || '',
    monto: sugerido ? String(sugerido.monto) : '',
    fecha: hoyISO(),
  })
  const [acuerdo, setAcuerdo] = useState('')
  const [error, setError] = useState(null)
  const cambiar = (n) => (e) => setForm((f) => ({ ...f, [n]: e.target.value }))
  const asambleaAprobada = acuerdos.find((a) => `${a.asambleaId}|${a.materiaId}` === acuerdo) || null

  async function guardar() {
    setError(null)
    const { datos, error: problema } = validarMovimientoFondo(form, { saldo, asambleaAprobada })
    if (problema) return setError(problema)
    try {
      await anotarMovimientoFondo(condominioId, datos)
      onListo(datos.estado === ESTADO_USO.POR_AUTORIZAR ? 'Quedó pedido. El comité lo verá en «Usos por autorizar».' : 'Quedó registrado en el fondo.')
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  return (
    <Modal titulo={esUso ? 'Pedir uso del fondo' : 'Anotar ingreso al fondo'} onCerrar={onCerrar}>
      <div className="flex flex-col gap-3">
        {esUso ? (
          <Campo id="fondo-clase" etiqueta="Para qué">
            <select id="fondo-clase" value={form.clase} onChange={cambiar('clase')} className={campo}>
              {Object.entries(CLASES_USO).map(([id, c]) => <option key={id} value={id}>{c.texto}</option>)}
            </select>
          </Campo>
        ) : (
          <Campo id="fondo-tipo" etiqueta="Tipo de ingreso">
            <select id="fondo-tipo" value={form.tipo} onChange={cambiar('tipo')} className={campo}>
              {Object.entries(TIPOS_INGRESO_FONDO).map(([id, t]) => <option key={id} value={id}>{t}</option>)}
            </select>
          </Campo>
        )}
        {esUso && form.clase === 'mantencion_ordinaria' && (
          <Campo id="fondo-acuerdo" etiqueta="Acuerdo de la asamblea que lo autoriza">
            {acuerdos.length === 0 ? (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">No hay materias aprobadas en asambleas cerradas. Ese acuerdo se toma en Asambleas.</p>
            ) : (
              <select id="fondo-acuerdo" value={acuerdo} onChange={(e) => setAcuerdo(e.target.value)} className={campo}>
                <option value="">Elige el acuerdo</option>
                {acuerdos.map((a) => <option key={`${a.asambleaId}|${a.materiaId}`} value={`${a.asambleaId}|${a.materiaId}`}>{a.texto}</option>)}
              </select>
            )}
          </Campo>
        )}
        <Campo id="fondo-concepto" etiqueta="Concepto">
          <input id="fondo-concepto" maxLength={CONCEPTO_FONDO_MAXIMO} value={form.concepto} onChange={cambiar('concepto')} placeholder={esUso ? 'Por ejemplo: cambio de bomba de agua quemada' : ''} className={campo} />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo id="fondo-monto" etiqueta="Monto">
            <input id="fondo-monto" inputMode="numeric" value={form.monto} onChange={cambiar('monto')} className={campo} />
          </Campo>
          <Campo id="fondo-fecha-mov" etiqueta="Fecha">
            <input id="fondo-fecha-mov" type="date" value={form.fecha} onChange={cambiar('fecha')} className={campo} />
          </Campo>
        </div>
        {esUso && (
          <p className="text-xs text-tinta-tenue">
            {form.clase === 'mantencion_ordinaria'
              ? `Queda autorizado por el acuerdo de la asamblea. Disponible sin tocar la reserva del personal: ${formatearMonto(saldo.disponible)}.`
              : 'Queda por autorizar: el comité decide (art. 39). Hasta entonces no se descuenta del saldo.'}
          </p>
        )}
        {sugerido && <p className="text-xs text-tinta-tenue">Propuesta: {sugerido.explica}. Ajusta el monto si tu edificio ya incluye el recargo dentro del gasto común.</p>}
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div className="flex gap-3 pt-1">
          <Boton variante="secundario" onClick={onCerrar}>Cancelar</Boton>
          <Boton className="flex-1" onClick={guardar} textoCargando="Guardando…">{esUso ? 'Pedir' : 'Registrar'}</Boton>
        </div>
      </div>
    </Modal>
  )
}

function ModalDecisionUso({ uso, autorizar, onCerrar, onListo }) {
  const [nota, setNota] = useState('')
  const [error, setError] = useState(null)

  async function decidir() {
    setError(null)
    try {
      await decidirUsoFondo(uso.id, { autorizar, nota })
      onListo(autorizar ? 'El uso quedó autorizado y se descontó del fondo.' : 'El uso quedó rechazado.')
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  return (
    <Modal titulo={autorizar ? 'Autorizar uso del fondo' : 'Rechazar uso del fondo'} subtitulo={`${uso.concepto} · ${formatearMonto(uso.monto)}`} onCerrar={onCerrar}>
      <div className="flex flex-col gap-3">
        <Campo id="uso-nota" etiqueta={autorizar ? 'Comentario (opcional)' : 'Motivo'}>
          <textarea id="uso-nota" rows={3} maxLength={500} value={nota} onChange={(e) => setNota(e.target.value)} className={campo} />
        </Campo>
        <p className="text-xs text-tinta-tenue">Queda registrado quién decidió y cuándo. No se puede cambiar después.</p>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div className="flex gap-3 pt-1">
          <Boton variante="secundario" onClick={onCerrar}>Cancelar</Boton>
          <Boton className="flex-1" onClick={decidir} disabled={!autorizar && !nota.trim()} textoCargando="Guardando…">{autorizar ? 'Autorizar' : 'Rechazar'}</Boton>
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
