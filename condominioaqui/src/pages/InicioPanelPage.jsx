import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  FileDown,
  Loader2,
  ShieldCheck,
  Wallet,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCondominio } from '../hooks/useCondominio'
import { useAccionUnica } from '../hooks/useAccionUnica'
import { suscribirSolicitudes } from '../services/solicitudesService'
import { suscribirMantenciones } from '../services/mantencionesService'
import { suscribirCobrosDelPeriodo, suscribirCobrosPendientes } from '../services/gastosComunesService'
import { ESTADO_MANTENCION, planMantenciones, resumenCumplimiento, textoVencimiento } from '../utils/mantenciones'
import { etiquetaPeriodo, formatearMonto, hoyISO, periodoDe, resumenCobros } from '../utils/gastosComunes'
import { etiquetaCategoria } from '../utils/categorias'
import { lugarDeSolicitud } from '../utils/unidades'
import { generarReporteGerencial } from '../utils/reporteGerencial'
import { resumenAtencion } from '../utils/atencionHoy'
import LayoutPanel from '../components/layout/LayoutPanel'
import Spinner from '../components/common/Spinner'

// Inicio del panel del administrador: la respuesta a "¿qué tengo que hacer hoy?" en una sola
// pantalla, juntando las tres cosas que hoy vivían en páginas separadas — reportes, gastos
// comunes y cumplimiento de la Ley 21.442.
//
// No escribe nada: solo lee lo que ya leen las otras páginas (las mismas suscripciones) y
// manda a la sección donde se actúa. Cada indicador es un enlace.

// Cuántos ítems como máximo en "Para hoy". Más que eso deja de ser una lista de prioridades.
const MAX_PARA_HOY = 6

function saludo(fecha = new Date()) {
  const hora = fecha.getHours()
  if (hora < 12) return 'Buenos días'
  if (hora < 20) return 'Buenas tardes'
  return 'Buenas noches'
}

function Indicador({ to, icono: Icono, titulo, valor, detalle, tono = 'neutro' }) {
  const tonos = {
    neutro: 'bg-primary/10 text-primary',
    alerta: 'bg-amber-100 text-amber-700',
    critico: 'bg-red-100 text-red-700',
    bueno: 'bg-green-100 text-green-700',
  }
  return (
    <Link
      to={to}
      className="group flex flex-col rounded-2xl bg-white p-5 shadow-tarjeta ring-1 ring-borde transition hover:-translate-y-0.5 hover:shadow-flotante"
    >
      <div className="flex items-center justify-between">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tonos[tono]}`}>
          <Icono size={20} />
        </span>
        <ArrowRight size={18} className="text-tinta-tenue transition group-hover:translate-x-0.5 group-hover:text-primary" />
      </div>
      <p className="mt-4 text-sm font-medium text-tinta-suave">{titulo}</p>
      <p className="mt-0.5 text-3xl font-bold tabular-nums text-tinta-fuerte">{valor}</p>
      <p className="mt-1 text-sm text-tinta-suave">{detalle}</p>
    </Link>
  )
}

export default function InicioPanelPage() {
  const { perfil } = useAuth()
  const { condominio, cargando, noEncontrado } = useCondominio(perfil?.condominio_id)
  const [hoy] = useState(() => hoyISO())
  const [periodo] = useState(() => periodoDe())
  const [solicitudes, setSolicitudes] = useState(null)
  const [mantenciones, setMantenciones] = useState(null)
  const [cobros, setCobros] = useState(null)
  // Cobros sin pagar de CUALQUIER período: el del mes no alcanza para ver deuda vencida antigua.
  const [cobrosPendientes, setCobrosPendientes] = useState(null)

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirSolicitudes(setSolicitudes, null, condominio.id)
  }, [condominio?.id])

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirMantenciones(condominio.id, setMantenciones)
  }, [condominio?.id])

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirCobrosDelPeriodo(condominio.id, periodo, setCobros)
  }, [condominio?.id, periodo])

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirCobrosPendientes(condominio.id, setCobrosPendientes)
  }, [condominio?.id])

  const reportes = useMemo(() => {
    const lista = solicitudes || []
    const pendientes = lista.filter((s) => s.estado === 'Pendiente')
    const enCurso = lista.filter((s) => s.estado === 'En Proceso')
    const urgentes = [...pendientes, ...enCurso].filter((s) => s.nivel_gravedad === 'Alta')
    return { pendientes, enCurso, urgentes }
  }, [solicitudes])

  const plan = useMemo(() => planMantenciones(condominio || {}, mantenciones || {}), [condominio, mantenciones])
  const cumplimiento = useMemo(() => resumenCumplimiento(plan), [plan])
  const gastos = useMemo(() => resumenCobros(cobros || [], hoy), [cobros, hoy])
  const atencion = useMemo(() => {
    const items = resumenAtencion({ cobrosPendientes: cobrosPendientes || [], hoy })
    return Object.fromEntries(items.map((i) => [i.id, i]))
  }, [cobrosPendientes, hoy])

  const [descargarInforme, generando] = useAccionUnica(async () => {
    try {
      const deudaAnterior = (cobrosPendientes || [])
        .filter((c) => c.periodo < periodo)
        .reduce((suma, c) => suma + (Number(c.monto) || 0), 0)
      await generarReporteGerencial({
        solicitudes: solicitudes || [],
        condominio,
        generadoPor: perfil?.nombre,
        ...(cobros ? { gastos, periodo, deudaAnterior: cobrosPendientes ? deudaAnterior : null } : {}),
        ...(mantenciones ? { plan, cumplimiento } : {}),
      })
    } catch (error) {
      console.error('[InicioPanelPage] No se pudo generar el informe:', error)
    }
  })

  if (cargando) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if (noEncontrado || !condominio) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 text-center text-tinta-suave">
        Tu usuario no tiene un condominio asociado. Escríbenos para revisarlo.
      </div>
    )
  }

  const cargandoDatos = solicitudes === null || mantenciones === null || cobros === null || cobrosPendientes === null
  const sinRespaldo = cumplimiento[ESTADO_MANTENCION.VENCIDA] + cumplimiento[ESTADO_MANTENCION.SIN_REGISTRO]

  // "Para hoy": lo que tiene plazo o multa primero. Una obligación vencida puede costar una
  // multa; un comprobante sin revisar deja a un vecino sin saber si pagó; un reporte de gravedad
  // alta es algo roto que afecta a varias personas.
  const paraHoy = [
    ...plan
      .filter((o) => o.estado === ESTADO_MANTENCION.VENCIDA || o.estado === ESTADO_MANTENCION.SIN_REGISTRO)
      .map((o) => ({
        clave: `ley-${o.id}`,
        to: '/panel/cumplimiento',
        icono: AlertTriangle,
        tono: o.estado === ESTADO_MANTENCION.VENCIDA ? 'text-red-600' : 'text-tinta-suave',
        titulo: o.nombre,
        detalle: textoVencimiento(o),
      })),
    ...(atencion.comprobantes
      ? [{
          clave: 'comprobantes',
          to: '/panel/gastos-comunes',
          icono: Wallet,
          tono: 'text-blue-600',
          titulo: `${atencion.comprobantes.cantidad} comprobante${atencion.comprobantes.cantidad === 1 ? '' : 's'} de pago por revisar`,
          detalle: 'Confirma el pago o recházalo',
        }]
      : []),
    ...(atencion.vencidos
      ? [{
          clave: 'vencidos',
          to: '/panel/gastos-comunes',
          icono: Wallet,
          tono: 'text-red-600',
          titulo: `${atencion.vencidos.cantidad} ${atencion.vencidos.cantidad === 1 ? 'cobro vencido' : 'cobros vencidos'}`,
          detalle: `${formatearMonto(atencion.vencidos.monto)} sin cobrar`,
        }]
      : []),
    ...reportes.urgentes.map((s) => ({
      clave: `rep-${s.id}`,
      to: '/panel/administracion',
      icono: ClipboardList,
      tono: 'text-amber-600',
      titulo: etiquetaCategoria(s.categoria),
      detalle: `${s.estado === 'Pendiente' ? 'Sin equipo asignado' : 'En curso'} · ${lugarDeSolicitud(s)}`,
    })),
    ...plan
      .filter((o) => o.estado === ESTADO_MANTENCION.POR_VENCER)
      .map((o) => ({
        clave: `porvencer-${o.id}`,
        to: '/panel/cumplimiento',
        icono: Clock,
        tono: 'text-amber-600',
        titulo: o.nombre,
        detalle: textoVencimiento(o),
      })),
  ]
  const visibles = paraHoy.slice(0, MAX_PARA_HOY)
  const nombre = (perfil?.nombre || '').split(' ')[0]

  return (
    <LayoutPanel
      condominio={condominio}
      titulo={`${saludo()}${nombre ? `, ${nombre}` : ''}`}
      subtitulo={new Date().toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })}
      alertas={{
        reportes: reportes.pendientes.length,
        gastos: atencion.comprobantes?.cantidad || 0,
        cumplimiento: sinRespaldo,
      }}
      acciones={
        <button
          type="button"
          onClick={descargarInforme}
          disabled={generando || solicitudes === null}
          className="hidden items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-sm font-medium text-white shadow-tarjeta transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-60 md:flex"
        >
          {generando ? <Loader2 size={16} className="animate-spin" /> : <FileDown size={16} />}
          {generando ? 'Generando…' : 'Informe de gestión'}
        </button>
      }
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6">
        {cargandoDatos ? (
          <div className="flex justify-center py-16"><Spinner /></div>
        ) : (
          <>
            <section aria-label="Resumen" className="grid gap-4 sm:grid-cols-3">
              <Indicador
                to="/panel/administracion"
                icono={ClipboardList}
                titulo="Reportes abiertos"
                valor={reportes.pendientes.length + reportes.enCurso.length}
                detalle={
                  reportes.urgentes.length > 0
                    ? `${reportes.urgentes.length} de gravedad alta · ${reportes.pendientes.length} sin equipo`
                    : `${reportes.pendientes.length} sin equipo · ${reportes.enCurso.length} en curso`
                }
                tono={reportes.urgentes.length > 0 ? 'alerta' : 'neutro'}
              />
              <Indicador
                to="/panel/gastos-comunes"
                icono={Wallet}
                titulo={`Cobrado · ${etiquetaPeriodo(periodo)}`}
                valor={gastos.cantidad ? `${gastos.porcentajeCobrado}%` : '—'}
                detalle={
                  gastos.cantidad
                    ? `${formatearMonto(gastos.cobrado)} de ${formatearMonto(gastos.emitido)}`
                    : 'Aún no emites los cobros del mes'
                }
                tono={gastos.cantidadVencidos > 0 ? 'critico' : 'neutro'}
              />
              <Indicador
                to="/panel/cumplimiento"
                icono={ShieldCheck}
                titulo="Ley 21.442 al día"
                valor={`${cumplimiento.porcentaje}%`}
                detalle={
                  sinRespaldo > 0
                    ? `${sinRespaldo} sin respaldo vigente · ${cumplimiento[ESTADO_MANTENCION.POR_VENCER]} por vencer`
                    : `${cumplimiento[ESTADO_MANTENCION.POR_VENCER]} por vencer en 60 días`
                }
                tono={sinRespaldo > 0 ? 'critico' : cumplimiento[ESTADO_MANTENCION.POR_VENCER] > 0 ? 'alerta' : 'bueno'}
              />
            </section>

            <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
              <section aria-label="Para hoy" className="overflow-hidden rounded-2xl bg-white shadow-tarjeta ring-1 ring-borde">
                <div className="flex items-center justify-between border-b border-borde px-5 py-4">
                  <h2 className="font-semibold text-tinta-fuerte">Para hoy</h2>
                  {paraHoy.length > MAX_PARA_HOY && (
                    <span className="text-xs text-tinta-suave">{paraHoy.length - MAX_PARA_HOY} más en sus secciones</span>
                  )}
                </div>
                {visibles.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 px-5 py-12 text-center">
                    <CheckCircle2 size={32} className="text-estado-bueno" />
                    <p className="font-medium text-tinta-fuerte">Todo al día</p>
                    <p className="text-sm text-tinta-suave">No hay nada urgente esperando por ti.</p>
                  </div>
                ) : (
                  <ul className="divide-y divide-borde">
                    {visibles.map(({ clave, to, icono: Icono, tono, titulo, detalle }) => (
                      <li key={clave}>
                        <Link to={to} className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-tinta-fuerte/[0.03]">
                          <Icono size={18} className={`shrink-0 ${tono}`} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-tinta-fuerte">{titulo}</p>
                            <p className="truncate text-xs text-tinta-suave">{detalle}</p>
                          </div>
                          <ArrowRight size={16} className="shrink-0 text-tinta-tenue" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section aria-label="Accesos rápidos" className="flex flex-col gap-3">
                <h2 className="px-1 text-sm font-semibold text-tinta-suave">Accesos rápidos</h2>
                <Link to="/panel/gastos-comunes" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-tarjeta ring-1 ring-borde transition hover:ring-primary/40">
                  <Wallet size={18} className="text-primary" />
                  <span className="text-sm font-medium text-tinta-fuerte">Emitir o revisar cobros del mes</span>
                </Link>
                <Link to="/panel/cumplimiento" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-tarjeta ring-1 ring-borde transition hover:ring-primary/40">
                  <ShieldCheck size={18} className="text-primary" />
                  <span className="text-sm font-medium text-tinta-fuerte">Registrar una mantención</span>
                </Link>
                <Link to="/panel/reglamento" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-tarjeta ring-1 ring-borde transition hover:ring-primary/40">
                  <BookOpen size={18} className="text-primary" />
                  <span className="text-sm font-medium text-tinta-fuerte">Cargar o actualizar el reglamento</span>
                </Link>
                <Link
                  to={`/${condominio.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-tarjeta ring-1 ring-borde transition hover:ring-primary/40"
                >
                  <ExternalLink size={18} className="text-primary" />
                  <span className="text-sm font-medium text-tinta-fuerte">Ver el condominio como residente</span>
                </Link>
              </section>
            </div>
          </>
        )}
      </div>
    </LayoutPanel>
  )
}
