import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FlaskConical,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  User,
  Wallet,
} from 'lucide-react'
import {
  crearDatosDemo,
  crearRegistrosMantencionDemo,
  crearReportesDemo,
  folioDemo,
  CONDOMINIO_DEMO,
  UNIDAD_RESIDENTE_DEMO,
} from '../data/demoDatos'
import { REGLAMENTO_DEMO } from '../data/reglamentoDemo'
import { partirArticulos } from '../utils/reglamento'
import { etiquetaPeriodo, formatearMonto, hoyISO, resumenCobros, estadoVisible, ESTADO_VISIBLE } from '../utils/gastosComunes'
import { ESTADO_MANTENCION, planMantenciones } from '../utils/mantenciones'
import { GRAVEDAD_POR_CATEGORIA } from '../utils/categorias'
import { MENSAJE_DESDE_DEMO, enlaceWhatsApp } from '../utils/contacto'
import ResumenGastos from '../components/gastos/ResumenGastos'
import FilaCobro from '../components/gastos/FilaCobro'
import TarjetaCobro from '../components/residente/TarjetaCobro'
import BuscadorReglamento from '../components/reglamento/BuscadorReglamento'
import DetalleCobroDemo from '../components/demo/DetalleCobroDemo'
import { ReportesAdminDemo, ReportesResidenteDemo } from '../components/demo/ReportesDemo'
import LeyDemo from '../components/demo/LeyDemo'
import ReservasDemo, { crearReservasDemo } from '../components/demo/ReservasDemo'
import MarcaEdificia from '../components/common/MarcaEdificia'

// "Ver por dentro": recorrido guiado de Edificia con datos ficticios.
//
// TODO vive en la memoria de esta pestaña. Esta página y todo lo que importa
// (datos, utilidades, componentes de presentación) NO tocan Firebase: ninguna
// lectura ni escritura, así que mostrar la demo a cien personas no gasta ni un
// punto de la cuota gratuita del proyecto de producción, y nada de lo que se
// haga queda guardado. Recargar la página la reinicia.
//
// Por eso los datos no salen de crear-demo.mjs (que siembra una base real) sino
// de data/demoDatos.js, y los cambios de estado son los de un useState.
//
// El recorrido muestra las tres cosas que vende la portada, en el orden en que un
// administrador las vive: el gasto común (pago y aprobación), un reporte de punta a
// punta (el vecino reporta, la administración lo resuelve, el vecino recibe el aviso)
// y el semáforo de la Ley 21.442. Cierra con la reserva del quincho y el reglamento.

const CONTACTO = enlaceWhatsApp(MENSAJE_DESDE_DEMO)

const VISTAS = [
  { id: 'residente', texto: 'Residente', icono: User },
  { id: 'administrador', texto: 'Administración', icono: Building2 },
  { id: 'ley', texto: 'Ley 21.442', icono: ShieldCheck },
  { id: 'reservas', texto: 'Reservas', icono: CalendarDays },
  { id: 'reglamento', texto: 'Reglamento', icono: BookOpen },
]

const SUBVISTAS_ADMIN = [
  { id: 'gastos', texto: 'Gastos comunes', icono: Wallet },
  { id: 'reportes', texto: 'Reportes', icono: ClipboardList },
]

// Cada paso lleva a una vista y, cuando pide hacer algo, dice cómo saber que ya se hizo.
const PASOS = [
  {
    vista: 'residente',
    titulo: 'Así lo ve tu vecino',
    texto: 'Sin crear cuenta ni instalar nada, abre su enlace y ve cuánto debe. Prueba: en el cobro de este mes, toca "Pagar en línea" (es un pago simulado) o "Ya pagué: subir comprobante" con cualquier imagen.',
    cumplido: (d) => d.propio.estado === 'Comprobante enviado' || d.propio.estado === 'Pagado',
    pista: 'Falta que pagues o subas un comprobante.',
  },
  {
    vista: 'administrador',
    sub: 'gastos',
    titulo: 'La administración lo ve al instante',
    texto: 'Si el vecino subió un comprobante, aparece "En revisión": abre el de "Torre A · 101" y apruébalo. Si pagó en línea, ya figura pagado y no hay nada que revisar.',
    cumplido: (d) => d.propio.estado === 'Pagado',
    pista: 'Falta aprobar el comprobante de Torre A · 101.',
  },
  {
    vista: 'residente',
    titulo: 'Ahora el vecino reporta un problema',
    texto: 'Baja hasta "Mis reportes" y toca "Reportar un problema". Elige dónde ocurre y qué pasa: recibe un número de seguimiento al instante.',
    cumplido: (d) => Boolean(d.reporteNuevo),
    pista: 'Falta enviar un reporte.',
  },
  {
    vista: 'administrador',
    sub: 'reportes',
    titulo: 'La administración lo asigna y lo resuelve',
    texto: 'El reporte nuevo llega a la cola de trabajo, el más urgente primero. Asígnalo a Conserjería y después márcalo como resuelto.',
    cumplido: (d) => d.reporteNuevo?.estado === 'Resuelto',
    pista: 'Falta asignar y resolver el reporte nuevo.',
  },
  {
    vista: 'residente',
    titulo: 'Y el vecino se entera solo',
    texto: 'Su reporte aparece resuelto y le llega el aviso por WhatsApp. Nadie tuvo que llamar ni preguntar en el grupo.',
    cumplido: () => true,
  },
  {
    vista: 'ley',
    titulo: 'La Ley 21.442, en un semáforo',
    texto: 'Las mantenciones y certificaciones obligatorias del edificio, con su vencimiento. Hay una vencida arriba de todo: toca "Registrar nueva" para dejarla al día.',
    cumplido: (d) => d.vencidas === 0,
    pista: 'Falta registrar la obligación vencida.',
  },
  {
    vista: 'reservas',
    titulo: 'El quincho se reserva solo',
    texto: 'Elige un día y toca un horario libre: queda reservado para Torre A · 101 y la conserjería lo ve al instante. Nadie más puede tomar ese turno.',
    cumplido: (d) => d.reservaPropia,
    pista: 'Falta reservar un horario libre.',
  },
  {
    vista: 'reglamento',
    titulo: 'El reglamento responde con el artículo exacto',
    texto: 'Pregunta como lo haría un vecino: "¿puedo tener un perro?" o "hasta qué hora puedo hacer ruido". Muestra el texto textual del artículo; no inventa ni resume. En el sistema real también consulta la Ley 21.442.',
    cumplido: () => true,
  },
  {
    vista: 'administrador',
    sub: 'gastos',
    titulo: 'Esto es lo que verías en tu condominio',
    texto: 'Con tus datos: cargamos tus torres y unidades, cada hogar recibe su enlace personal y el Comité fiscaliza todo sin poder modificar nada.',
    cumplido: () => true,
    final: true,
  },
]

export default function VerPorDentroPage() {
  const [hoy] = useState(() => hoyISO())
  const [ahora] = useState(() => new Date())
  const [datos, setDatos] = useState(() => crearDatosDemo())
  const [reportes, setReportes] = useState(() => crearReportesDemo())
  const [registros, setRegistros] = useState(() => crearRegistrosMantencionDemo())
  const [vista, setVista] = useState('residente')
  const [subAdmin, setSubAdmin] = useState('gastos')
  const [paso, setPaso] = useState(0)
  const [guiado, setGuiado] = useState(true)
  const [abierto, setAbierto] = useState(null)
  const [reservas, setReservas] = useState(() => crearReservasDemo(hoyISO()))
  const [fechaReserva, setFechaReserva] = useState(() => hoyISO())

  const reglamento = useMemo(() => partirArticulos(REGLAMENTO_DEMO).articulos, [])
  const fuentes = useMemo(() => [{
    id: 'demo', nombre: `Reglamento de ${CONDOMINIO_DEMO.nombre}`, articulos: reglamento,
    pie: 'Reglamento de ejemplo, ficticio.',
  }], [reglamento])

  const periodo = datos.periodoActual
  const propio = datos.cobros.find((c) => c.unidad_etiqueta === UNIDAD_RESIDENTE_DEMO && c.periodo === periodo)
  const propiosTodos = datos.cobros
    .filter((c) => c.unidad_etiqueta === UNIDAD_RESIDENTE_DEMO)
    .sort((a, b) => b.periodo.localeCompare(a.periodo))
  const delMes = datos.cobros.filter((c) => c.periodo === periodo).sort((a, b) => a.unidad_etiqueta.localeCompare(b.unidad_etiqueta, 'es', { numeric: true }))
  const resumen = resumenCobros(delMes, hoy)
  const aPagar = propiosTodos.filter((c) => [ESTADO_VISIBLE.POR_PAGAR, ESTADO_VISIBLE.VENCIDO].includes(estadoVisible(c, hoy))).reduce((s, c) => s + c.monto, 0)
  const reporteNuevo = reportes.find((r) => r.nuevo)
  const vencidas = useMemo(
    () => planMantenciones(CONDOMINIO_DEMO, registros, ahora).filter((o) => o.estado === ESTADO_MANTENCION.VENCIDA).length,
    [registros, ahora],
  )

  // Todas las acciones son un cambio de estado local.
  const cambiar = useCallback((id, cambios) => {
    setDatos((d) => ({ ...d, cobros: d.cobros.map((c) => (c.id === id ? { ...c, ...cambios } : c)) }))
  }, [])

  const subirComprobante = useCallback(async (cobro) => {
    await new Promise((r) => setTimeout(r, 600)) // simula la subida
    cambiar(cobro.id, { estado: 'Comprobante enviado', comprobante_url: 'demo://comprobante', motivo_rechazo: undefined })
  }, [cambiar])
  // Pago en línea simulado: en un condominio real, el botón lleva al medio de pago que use la
  // administración. Acá se "procesa" un segundo y queda pagado.
  const pagarEnLinea = useCallback(async (cobro) => {
    await new Promise((r) => setTimeout(r, 1000))
    cambiar(cobro.id, { estado: 'Pagado', pagado_el: hoy, comprobante_url: undefined, motivo_rechazo: undefined })
  }, [cambiar, hoy])
  const aprobar = (c) => cambiar(c.id, { estado: 'Pagado', pagado_el: hoy, comprobante_url: undefined })
  const rechazar = (c, motivo) => cambiar(c.id, { estado: 'Pendiente', comprobante_url: undefined, motivo_rechazo: motivo })
  const registrarPago = (c) => cambiar(c.id, { estado: 'Pagado', pagado_el: hoy })

  function crearReporte({ lugar, categoria }) {
    const nuevo = {
      id: `demo-reporte-nuevo-${reportes.length + 1}`,
      folio: folioDemo(reportes.length + 41),
      categoria,
      lugar,
      estado: 'Pendiente',
      gravedad: GRAVEDAD_POR_CATEGORIA[categoria] || 'Media',
      equipo: null,
      fecha: hoy,
      propio: true,
      nuevo: true,
    }
    setReportes((lista) => [nuevo, ...lista.map((r) => ({ ...r, nuevo: false }))])
    return nuevo
  }
  const cambiarReporte = (id, cambios) => setReportes((lista) => lista.map((r) => (r.id === id ? { ...r, ...cambios } : r)))
  const asignarReporte = (id) => cambiarReporte(id, { estado: 'En Proceso', equipo: 'Conserjería' })
  const resolverReporte = (id) => cambiarReporte(id, { estado: 'Resuelto', avisado: true })

  function registrarMantencion(id) {
    setRegistros((r) => ({
      ...r,
      [id]: { ...r[id], ultima_fecha: hoy, proveedor: r[id]?.proveedor || 'Registrado en la demo', documento_url: 'demo://respaldo' },
    }))
  }

  function reiniciar() {
    setDatos(crearDatosDemo())
    setReportes(crearReportesDemo())
    setRegistros(crearRegistrosMantencionDemo())
    setReservas(crearReservasDemo(hoy))
    setFechaReserva(hoy)
    setPaso(0)
    setVista('residente')
    setSubAdmin('gastos')
    setGuiado(true)
    setAbierto(null)
  }

  function irAlPaso(n) {
    setPaso(n)
    setVista(PASOS[n].vista)
    if (PASOS[n].sub) setSubAdmin(PASOS[n].sub)
  }

  const actual = PASOS[paso]
  const listo = actual.cumplido({ propio, reporteNuevo, vencidas, reservaPropia: reservas.some((r) => r.unidad === UNIDAD_RESIDENTE_DEMO) })

  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <div className="sticky top-0 z-40 flex flex-wrap items-center justify-between gap-2 bg-tinta-fuerte px-4 py-2 text-xs text-white">
        <p className="flex items-center gap-2">
          <FlaskConical size={14} /> <strong>Demo</strong> · datos ficticios · nada se guarda
        </p>
        <div className="flex items-center gap-1">
          <button onClick={reiniciar} className="flex min-h-[32px] items-center gap-1 rounded-lg px-2 hover:bg-white/10">
            <RotateCcw size={13} /> Reiniciar
          </button>
          <a href={CONTACTO} target="_blank" rel="noopener noreferrer" className="hidden min-h-[32px] items-center gap-1 rounded-lg px-2 hover:bg-white/10 sm:flex">
            <MessageCircle size={13} /> Pedir demo
          </a>
          <Link to="/" className="flex min-h-[32px] items-center rounded-lg px-2 hover:bg-white/10">Salir</Link>
        </div>
      </div>

      <header className="border-b border-borde bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <MarcaEdificia compacta />
            <div>
              <h1 className="text-base font-bold text-tinta-fuerte">{CONDOMINIO_DEMO.nombre}</h1>
              <p className="text-xs text-tinta-suave">Recorre Edificia como lo usarían tus vecinos y tu administración.</p>
            </div>
          </div>
          <div role="tablist" className="flex w-full overflow-x-auto rounded-2xl bg-tinta-fuerte/[0.06] p-1 sm:w-auto">
            {VISTAS.map(({ id, texto, icono: Icono }) => (
              <button
                key={id}
                role="tab"
                aria-selected={vista === id}
                onClick={() => setVista(id)}
                className={`flex min-h-[40px] shrink-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-sm font-medium transition-colors sm:flex-none sm:px-3 ${
                  vista === id ? 'bg-white text-tinta-fuerte shadow-tarjeta' : 'text-tinta-suave hover:text-tinta'
                }`}
              >
                <Icono size={15} className="hidden sm:block" /> {texto}
              </button>
            ))}
          </div>
        </div>
      </header>

      {guiado && (
        <aside data-demo="guia" aria-label="Recorrido guiado" className="border-b border-primary/20 bg-primary/5">
          <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-3">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-primary">
              <span className="flex items-center gap-2">
                Paso {paso + 1} de {PASOS.length}
                <span className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-primary/15 sm:block" aria-hidden="true">
                  <span className="block h-full rounded-full bg-primary transition-all" style={{ width: `${((paso + 1) / PASOS.length) * 100}%` }} />
                </span>
              </span>
              <button onClick={() => setGuiado(false)} className="min-h-[32px] rounded-lg px-2 text-tinta-suave hover:bg-tinta-fuerte/5">
                Explorar por mi cuenta
              </button>
            </div>
            <h2 className="font-semibold text-tinta-fuerte">{actual.titulo}</h2>
            <p className="text-sm text-tinta">{actual.texto}</p>
            {!listo && <p className="text-xs font-medium text-amber-800">{actual.pista}</p>}
            {listo && actual.pista && (
              <p className="flex items-center gap-1 text-xs font-medium text-green-700"><CheckCircle2 size={14} /> ¡Listo! Sigue con el próximo paso.</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                onClick={() => irAlPaso(paso - 1)}
                disabled={paso === 0}
                className="flex min-h-[40px] items-center gap-1 rounded-xl px-3 text-sm font-medium text-tinta hover:bg-tinta-fuerte/5 disabled:opacity-40"
              >
                <ArrowLeft size={15} /> Anterior
              </button>
              {actual.final ? (
                <div className="flex flex-wrap gap-2">
                  <a href={CONTACTO} target="_blank" rel="noopener noreferrer" className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-white">
                    <MessageCircle size={16} /> Quiero esto en mi condominio
                  </a>
                  <button onClick={reiniciar} className="min-h-[40px] rounded-xl border border-borde px-4 text-sm font-medium text-tinta hover:bg-white">
                    Repetir el recorrido
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => irAlPaso(paso + 1)}
                  disabled={!listo}
                  className="flex min-h-[40px] items-center gap-1 rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-40"
                >
                  Siguiente <ArrowRight size={15} />
                </button>
              )}
            </div>
          </div>
        </aside>
      )}

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-5">
        {vista === 'residente' && (
          <div className="mx-auto flex max-w-md flex-col gap-4" data-demo="vista-residente">
            <section className="rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
              <p className="text-sm text-tinta-suave">{UNIDAD_RESIDENTE_DEMO}</p>
              <p className="mt-1 text-xs font-medium uppercase tracking-wide text-tinta-suave">Por pagar</p>
              <p className="text-3xl font-bold tabular-nums text-tinta-fuerte" data-demo="a-pagar">{formatearMonto(aPagar)}</p>
              <p className="mt-1 text-sm text-tinta-suave">
                {aPagar === 0 ? 'Estás al día.' : 'Tienes cobros pendientes.'}
              </p>
            </section>
            <ul className="flex flex-col gap-3">
              {propiosTodos.map((c) => (
                <TarjetaCobro key={c.id} cobro={c} hoy={hoy} onSubirComprobante={subirComprobante} onPagarEnLinea={pagarEnLinea} />
              ))}
            </ul>

            <ReportesResidenteDemo reportes={reportes} onCrear={crearReporte} />

            <p className="text-center text-xs text-tinta-tenue">
              En el sistema real, el residente entra con el enlace personal que le da la administración.
            </p>
          </div>
        )}

        {vista === 'administrador' && (
          <div className="flex flex-col gap-4" data-demo="vista-admin">
            <div role="tablist" aria-label="Secciones de la administración" className="flex w-full rounded-2xl bg-tinta-fuerte/[0.06] p-1 sm:w-max">
              {SUBVISTAS_ADMIN.map(({ id, texto, icono: Icono }) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={subAdmin === id}
                  onClick={() => setSubAdmin(id)}
                  className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-medium transition-colors sm:flex-none ${
                    subAdmin === id ? 'bg-white text-tinta-fuerte shadow-tarjeta' : 'text-tinta-suave hover:text-tinta'
                  }`}
                >
                  <Icono size={15} /> {texto}
                </button>
              ))}
            </div>

            {subAdmin === 'gastos' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-tinta-fuerte">Gastos comunes · {etiquetaPeriodo(periodo)}</h2>
                  <p className="flex items-center gap-1.5 text-xs text-tinta-suave"><Wallet size={14} /> {delMes.length} unidades</p>
                </div>
                <ResumenGastos resumen={resumen} />
                <ul className="flex flex-col gap-2">
                  {delMes.map((c) => (
                    <FilaCobro key={c.id} cobro={c} hoy={hoy} onAbrir={setAbierto} />
                  ))}
                </ul>
              </>
            ) : (
              <ReportesAdminDemo reportes={reportes} onAsignar={asignarReporte} onResolver={resolverReporte} />
            )}
          </div>
        )}

        {vista === 'ley' && <LeyDemo registros={registros} hoy={ahora} onRegistrar={registrarMantencion} />}

        {vista === 'reservas' && (
          <ReservasDemo
            hoy={hoy}
            reservas={reservas}
            fecha={fechaReserva}
            onFecha={setFechaReserva}
            unidadPropia={UNIDAD_RESIDENTE_DEMO}
            onReservar={(fecha, bloque) =>
              setReservas((lista) => [...lista, { id: `propia-${fecha}-${bloque}`, fecha, bloque, unidad: UNIDAD_RESIDENTE_DEMO }])}
          />
        )}

        {vista === 'reglamento' && (
          <div className="mx-auto max-w-md" data-demo="vista-reglamento">
            <BuscadorReglamento fuentes={fuentes} />
          </div>
        )}
      </main>

      {abierto && (
        <DetalleCobroDemo
          cobro={datos.cobros.find((c) => c.id === abierto.id)}
          hoy={hoy}
          onCerrar={() => setAbierto(null)}
          onAprobar={aprobar}
          onRechazar={rechazar}
          onRegistrarPago={registrarPago}
        />
      )}
    </div>
  )
}
