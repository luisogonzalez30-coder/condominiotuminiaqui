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
  Home,
  Hourglass,
  Megaphone,
  Plus,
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

const MENU = [
  { texto: 'Inicio', icono: Home },
  { texto: 'Reportes', icono: ClipboardList },
  { texto: 'Gastos comunes', icono: Wallet },
  { texto: 'Cobranza', icono: HandCoins },
  { texto: 'Ley 21.442', icono: ShieldCheck },
  { texto: 'Reservas', icono: CalendarDays },
  { texto: 'Portería', icono: DoorOpen },
  { texto: 'Comunicados', icono: Megaphone },
  { texto: 'Asambleas', icono: Vote },
  { texto: 'Reglamento', icono: BookOpen },
  { texto: 'Usuarios', icono: Users },
]

const EDIFICIOS = ['Condominio Parque Demo', 'Edificio Alto Mirador', 'Torres del Bosque']

const PARA_HOY = [
  { folio: '482 173', texto: 'Ascensor detenido · Torre B', estado: 'En curso', tono: 'bg-blue-50 text-blue-700 ring-blue-600/10' },
  { folio: '391 820', texto: 'Filtración en subterráneo', estado: 'Pendiente', tono: 'bg-amber-50 text-amber-800 ring-amber-600/10' },
  { folio: '275 044', texto: 'Luz quemada en el hall', estado: 'Resuelto', tono: 'bg-green-50 text-green-700 ring-green-600/10' },
]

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

export function MaquetaPanel() {
  return (
    <div className="relative">
    <Ventana ruta="/panel/inicio">
      <div className="flex items-center justify-between gap-3 border-b border-borde px-4 py-2.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-tinta-fuerte">
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-noche text-white">
            <Building2 size={11} strokeWidth={2.25} aria-hidden="true" />
          </span>
          Edificia
        </span>
        <div>
          <span className="flex items-center gap-1 rounded-lg border border-borde bg-white px-2 py-1 text-[11px] font-medium text-tinta-fuerte">
            <Building2 size={11} aria-hidden="true" /> Condominio Parque Demo <ChevronDown size={11} aria-hidden="true" />
          </span>
        </div>
      </div>
      <div className="flex">
        <aside className="hidden w-36 shrink-0 border-r border-borde bg-noche/[0.02] p-2 sm:block">
          <ul className="space-y-px text-[11px]">
            {MENU.map(({ texto, icono: Icono }, i) => (
              <li
                key={texto}
                className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 ${i === 0 ? 'bg-noche/[0.06] font-medium text-tinta-fuerte' : 'text-tinta-suave'}`}
              >
                <Icono size={12} aria-hidden="true" /> {texto}
              </li>
            ))}
          </ul>
        </aside>
        <div className="min-w-0 flex-1 p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-tinta-tenue">Condominio Parque Demo</p>
          <p className="mt-0.5 text-sm font-semibold text-tinta-fuerte">Resumen de hoy</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {[
              { k: 'Reportes abiertos', v: '7', d: '2 de gravedad alta' },
              { k: 'Cobrado del mes', v: '47%', d: '3 por revisar' },
              { k: 'Ley 21.442', v: '86%', d: '1 por vencer' },
            ].map(({ k, v, d }) => (
              <div key={k} className="rounded-xl border border-borde bg-white p-2.5">
                <p className="text-[10px] leading-tight text-tinta-suave sm:truncate">{k}</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums tracking-tight text-tinta-fuerte">{v}</p>
                <p className="hidden truncate text-[10px] text-tinta-tenue sm:block">{d}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[10px] font-medium uppercase tracking-[0.16em] text-tinta-tenue">Para hoy</p>
          <ul className="mt-1.5 space-y-1.5">
            {PARA_HOY.map((r) => (
              <li key={r.folio} className="flex items-center justify-between gap-2 rounded-lg border border-borde bg-white px-2.5 py-2">
                <span className="min-w-0 truncate text-xs text-tinta">
                  <span className="font-mono text-tinta-tenue">{r.folio}</span> · {r.texto}
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${r.tono}`}>{r.estado}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Ventana>
    {/* Selector de edificio abierto, como pieza desplegada fuera de la ventana: muestra el
        cambio entre los edificios de una cartera sin tapar los indicadores. Solo en pantallas
        anchas, donde hay margen a la derecha. */}
    <div className="cristal absolute -right-8 top-16 hidden w-56 rounded-2xl p-1 xl:block" aria-hidden="true">
      <ul className="cristal-hoja rounded-xl p-1 text-[11px]">
        <li className="px-2 pb-1 pt-1.5 text-[10px] uppercase tracking-[0.16em] text-tinta-tenue">Tus edificios</li>
        {EDIFICIOS.map((nombre, i) => (
          <li key={nombre} className={`flex items-center justify-between rounded-lg px-2 py-1.5 ${i === 0 ? 'bg-noche/[0.05] font-medium text-tinta-fuerte' : 'text-tinta'}`}>
            {nombre}
            {i === 0 && <Check size={12} className="text-bronce" aria-hidden="true" />}
          </li>
        ))}
        <li className="mt-1 flex items-center gap-1 border-t border-borde px-2 pb-1 pt-2 text-tinta-suave">
          <Plus size={12} aria-hidden="true" /> Agregar edificio
        </li>
      </ul>
    </div>
    </div>
  )
}

// Conciliación: la cartola del banco contra los cobros. Las etiquetas son las de
// PanelConciliacion.jsx; los abonos con unidad y monto coincidentes vienen preseleccionados.
const ABONOS = [
  { fecha: '03/12', glosa: 'TRANSF DEPTO 101 TORRE A', monto: '$45.000', cobro: 'Torre A · 101', etiqueta: 'Monto y unidad coinciden', tono: 'bg-green-100 text-green-800', marcado: true },
  { fecha: '04/12', glosa: 'TEF 203 TORRE B GC', monto: '$52.000', cobro: 'Torre B · 203', etiqueta: 'Monto y unidad coinciden', tono: 'bg-green-100 text-green-800', marcado: true },
  { fecha: '05/12', glosa: 'TRANSFERENCIA DE TERCEROS', monto: '$41.500', cobro: 'Torre A · 302', etiqueta: 'Solo el monto coincide', tono: 'bg-amber-100 text-amber-800', marcado: false },
  { fecha: '06/12', glosa: 'TRANSF GASTO COMUN', monto: '$38.000', cobro: 'Elegir cobro', etiqueta: 'Varios cobros posibles', tono: 'bg-amber-100 text-amber-800', marcado: false },
]

export function MaquetaConciliar() {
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
          {ABONOS.map((a) => (
            <li key={a.glosa} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2.5 gap-y-1 px-3 py-2">
              <span
                className={`flex h-4 w-4 items-center justify-center rounded border ${a.marcado ? 'border-noche bg-noche text-white' : 'border-tinta-tenue/60 bg-white'}`}
                aria-hidden="true"
              >
                {a.marcado && <Check size={10} strokeWidth={3} />}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-mono text-[10px] text-tinta-suave">{a.fecha} · {a.glosa}</span>
                <span className="block truncate text-[11px] text-tinta-fuerte">→ {a.cobro}</span>
              </span>
              <span className="text-right">
                <span className="block text-xs font-semibold tabular-nums text-tinta-fuerte">{a.monto}</span>
                <span className={`mt-0.5 inline-block rounded-full px-1.5 py-px text-[9px] font-medium ${a.tono}`}>{a.etiqueta}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="text-[10px] text-tinta-suave">Nada se marca hasta que lo confirmes.</p>
          <span className="rounded-lg bg-noche px-2.5 py-1.5 text-[11px] font-medium text-white">Marcar 2 como pagados</span>
        </div>
      </div>
    </Ventana>
  )
}

// Recorrido de un cobro: de "Por pagar" a "Pagado", con los avisos que recibe el vecino.
const PASOS_COBRO = [
  { estado: 'por_pagar', detalle: 'Se emite el cobro y llega el aviso por WhatsApp.' },
  { estado: 'en_revision', detalle: 'El vecino sube su comprobante desde su enlace.' },
  { estado: 'pagado', detalle: 'La administración lo aprueba en un clic.' },
]

export function MaquetaPagos() {
  return (
    <div className="cristal rounded-[22px] p-1.5">
      <div className="cristal-hoja grid overflow-hidden rounded-2xl text-left text-tinta sm:grid-cols-[1fr_1.05fr]">
        <div className="p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-tinta-tenue">Torre A · 101</p>
          <p className="mt-0.5 flex items-baseline justify-between gap-2 text-sm font-semibold text-tinta-fuerte">
            Gasto común de diciembre <span className="tabular-nums">$45.000</span>
          </p>
          <ol className="mt-3 space-y-3">
            {PASOS_COBRO.map(({ estado, detalle }, i) => (
              <li key={estado} className="relative flex gap-3 pl-1">
                <span className="relative flex flex-col items-center">
                  <span className={`mt-1 h-2 w-2 rounded-full ${i === PASOS_COBRO.length - 1 ? 'bg-green-600' : 'bg-tinta-tenue'}`} />
                  {i < PASOS_COBRO.length - 1 && <span className="mt-1 w-px flex-1 bg-borde" style={{ minHeight: 22 }} />}
                </span>
                <span>
                  <BadgeEstado estado={estado} />
                  <span className="mt-1 block text-[11px] leading-snug text-tinta-suave">{detalle}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3 flex items-center gap-1.5 text-[10px] text-tinta-suave">
            Si pasa la fecha sin pago, el cobro se muestra <BadgeEstado estado="vencido" />
          </p>
        </div>
        <div className="space-y-2 bg-[#efe9e1] p-3 text-[11px] leading-snug">
          <p className="flex items-center gap-1.5 pb-1 text-[10px] font-medium text-tinta-suave">
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#1f6f5c] text-[8px] font-bold text-white">E</span>
            Edificia · WhatsApp
          </p>
          <div className="max-w-[95%] rounded-xl rounded-tl-sm bg-white px-2.5 py-2 text-tinta shadow-sm">
            Aviso de Condominio Parque Demo: se emitió el cobro del gasto común de diciembre correspondiente a Torre A · 101. Monto: $45.000.
            <span className="mt-0.5 block text-right text-[9px] text-tinta-tenue">09:00</span>
          </div>
          <div className="max-w-[95%] rounded-xl rounded-tl-sm bg-white px-2.5 py-2 text-tinta shadow-sm">
            Aviso de Condominio Parque Demo: la administración confirmó tu pago del gasto común de diciembre para Torre A · 101. Gracias por mantener tu cuenta al día.
            <span className="mt-0.5 flex items-center justify-end gap-0.5 text-[9px] text-tinta-tenue">
              18:42 <CheckCheck size={11} className="text-sky-500" aria-hidden="true" />
            </span>
          </div>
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
