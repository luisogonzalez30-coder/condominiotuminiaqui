import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock,
  DoorOpen,
  FileUp,
  HandCoins,
  Landmark,
  Home,
  Hourglass,
  Megaphone,
  Plus,
  RotateCcw,
  ShieldCheck,
  Users,
  Vote,
  Wallet,
} from 'lucide-react'

// Maquetas del producto para la portada, hechas en HTML y no con capturas: se ven nítidas en
// cualquier pantalla, pesan casi nada y no hay que regenerar imágenes cuando cambia el panel.
//
// Cada texto sale del código real, para que la maqueta no prometa algo distinto de lo que
// hace el producto:
//   - Menú del administrador: components/layout/LayoutPanel.jsx.
//   - Selector de edificio: components/common/SelectorCondominio.jsx (solo el administrador
//     con varios edificios lo ve; incluye "Agregar edificio").
//   - Pestañas y etiquetas de Conciliar: pages/GastosComunesPage.jsx y
//     components/gastos/PanelConciliacion.jsx.
//   - Estados de un cobro: components/gastos/BadgeCobro.jsx (Por pagar, En revisión, Pagado,
//     Vencido) con sus mismos colores.
//   - Mensajes de WhatsApp: bot/src/plantillas.js (cobroEmitido, comprobanteAprobado) y el
//     aviso de reporte resuelto.
// Los nombres, montos y folios son ficticios.
//
// Las tres maquetas grandes se pueden usar: el panel cambia de edificio y de sección,
// Conciliar deja marcar abonos y confirmarlos, y el cobro avanza paso a paso con sus avisos.
// Todo es estado local: no hay red ni base de datos detrás.

const reducido = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// ---------- Panel del administrador ----------

// Secciones que se pueden abrir en la maqueta; el resto del menú se muestra como referencia.
const MENU = [
  { id: 'inicio', texto: 'Inicio', icono: Home },
  { id: 'reportes', texto: 'Reportes', icono: ClipboardList },
  { id: 'gastos', texto: 'Gastos comunes', icono: Wallet },
  { texto: 'Cobranza', icono: HandCoins },
  { texto: 'Finanzas', icono: Landmark },
  { id: 'ley', texto: 'Ley 21.442', icono: ShieldCheck },
  { texto: 'Reservas', icono: CalendarDays },
  { texto: 'Portería', icono: DoorOpen },
  { texto: 'Comunicados', icono: Megaphone },
  { texto: 'Asambleas', icono: Vote },
  { texto: 'Reglamento', icono: BookOpen },
  { texto: 'Usuarios', icono: Users },
]

// Tres edificios ficticios de una misma cartera, cada uno con sus datos.
const EDIFICIOS = [
  {
    nombre: 'Condominio Parque Demo',
    cobrado: 47,
    porRevisar: 3,
    ley: 86,
    reportes: [
      { folio: '482 173', texto: 'Ascensor detenido · Torre B', estado: 1, gravedad: 'Alta' },
      { folio: '391 820', texto: 'Filtración en subterráneo', estado: 0, gravedad: 'Alta' },
      { folio: '275 044', texto: 'Luz quemada en el hall', estado: 2, gravedad: 'Baja' },
      { folio: '163 912', texto: 'Portón de estacionamiento lento', estado: 0, gravedad: 'Media' },
    ],
    cobros: [
      { unidad: 'Torre A · 101', monto: '$45.000', estado: 'pagado' },
      { unidad: 'Torre A · 203', monto: '$52.000', estado: 'en_revision' },
      { unidad: 'Torre B · 102', monto: '$41.500', estado: 'por_pagar' },
      { unidad: 'Torre B · 304', monto: '$58.500', estado: 'pagado' },
    ],
    obligaciones: [
      { nombre: 'Certificación de ascensores', estado: 'al_dia', fecha: 'mar 2027' },
      { nombre: 'Recarga y certificación de extintores', estado: 'por_vencer', fecha: 'en 45 días' },
      { nombre: 'Revisión de red húmeda y red seca', estado: 'al_dia', fecha: 'jun 2027' },
      { nombre: 'Limpieza y sanitización de estanques de agua', estado: 'al_dia', fecha: 'abr 2027' },
    ],
  },
  {
    nombre: 'Edificio Alto Mirador',
    cobrado: 72,
    porRevisar: 1,
    ley: 100,
    reportes: [
      { folio: '518 330', texto: 'Citófono sin audio · Depto 802', estado: 1, gravedad: 'Media' },
      { folio: '507 114', texto: 'Mancha de humedad en piso 4', estado: 2, gravedad: 'Media' },
    ],
    cobros: [
      { unidad: 'Depto 301', monto: '$62.000', estado: 'pagado' },
      { unidad: 'Depto 402', monto: '$62.000', estado: 'pagado' },
      { unidad: 'Depto 503', monto: '$71.000', estado: 'en_revision' },
      { unidad: 'Depto 604', monto: '$71.000', estado: 'pagado' },
    ],
    obligaciones: [
      { nombre: 'Certificación de ascensores', estado: 'al_dia', fecha: 'ago 2027' },
      { nombre: 'Mantención de bombas de agua y presurización', estado: 'al_dia', fecha: 'feb 2027' },
      { nombre: 'Actualización del plan de emergencia', estado: 'al_dia', fecha: 'nov 2027' },
    ],
  },
  {
    nombre: 'Torres del Bosque',
    cobrado: 31,
    porRevisar: 5,
    ley: 64,
    reportes: [
      { folio: '611 205', texto: 'Bomba de agua con ruido · Torre 2', estado: 0, gravedad: 'Alta' },
      { folio: '604 771', texto: 'Juegos infantiles sueltos', estado: 0, gravedad: 'Media' },
      { folio: '598 016', texto: 'Basurero lleno en sala de residuos', estado: 1, gravedad: 'Baja' },
    ],
    cobros: [
      { unidad: 'Torre 1 · 12', monto: '$38.000', estado: 'vencido' },
      { unidad: 'Torre 1 · 24', monto: '$38.000', estado: 'en_revision' },
      { unidad: 'Torre 2 · 31', monto: '$41.500', estado: 'por_pagar' },
      { unidad: 'Torre 2 · 45', monto: '$41.500', estado: 'pagado' },
    ],
    obligaciones: [
      { nombre: 'Recarga y certificación de extintores', estado: 'vencida', fecha: 'hace 12 días' },
      { nombre: 'Prueba del sistema de detección y alarma de incendio', estado: 'por_vencer', fecha: 'en 20 días' },
      { nombre: 'Mantención y prueba del grupo electrógeno', estado: 'al_dia', fecha: 'may 2027' },
    ],
  },
]

const ESTADOS_REPORTE = [
  { texto: 'Pendiente', tono: 'bg-amber-50 text-amber-800 ring-amber-600/10' },
  { texto: 'En curso', tono: 'bg-blue-50 text-blue-700 ring-blue-600/10' },
  { texto: 'Resuelto', tono: 'bg-green-50 text-green-700 ring-green-600/10' },
]

const SEMAFORO = {
  al_dia: { texto: 'Al día', punto: 'bg-green-600', tono: 'text-green-800' },
  por_vencer: { texto: 'Por vencer', punto: 'bg-amber-500', tono: 'text-amber-800' },
  vencida: { texto: 'Vencida', punto: 'bg-red-600', tono: 'text-red-800' },
}
// Mismos textos y colores que BadgeCobro.jsx.
export const ESTADOS_COBRO = {
  pagado: { texto: 'Pagado', Icono: CheckCircle2, clases: 'bg-green-100 text-green-800' },
  en_revision: { texto: 'En revisión', Icono: Hourglass, clases: 'bg-blue-100 text-blue-800' },
  por_pagar: { texto: 'Por pagar', Icono: Clock, clases: 'bg-gray-100 text-tinta' },
  vencido: { texto: 'Vencido', Icono: AlertCircle, clases: 'bg-red-100 text-red-800' },
}

function BadgeEstado({ estado }) {
  const { texto, Icono, clases } = ESTADOS_COBRO[estado]
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${clases}`}>
      <Icono size={11} aria-hidden="true" /> {texto}
    </span>
  )
}

// Marco de ventana común a las maquetas: barra con la dirección y una hoja opaca adentro.
function Ventana({ ruta, children, className = '' }) {
  return (
    <div className={`cristal rounded-[22px] p-1.5 ${className}`}>
      <div className="flex items-center gap-1.5 px-3 pb-1.5 pt-1">
        <span className="h-2 w-2 rounded-full bg-white/25" />
        <span className="h-2 w-2 rounded-full bg-white/25" />
        <span className="h-2 w-2 rounded-full bg-white/25" />
        <span className="ml-2 truncate text-[10px] tracking-wide text-white/50">edificia.web.app{ruta}</span>
      </div>
      <div className="cristal-hoja overflow-hidden rounded-2xl text-left text-tinta">{children}</div>
    </div>
  )
}

function Indicador({ k, v, d }) {
  return (
    <div className="rounded-xl border border-borde bg-white p-2.5">
      <p className="text-[10px] leading-tight text-tinta-suave sm:truncate">{k}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums tracking-tight text-tinta-fuerte">{v}</p>
      <p className="hidden truncate text-[10px] text-tinta-tenue sm:block">{d}</p>
    </div>
  )
}

function VistaInicio({ edificio }) {
  const abiertos = edificio.reportes.filter((r) => r.estado < 2)
  const altos = abiertos.filter((r) => r.gravedad === 'Alta').length
  return (
    <>
      <p className="mt-0.5 text-sm font-semibold text-tinta-fuerte">Resumen de hoy</p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Indicador k="Reportes abiertos" v={abiertos.length} d={`${altos} de gravedad alta`} />
        <Indicador k="Cobrado del mes" v={`${edificio.cobrado}%`} d={`${edificio.porRevisar} por revisar`} />
        <Indicador k="Ley 21.442" v={`${edificio.ley}%`} d={edificio.ley === 100 ? 'Todo al día' : 'Hay pendientes'} />
      </div>
      <p className="mt-4 text-[10px] font-medium uppercase tracking-[0.16em] text-tinta-tenue">Para hoy</p>
      <ul className="mt-1.5 space-y-1.5">
        {abiertos.slice(0, 3).map((r) => (
          <li key={r.folio} className="flex items-center justify-between gap-2 rounded-lg border border-borde bg-white px-2.5 py-2">
            <span className="min-w-0 truncate text-xs text-tinta">
              <span className="font-mono text-tinta-tenue">{r.folio}</span> · {r.texto}
            </span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${ESTADOS_REPORTE[r.estado].tono}`}>
              {ESTADOS_REPORTE[r.estado].texto}
            </span>
          </li>
        ))}
        {abiertos.length === 0 && <li className="rounded-lg border border-dashed border-borde px-2.5 py-3 text-xs text-tinta-suave">Nada pendiente hoy.</li>}
      </ul>
    </>
  )
}

function VistaReportes({ edificio, avanzar }) {
  return (
    <>
      <p className="mt-0.5 flex items-baseline justify-between gap-2 text-sm font-semibold text-tinta-fuerte">
        Reportes <span className="text-[10px] font-normal text-tinta-suave">Toca uno para avanzar su estado</span>
      </p>
      <ul className="mt-3 space-y-1.5">
        {edificio.reportes.map((r, i) => (
          <li key={r.folio}>
            <button
              type="button"
              onClick={() => avanzar(i)}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-borde bg-white px-2.5 py-2 text-left transition hover:border-noche/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-bronce/50"
            >
              <span className="min-w-0">
                <span className="block truncate text-xs text-tinta">
                  <span className="font-mono text-tinta-tenue">{r.folio}</span> · {r.texto}
                </span>
                <span className="text-[10px] text-tinta-tenue">Gravedad {r.gravedad.toLowerCase()}</span>
              </span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 transition-colors ${ESTADOS_REPORTE[r.estado].tono}`}>
                {ESTADOS_REPORTE[r.estado].texto}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

function VistaGastos({ edificio }) {
  return (
    <>
      <p className="mt-0.5 text-sm font-semibold text-tinta-fuerte">Gastos comunes del mes</p>
      <div className="mt-3 rounded-xl border border-borde bg-white p-3">
        <div className="flex items-baseline justify-between text-[11px]">
          <span className="text-tinta-suave">Cobrado</span>
          <span className="font-semibold tabular-nums text-tinta-fuerte">{edificio.cobrado}%</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-noche/[0.06]">
          <div className="h-full rounded-full bg-noche transition-[width] duration-700 ease-out" style={{ width: `${edificio.cobrado}%` }} />
        </div>
        <p className="mt-1.5 text-[10px] text-tinta-tenue">{edificio.porRevisar} comprobantes por revisar</p>
      </div>
      <ul className="mt-2 divide-y divide-borde rounded-xl border border-borde bg-white">
        {edificio.cobros.map((c) => (
          <li key={c.unidad} className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs">
            <span className="min-w-0 truncate text-tinta">{c.unidad}</span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="tabular-nums text-tinta-fuerte">{c.monto}</span>
              <BadgeEstado estado={c.estado} />
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

function VistaLey({ edificio }) {
  return (
    <>
      <p className="mt-0.5 flex items-baseline justify-between gap-2 text-sm font-semibold text-tinta-fuerte">
        Ley 21.442 <span className="text-[10px] font-normal text-tinta-suave">Alerta 60 días antes</span>
      </p>
      <ul className="mt-3 space-y-1.5">
        {edificio.obligaciones.map((o) => {
          const sem = SEMAFORO[o.estado]
          return (
            <li key={o.nombre} className="flex items-center justify-between gap-2 rounded-lg border border-borde bg-white px-2.5 py-2">
              <span className="flex min-w-0 items-center gap-2 text-xs text-tinta">
                <span className={`h-2 w-2 shrink-0 rounded-full ${sem.punto}`} aria-hidden="true" />
                <span className="truncate">{o.nombre}</span>
              </span>
              <span className={`shrink-0 text-right text-[10px] ${sem.tono}`}>
                <span className="font-medium">{sem.texto}</span> · {o.fecha}
              </span>
            </li>
          )
        })}
      </ul>
    </>
  )
}

const RUTAS = { inicio: '/panel/inicio', reportes: '/panel/administracion', gastos: '/panel/gastos-comunes', ley: '/panel/cumplimiento' }

export function MaquetaPanel() {
  const [indice, setIndice] = useState(0)
  const [vista, setVista] = useState('inicio')
  const [abierto, setAbierto] = useState(false)
  // Copia editable de los reportes por edificio, para que "avanzar estado" se mantenga al navegar.
  const [estados, setEstados] = useState(() => EDIFICIOS.map((e) => e.reportes.map((r) => r.estado)))
  const selector = useRef(null)

  useEffect(() => {
    if (!abierto) return undefined
    const fuera = (e) => selector.current && !selector.current.contains(e.target) && setAbierto(false)
    const tecla = (e) => e.key === 'Escape' && setAbierto(false)
    document.addEventListener('pointerdown', fuera)
    window.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('pointerdown', fuera)
      window.removeEventListener('keydown', tecla)
    }
  }, [abierto])

  const edificio = useMemo(() => {
    const base = EDIFICIOS[indice]
    return { ...base, reportes: base.reportes.map((r, i) => ({ ...r, estado: estados[indice][i] })) }
  }, [indice, estados])

  function avanzar(i) {
    setEstados((previo) => previo.map((lista, e) => (e === indice ? lista.map((v, j) => (j === i ? (v + 1) % 3 : v)) : lista)))
  }

  return (
    <Ventana ruta={RUTAS[vista]}>
      <div className="flex items-center justify-between gap-3 border-b border-borde px-4 py-2.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-tinta-fuerte">
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-noche text-white">
            <Building2 size={11} strokeWidth={2.25} aria-hidden="true" />
          </span>
          Edificia
        </span>
        <div ref={selector} className="relative">
          <button
            type="button"
            onClick={() => setAbierto((v) => !v)}
            aria-haspopup="listbox"
            aria-expanded={abierto}
            className="flex min-h-[32px] items-center gap-1 rounded-lg border border-borde bg-white px-2 text-[11px] font-medium text-tinta-fuerte transition hover:border-noche/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-bronce/50"
          >
            <Building2 size={11} aria-hidden="true" />
            <span className="max-w-[9rem] truncate sm:max-w-none">{edificio.nombre}</span>
            <ChevronDown size={11} className={`transition-transform ${abierto ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {abierto && (
            <ul role="listbox" aria-label="Edificios" className="animar-velo absolute right-0 top-[calc(100%+6px)] z-10 w-56 rounded-xl border border-borde bg-white p-1 text-[11px] shadow-flotante">
              {EDIFICIOS.map((e, i) => (
                <li key={e.nombre} role="option" aria-selected={i === indice}>
                  <button
                    type="button"
                    onClick={() => {
                      setIndice(i)
                      setAbierto(false)
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition hover:bg-noche/[0.04] ${i === indice ? 'font-medium text-tinta-fuerte' : 'text-tinta'}`}
                  >
                    {e.nombre}
                    {i === indice && <Check size={12} className="text-bronce" aria-hidden="true" />}
                  </button>
                </li>
              ))}
              <li className="mt-1 flex items-center gap-1 border-t border-borde px-2 pb-1 pt-2 text-tinta-suave">
                <Plus size={12} aria-hidden="true" /> Agregar edificio
              </li>
            </ul>
          )}
        </div>
      </div>
      <div className="flex">
        <nav aria-label="Secciones del panel de ejemplo" className="hidden w-36 shrink-0 border-r border-borde bg-noche/[0.02] p-2 sm:block">
          <ul className="space-y-px text-[11px]">
            {MENU.map(({ id, texto, icono: Icono }) => {
              const activo = id === vista
              const clases = `flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left ${activo ? 'bg-noche/[0.06] font-medium text-tinta-fuerte' : 'text-tinta-suave'}`
              return (
                <li key={texto}>
                  {id ? (
                    <button type="button" onClick={() => setVista(id)} aria-current={activo ? 'page' : undefined} className={`${clases} transition hover:bg-noche/[0.04] hover:text-tinta-fuerte focus:outline-none focus-visible:ring-2 focus-visible:ring-bronce/50`}>
                      <Icono size={12} aria-hidden="true" /> {texto}
                    </button>
                  ) : (
                    <span className={`${clases} opacity-60`}>
                      <Icono size={12} aria-hidden="true" /> {texto}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </nav>
        <div className="min-w-0 flex-1 p-4">
          {/* En celular no hay menú lateral: las mismas secciones como pestañas. */}
          <div className="-mx-1 mb-3 flex gap-1 overflow-x-auto sm:hidden">
            {MENU.filter((m) => m.id).map(({ id, texto }) => (
              <button
                key={id}
                type="button"
                onClick={() => setVista(id)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] ${id === vista ? 'bg-noche text-white' : 'bg-noche/[0.05] text-tinta-suave'}`}
              >
                {texto}
              </button>
            ))}
          </div>
          <p className="text-[10px] uppercase tracking-[0.16em] text-tinta-tenue">{edificio.nombre}</p>
          <div key={`${indice}-${vista}`} className="panel-entra" aria-live="polite">
            {vista === 'inicio' && <VistaInicio edificio={edificio} />}
            {vista === 'reportes' && <VistaReportes edificio={edificio} avanzar={avanzar} />}
            {vista === 'gastos' && <VistaGastos edificio={edificio} />}
            {vista === 'ley' && <VistaLey edificio={edificio} />}
          </div>
        </div>
      </div>
    </Ventana>
  )
}

// ---------- Conciliar ----------
// La cartola del banco contra los cobros. Las etiquetas son las de PanelConciliacion.jsx; los
// abonos con unidad y monto coincidentes vienen preseleccionados, y nada se marca hasta confirmar.
const ABONOS = [
  { id: 'a1', fecha: '03/12', glosa: 'TRANSF DEPTO 101 TORRE A', monto: '$45.000', cobro: 'Torre A · 101', etiqueta: 'Monto y unidad coinciden', tono: 'bg-green-100 text-green-800', marcado: true },
  { id: 'a2', fecha: '04/12', glosa: 'TEF 203 TORRE B GC', monto: '$52.000', cobro: 'Torre B · 203', etiqueta: 'Monto y unidad coinciden', tono: 'bg-green-100 text-green-800', marcado: true },
  { id: 'a3', fecha: '05/12', glosa: 'TRANSFERENCIA DE TERCEROS', monto: '$41.500', cobro: 'Torre A · 302', etiqueta: 'Solo el monto coincide', tono: 'bg-amber-100 text-amber-800', marcado: false },
  { id: 'a4', fecha: '06/12', glosa: 'TRANSF GASTO COMUN', monto: '$38.000', cobro: '', opciones: ['Torre A · 104', 'Torre B · 102'], etiqueta: 'Varios cobros posibles', tono: 'bg-amber-100 text-amber-800', marcado: false },
]

const inicialConciliar = () => ({
  marcados: Object.fromEntries(ABONOS.map((a) => [a.id, a.marcado])),
  elegidos: Object.fromEntries(ABONOS.map((a) => [a.id, a.cobro])),
  aplicados: null,
})

export function MaquetaConciliar() {
  const [estado, setEstado] = useState(inicialConciliar)
  const { marcados, elegidos, aplicados } = estado
  const listos = ABONOS.filter((a) => marcados[a.id] && elegidos[a.id])

  const alternar = (id) => setEstado((e) => ({ ...e, marcados: { ...e.marcados, [id]: !e.marcados[id] } }))
  const elegir = (id, valor) => setEstado((e) => ({ ...e, elegidos: { ...e.elegidos, [id]: valor }, marcados: { ...e.marcados, [id]: Boolean(valor) } }))
  const aplicar = () => setEstado((e) => ({ ...e, aplicados: listos.map((a) => a.id) }))

  return (
    <Ventana ruta="/panel/gastos-comunes">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borde px-4 py-2.5">
        <p className="text-sm font-semibold text-tinta-fuerte">Gastos comunes</p>
        <div role="presentation" className="flex rounded-xl bg-noche/[0.06] p-0.5 text-[11px]">
          {['Cobros', 'Conciliar', 'Unidades y códigos'].map((t) => (
            <span key={t} className={`rounded-lg px-2 py-1 ${t === 'Conciliar' ? 'bg-white font-medium text-tinta-fuerte shadow-tarjeta' : 'text-tinta-suave'}`}>
              {t}
            </span>
          ))}
        </div>
      </div>
      <div className="p-4">
        <p className="flex items-center gap-1.5 text-[11px] text-tinta-suave">
          <FileUp size={12} aria-hidden="true" /> cartola-diciembre.csv · 4 abonos leídos
        </p>
        <ul className="mt-2.5 divide-y divide-borde rounded-xl border border-borde bg-white">
          {ABONOS.map((a) => {
            const hecho = aplicados?.includes(a.id)
            const marcado = marcados[a.id]
            return (
              <li key={a.id} className={`grid grid-cols-[auto_1fr_auto] items-center gap-x-2.5 gap-y-1 px-3 py-2 transition-colors duration-500 ${hecho ? 'bg-green-50/60' : ''}`}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={marcado}
                  aria-label={`Marcar el abono de ${a.monto} del ${a.fecha}`}
                  disabled={Boolean(aplicados) || !elegidos[a.id]}
                  onClick={() => alternar(a.id)}
                  className={`grid h-6 w-6 place-items-center rounded-md transition focus:outline-none focus-visible:ring-2 focus-visible:ring-bronce/50 disabled:cursor-not-allowed ${!elegidos[a.id] ? 'opacity-40' : ''}`}
                >
                  <span className={`flex h-4 w-4 items-center justify-center rounded border transition ${marcado ? 'border-noche bg-noche text-white' : 'border-tinta-tenue/60 bg-white'}`}>
                    {marcado && <Check size={10} strokeWidth={3} aria-hidden="true" />}
                  </span>
                </button>
                <span className="min-w-0">
                  <span className="block truncate font-mono text-[10px] text-tinta-suave">{a.fecha} · {a.glosa}</span>
                  {a.opciones && !aplicados ? (
                    <select
                      value={elegidos[a.id]}
                      onChange={(e) => elegir(a.id, e.target.value)}
                      aria-label="Elegir a qué cobro corresponde el abono"
                      className="mt-0.5 max-w-full rounded-md border border-borde bg-white px-1 py-0.5 text-[11px] text-tinta-fuerte focus:outline-none focus-visible:ring-2 focus-visible:ring-bronce/50"
                    >
                      <option value="">Elegir cobro…</option>
                      {a.opciones.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <span className="block truncate text-[11px] text-tinta-fuerte">→ {elegidos[a.id] || 'Sin cobro elegido'}</span>
                  )}
                </span>
                <span className="text-right">
                  <span className="block text-xs font-semibold tabular-nums text-tinta-fuerte">{a.monto}</span>
                  {hecho ? (
                    <span className="mt-0.5 inline-block"><BadgeEstado estado="pagado" /></span>
                  ) : (
                    <span className={`mt-0.5 inline-block rounded-full px-1.5 py-px text-[9px] font-medium ${a.tono}`}>{a.etiqueta}</span>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
        <div className="mt-3 flex min-h-[32px] items-center justify-between gap-2" aria-live="polite">
          {aplicados ? (
            <>
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-green-800">
                <CheckCircle2 size={13} aria-hidden="true" /> {aplicados.length} {aplicados.length === 1 ? 'cobro marcado' : 'cobros marcados'} como pagados
              </p>
              <button type="button" onClick={() => setEstado(inicialConciliar())} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] text-tinta-suave transition hover:text-tinta-fuerte">
                <RotateCcw size={11} aria-hidden="true" /> Volver a probar
              </button>
            </>
          ) : (
            <>
              <p className="text-[10px] text-tinta-suave">Nada se marca hasta que lo confirmes.</p>
              <button
                type="button"
                onClick={aplicar}
                disabled={listos.length === 0}
                className="rounded-lg bg-noche px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:bg-noche/85 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Marcar {listos.length} como {listos.length === 1 ? 'pagado' : 'pagados'}
              </button>
            </>
          )}
        </div>
      </div>
    </Ventana>
  )
}

// ---------- Recorrido de un cobro ----------
// De "Por pagar" a "Pagado", con los avisos que recibe el vecino (textos de plantillas.js).
const PASOS_COBRO = [
  { estado: 'por_pagar', detalle: 'Se emite el cobro y llega el aviso por WhatsApp.', boton: 'El vecino sube su comprobante' },
  { estado: 'en_revision', detalle: 'El vecino sube su comprobante desde su enlace.', boton: 'La administración lo aprueba' },
  { estado: 'pagado', detalle: 'La administración lo aprueba en un clic.', boton: 'Ver de nuevo' },
]

const MENSAJES = [
  { paso: 0, de: 'edificia', hora: '09:00', texto: 'Aviso de Condominio Parque Demo: se emitió el cobro del gasto común de diciembre correspondiente a Torre A · 101. Monto: $45.000.' },
  { paso: 1, de: 'vecino', hora: '18:20', texto: 'comprobante-transferencia.pdf' },
  { paso: 2, de: 'edificia', hora: '18:42', texto: 'Aviso de Condominio Parque Demo: la administración confirmó tu pago del gasto común de diciembre para Torre A · 101. Gracias por mantener tu cuenta al día.' },
]

export function MaquetaPagos() {
  const [paso, setPaso] = useState(0)
  const [escribiendo, setEscribiendo] = useState(false)

  // El aviso de la administración aparece con "escribiendo…" antes, como en WhatsApp.
  useEffect(() => {
    if (paso !== 2 || reducido()) return undefined
    setEscribiendo(true)
    const t = setTimeout(() => setEscribiendo(false), 900)
    return () => clearTimeout(t)
  }, [paso])

  const visibles = MENSAJES.filter((m) => m.paso <= paso && !(escribiendo && m.paso === 2))

  return (
    <div className="cristal rounded-[22px] p-1.5">
      <div className="cristal-hoja grid overflow-hidden rounded-2xl text-left text-tinta sm:grid-cols-[1fr_1.05fr]">
        <div className="flex flex-col p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-tinta-tenue">Torre A · 101</p>
          <p className="mt-0.5 flex items-baseline justify-between gap-2 text-sm font-semibold text-tinta-fuerte">
            Gasto común de diciembre <span className="tabular-nums">$45.000</span>
          </p>
          <ol className="mt-3 space-y-3">
            {PASOS_COBRO.map(({ estado, detalle }, i) => {
              const alcanzado = i <= paso
              return (
                <li key={estado} className={`relative flex gap-3 pl-1 transition-opacity duration-500 ${alcanzado ? 'opacity-100' : 'opacity-35'}`}>
                  <span className="relative flex flex-col items-center">
                    <span className={`mt-1 h-2 w-2 rounded-full transition-colors duration-500 ${i === paso ? (i === 2 ? 'bg-green-600' : 'bg-noche') : alcanzado ? 'bg-tinta-tenue' : 'bg-tinta-tenue/50'}`} />
                    {i < PASOS_COBRO.length - 1 && <span className="mt-1 w-px flex-1 bg-borde" style={{ minHeight: 22 }} />}
                  </span>
                  <span>
                    <BadgeEstado estado={estado} />
                    <span className="mt-1 block text-[11px] leading-snug text-tinta-suave">{detalle}</span>
                  </span>
                </li>
              )
            })}
          </ol>
          <button
            type="button"
            onClick={() => setPaso((p) => (p + 1) % PASOS_COBRO.length)}
            className="mt-4 inline-flex min-h-[36px] items-center justify-center gap-1.5 self-start rounded-lg bg-noche px-3 text-[11px] font-medium text-white transition hover:bg-noche/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-bronce/60"
          >
            {paso === 2 && <RotateCcw size={11} aria-hidden="true" />} {PASOS_COBRO[paso].boton}
          </button>
          <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px] text-tinta-suave">
            Si pasa la fecha sin pago, el cobro se muestra <BadgeEstado estado="vencido" />
          </p>
        </div>
        <div className="flex min-h-[260px] flex-col gap-2 bg-[#efe9e1] p-3 text-[11px] leading-snug" aria-live="polite">
          <p className="flex items-center gap-1.5 pb-1 text-[10px] font-medium text-tinta-suave">
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#1f6f5c] text-[8px] font-bold text-white">E</span>
            Edificia · WhatsApp
          </p>
          {visibles.map((m) =>
            m.de === 'vecino' ? (
              <div key={m.paso} className="panel-entra ml-auto flex max-w-[80%] items-center gap-1.5 rounded-xl rounded-tr-sm bg-[#dcf5d4] px-2.5 py-2 text-tinta shadow-sm">
                <FileUp size={12} className="shrink-0 text-tinta-suave" aria-hidden="true" />
                <span className="truncate">{m.texto}</span>
                <span className="shrink-0 text-[9px] text-tinta-tenue">{m.hora}</span>
              </div>
            ) : (
              <div key={m.paso} className="panel-entra max-w-[95%] rounded-xl rounded-tl-sm bg-white px-2.5 py-2 text-tinta shadow-sm">
                {m.texto}
                <span className="mt-0.5 flex items-center justify-end gap-0.5 text-[9px] text-tinta-tenue">
                  {m.hora} {m.paso === 2 && <CheckCheck size={11} className="text-sky-500" aria-hidden="true" />}
                </span>
              </div>
            ),
          )}
          {escribiendo && (
            <div className="panel-entra flex w-14 items-center justify-center gap-1 rounded-xl rounded-tl-sm bg-white px-2.5 py-2.5 shadow-sm" aria-label="Edificia está escribiendo">
              {[0, 150, 300].map((d) => (
                <span key={d} className="h-1.5 w-1.5 animate-parpadeo rounded-full bg-tinta-tenue" style={{ animationDelay: `${d}ms` }} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// Aviso de "reporte resuelto" que manda el bot, para la pestaña del residente.
export function MaquetaWhatsApp() {
  return (
    <div className="cristal w-64 rounded-[26px] p-1.5">
      <div className="overflow-hidden rounded-[20px] border border-white/50">
        <div className="flex items-center gap-2.5 bg-[#1f6f5c] px-3.5 py-2.5 text-white">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 text-xs font-bold">E</span>
          <div>
            <p className="text-[13px] font-semibold leading-tight">Edificia</p>
            <p className="text-[10px] text-white/70">Cuenta de empresa</p>
          </div>
        </div>
        <div className="space-y-2 bg-[#efe9e1] px-3 py-3 text-[12.5px]">
          <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-tinta shadow-sm">
            <p>Tu reporte <strong className="font-semibold">482 173</strong> (ascensor detenido, Torre B) quedó <strong className="font-semibold">resuelto</strong>.</p>
            <span className="mt-0.5 block text-right text-[10px] text-tinta-tenue">10:31</span>
          </div>
          <div className="ml-auto max-w-[70%] rounded-2xl rounded-tr-sm bg-[#dcf5d4] px-3 py-2 text-tinta shadow-sm">
            Gracias, súper rápido.
            <span className="mt-0.5 flex items-center justify-end gap-0.5 text-[10px] text-tinta-tenue">
              10:33 <CheckCheck size={12} className="text-sky-500" aria-hidden="true" />
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
