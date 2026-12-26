import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BellRing,
  BookOpen,
  CalendarDays,
  Camera,
  Check,
  CheckCheck,
  ConciergeBell,
  Eye,
  FileDown,
  FileSpreadsheet,
  Home,
  LogIn,
  Mail,
  MessageCircle,
  MessagesSquare,
  Scale,
  Search,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { restaurarTemaPorDefecto } from '../utils/tema'
import { CORREO_CONTACTO, EMPRESA, MENSAJE_COTIZACION, enlaceWhatsApp } from '../utils/contacto'
import MarcaEdificia from '../components/common/MarcaEdificia'
import SeccionRoles from '../components/landing/SeccionRoles'

// Portada de Edificia. Tiene DOS públicos y los atiende en este orden:
//   1. El administrador que evalúa comprar: el dolor que tiene hoy, cómo se ve el producto,
//      cómo se cotiza y un botón para hablar con una persona (siempre visible, también en móvil).
//   2. El residente o el equipo que ya es cliente: enlaces discretos al pie. Cada condominio
//      reparte su propio link /:condominioSlug; esta página NO manda a ninguno en particular.
//
// Lo que se promete acá es lo que el producto hace hoy. No hay cifras de clientes ni testimonios
// inventados. El precio "desde $65.000 CLP + IVA al mes por edificio" (evaluación especial desde 5
// edificios) lo definió el dueño del producto el 25-dic-2026; no cambiarlo sin que él lo indique.
// La comparación es contra
// la forma de trabajar de hoy (grupo de WhatsApp + Excel), no contra otro software: lo que
// otra empresa ofrece cambia y no se puede afirmar sin verificarlo en su sitio.

const CONTACTO = enlaceWhatsApp()
const CONTACTO_COTIZACION = enlaceWhatsApp(MENSAJE_COTIZACION)

const DOLORES = [
  {
    icono: MessagesSquare,
    titulo: 'El grupo de WhatsApp es un caos',
    texto: 'Los reportes se pierden entre fotos, memes y reclamos. Nadie sabe qué está resuelto ni quién lo atiende.',
  },
  {
    icono: FileSpreadsheet,
    titulo: 'Los gastos comunes viven en un Excel',
    texto: 'Comprobantes por correo, cobros a mano y vecinos preguntando "¿ya me llegó el pago?" cada fin de mes.',
  },
  {
    icono: Scale,
    titulo: 'La Ley 21.442 exige respaldo',
    texto: 'Mantenciones y certificaciones con fecha de vencimiento que nadie recuerda hasta que hay una fiscalización.',
  },
]

// Cada función de esta lista existe hoy en el producto. Los avisos por WhatsApp son los
// tres que manda bot/src/avisos.js: reporte resuelto, cobros emitidos y comprobante revisado.
const FUNCIONES = [
  {
    icono: Camera,
    titulo: 'Reportes con folio y foto',
    texto: 'El residente reporta desde su celular, sin crear cuenta ni instalar nada, y recibe un número de seguimiento.',
  },
  {
    icono: BellRing,
    titulo: 'Avisos por WhatsApp',
    texto: 'El vecino se entera cuando su reporte se resuelve, cuando salen los cobros del mes y cuando se revisa su comprobante.',
  },
  {
    icono: Wallet,
    titulo: 'Gastos comunes ordenados',
    texto: 'Cobros por unidad, comprobantes por revisar en un clic y un estado de cuenta privado para cada hogar.',
  },
  {
    icono: ShieldCheck,
    titulo: 'Ley 21.442 con semáforo',
    texto: 'Las mantenciones y certificaciones obligatorias, con alerta 60 días antes de que venzan.',
  },
  {
    icono: BookOpen,
    titulo: 'Reglamento que responde',
    texto: 'El vecino pregunta "¿puedo tener un perro?" y ve el artículo textual, sin interpretaciones.',
  },
  {
    icono: Users,
    titulo: 'Comité con acceso de lectura',
    texto: 'El Comité de Administración fiscaliza todo en tiempo real, sin poder modificar nada.',
  },  {
    icono: CalendarDays,
    titulo: 'Reservas sin planilla',
    texto: 'El vecino ve qué horarios del quincho o la sala están libres y reserva con el código de su unidad. Sin dobles reservas.',
  },
  {
    icono: ConciergeBell,
    titulo: 'Conserjería al día',
    texto: 'La conserjería ve sus tareas asignadas y quién reservó cada espacio, desde el celular.',
  },
]

const COMPARACION = [
  { tema: 'Reportes', antes: 'Se pierden en el grupo y nadie sabe en qué van', ahora: 'Folio, foto, responsable y estado visible' },
  { tema: 'Gastos comunes', antes: 'Transferencias y comprobantes revisados a mano', ahora: 'Cada hogar ve su cuenta y sube su comprobante' },
  { tema: 'Ley 21.442', antes: 'Fechas de vencimiento en la memoria o en un Excel', ahora: 'Semáforo y alerta 60 días antes' },
  { tema: 'Espacios comunes', antes: 'Un cuaderno en conserjería y reservas que chocan', ahora: 'Horarios libres a la vista y reserva en línea' },
  { tema: 'Comité', antes: 'Pide informes y espera la asamblea', ahora: 'Mira el panel cuando quiera, en modo lectura' },
  { tema: 'Residentes', antes: 'Una app más que nadie instala', ahora: 'Un enlace y WhatsApp, lo que ya usan' },
]

const PASOS = [
  { titulo: 'Te creamos tu condominio', texto: 'Cargamos tus torres, unidades y espacios comunes.' },
  { titulo: 'Cada hogar recibe su enlace', texto: 'Los vecinos reportan y consultan sin cuenta ni contraseña.' },
  { titulo: 'Tú gestionas desde un panel', texto: 'Asignas, resuelves y el residente se entera por WhatsApp.' },
]

const PREGUNTAS = [
  {
    p: '¿El residente tiene que instalar una app o crear una cuenta?',
    r: 'No. Reporta desde el navegador del celular con su enlace y consulta el estado por WhatsApp o con su número de seguimiento.',
  },
  {
    p: '¿Cómo se crea un reporte?',
    r: 'Desde el formulario web: el residente elige dónde ocurre (su unidad o un espacio común), qué pasa y adjunta una foto. El bot de WhatsApp avisa cuando se resuelve y responde consultas como "mis reportes".',
  },
  {
    p: '¿Sirve si administro varios edificios?',
    r: 'Sí. Desde el mismo usuario cambias de edificio y cada uno mantiene sus datos, su reglamento y su calendario de cumplimiento por separado.',
  },
  {
    p: '¿Cuánto cuesta?',
    r: 'Desde $65.000 CLP + IVA al mes por edificio. Desde 5 edificios hacemos una evaluación especial. Escríbenos por WhatsApp y te respondemos con una propuesta.',
  },
  {
    p: '¿Qué pasa con los datos de los residentes?',
    r: 'Se usan solo para la gestión del edificio y los avisos. La unidad de quien reporta nunca se publica. El detalle está en la política de privacidad.',
  },
  {
    p: '¿Puedo ver el producto antes de hablar con alguien?',
    r: 'Sí. La demo es navegable, usa datos ficticios y no guarda nada.',
  },
]

const ENLACES_PIE = [
  { to: '/ver-por-dentro', texto: 'Demo' },
  { to: '/estado', texto: 'Consultar un reporte' },
  { to: '/login', texto: 'Acceso del equipo' },
  { to: '/privacidad', texto: 'Privacidad' },
]

function BotonContacto({ className = '', href = CONTACTO, children = 'Agendar demo por WhatsApp' }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-6 font-medium text-white shadow-sm shadow-primary/30 transition hover:brightness-110 active:scale-[0.98] ${className}`}
    >
      <MessageCircle size={20} /> {children}
    </a>
  )
}

// Maqueta ilustrativa del aviso de "reporte resuelto" que manda el bot, con datos ficticios.
function MaquetaWhatsApp() {
  return (
    <div className="w-64 overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-xl">
      <div className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-sm font-bold">E</span>
        <div>
          <p className="text-sm font-semibold leading-tight">Edificia</p>
          <p className="text-[11px] text-white/70">Cuenta de empresa</p>
        </div>
      </div>
      <div className="space-y-2 bg-[#ece5dd] px-3 py-3 text-[13px]">
        <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-gray-800 shadow-sm">
          <p>Tu reporte <strong>482 173</strong> (ascensor detenido, Torre B) quedó <strong>resuelto</strong>.</p>
          <span className="mt-0.5 block text-right text-[10px] text-gray-500">10:31</span>
        </div>
        <div className="ml-auto max-w-[70%] rounded-2xl rounded-tr-sm bg-[#d9fdd3] px-3 py-2 text-gray-800 shadow-sm">
          Gracias, súper rápido 🙌
          <span className="mt-0.5 flex items-center justify-end gap-0.5 text-[10px] text-gray-500">
            10:33 <CheckCheck size={12} className="text-sky-500" />
          </span>
        </div>
      </div>
    </div>
  )
}

// Ilustración del panel del administrador, hecha en HTML (no una captura): se ve nítida en
// cualquier pantalla y no hay que regenerar imágenes cada vez que cambia el diseño. Reproduce la
// estructura real del panel —menú lateral, indicadores y cola del día— con datos ficticios.
function MaquetaPanel() {
  const menu = ['Inicio', 'Reportes', 'Gastos comunes', 'Ley 21.442', 'Reservas', 'Reglamento', 'Usuarios']
  const reportes = [
    { folio: '482 173', texto: 'Ascensor detenido · Torre B', estado: 'En curso', tono: 'bg-blue-50 text-blue-700' },
    { folio: '391 820', texto: 'Filtración en subterráneo', estado: 'Pendiente', tono: 'bg-amber-50 text-amber-800' },
    { folio: '275 044', texto: 'Luz quemada en el hall', estado: 'Resuelto', tono: 'bg-green-50 text-green-700' },
  ]
  return (
    <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl shadow-gray-900/10">
      <div className="flex items-center gap-1.5 border-b border-gray-100 bg-gray-50 px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-red-300" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
        <span className="h-2.5 w-2.5 rounded-full bg-green-300" />
        <span className="ml-3 truncate rounded-md bg-white px-3 py-0.5 text-[11px] text-gray-400 ring-1 ring-gray-200">edificia.web.app/panel</span>
      </div>
      <div className="flex text-left">
        <aside className="hidden w-40 shrink-0 border-r border-gray-100 bg-gray-50/60 p-3 sm:block">
          <p className="px-2 pb-3 text-xs font-bold text-primary">Edificia</p>
          <ul className="space-y-0.5 text-xs">
            {menu.map((item, i) => (
              <li key={item} className={`rounded-lg px-2 py-1.5 ${i === 0 ? 'bg-primary/10 font-semibold text-primary' : 'text-gray-500'}`}>
                {item}
              </li>
            ))}
          </ul>
        </aside>
        <div className="min-w-0 flex-1 p-4">
          <p className="text-[11px] text-gray-400">Condominio Parque Demo</p>
          <p className="text-sm font-bold text-gray-900">Resumen de hoy</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {[
              { k: 'Reportes abiertos', v: '7', d: '2 de gravedad alta' },
              { k: 'Cobrado del mes', v: '47%', d: '3 por revisar' },
              { k: 'Ley 21.442', v: '86%', d: '1 por vencer' },
            ].map(({ k, v, d }) => (
              <div key={k} className="rounded-xl border border-gray-100 p-2.5">
                <p className="truncate text-[10px] text-gray-500">{k}</p>
                <p className="text-lg font-bold tabular-nums text-gray-900">{v}</p>
                <p className="truncate text-[10px] text-gray-400">{d}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Para hoy</p>
          <ul className="mt-1.5 space-y-1.5">
            {reportes.map((r) => (
              <li key={r.folio} className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 px-2.5 py-2">
                <span className="min-w-0 truncate text-xs text-gray-700">
                  <span className="font-mono text-gray-400">{r.folio}</span> · {r.texto}
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${r.tono}`}>{r.estado}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

export default function LandingPage() {
  useEffect(() => {
    restaurarTemaPorDefecto()
  }, [])

  const anio = new Date().getFullYear()

  return (
    <div className="min-h-screen bg-white pb-24 text-gray-900 sm:pb-0">
      <header className="sticky top-0 z-20 border-b border-gray-200/70 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <MarcaEdificia />
          <nav aria-label="Secciones" className="hidden items-center gap-6 text-sm text-gray-600 md:flex">
            <a href="#producto" className="hover:text-primary">Producto</a>
            <a href="#comparacion" className="hover:text-primary">Por qué Edificia</a>
            <a href="#preguntas" className="hover:text-primary">Preguntas</a>
          </nav>
          <div className="flex items-center gap-4">
            <Link to="/estado" className="flex min-h-[40px] items-center gap-1 text-sm font-medium text-gray-700 hover:text-primary">
              <Home size={16} aria-hidden="true" /> Soy residente
            </Link>
            <Link to="/login" className="hidden min-h-[40px] items-center gap-1 text-sm text-gray-500 hover:text-primary sm:flex">
              <LogIn size={16} /> Acceso del equipo
            </Link>
            <BotonContacto className="!min-h-[40px] !px-4 text-sm">Pedir demo</BotonContacto>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden bg-gradient-to-b from-primary/[0.06] to-white">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-14 pt-10 sm:pt-16 lg:grid-cols-[1.05fr_1fr]">
            <div className="text-center lg:text-left">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-primary shadow-sm ring-1 ring-primary/15">
                <ShieldCheck size={14} /> Para administradores de condominios en Chile
              </p>
              <h1 className="mt-4 text-4xl font-extrabold leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.4rem]">
                Tu edificio al día, <span className="text-primary">sin perseguir a nadie</span>
              </h1>
              <p className="mx-auto mt-5 max-w-xl text-base text-gray-600 sm:text-lg lg:mx-0">
                Reportes de los residentes, gastos comunes y cumplimiento de la Ley 21.442 en un solo panel, con avisos
                por WhatsApp.
              </p>
              <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:flex-wrap sm:justify-center lg:justify-start">
                <BotonContacto className="w-full sm:w-auto" />
                <Link
                  to="/ver-por-dentro"
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-gray-300 bg-white px-6 font-medium text-gray-800 transition hover:border-primary hover:text-primary sm:w-auto"
                >
                  <Eye size={20} /> Probar la demo
                </Link>
              </div>
              <ul className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-gray-600 lg:justify-start">
                {['Sin app para los residentes', 'Avisos por WhatsApp', 'Ley 21.442 incluida'].map((t) => (
                  <li key={t} className="flex items-center gap-1.5">
                    <Check size={16} className="text-estado-bueno" /> {t}
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative mx-auto w-full max-w-xl">
              <MaquetaPanel />
              <div className="absolute -bottom-20 -left-4 hidden sm:block lg:-left-12">
                <MaquetaWhatsApp />
              </div>
              <p className="mt-3 text-center text-xs text-gray-400 sm:mt-6 sm:pl-64 sm:text-right">Ilustración con datos ficticios.</p>
            </div>
          </div>
        </section>

        {/* El problema */}
        <section aria-label="El problema de hoy" className="border-y border-gray-100 bg-gray-50">
          <div className="mx-auto max-w-6xl px-5 py-14">
            <h2 className="text-center text-2xl font-bold sm:text-3xl">Administrar así desgasta</h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {DOLORES.map(({ icono: Icono, titulo, texto }) => (
                <div key={titulo} className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-gray-100">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-50">
                    <Icono size={22} className="text-estado-critico" />
                  </span>
                  <h3 className="mt-4 font-semibold">{titulo}</h3>
                  <p className="mt-1 text-sm text-gray-600">{texto}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Funciones */}
        <section id="producto" aria-label="Qué resuelve" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-16">
          <p className="text-center text-sm font-semibold uppercase tracking-wide text-primary">Todo en un solo lugar</p>
          <h2 className="mx-auto mt-2 max-w-2xl text-center text-2xl font-bold sm:text-3xl">
            Una herramienta para la administración, el comité y los vecinos
          </h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FUNCIONES.map(({ icono: Icono, titulo, texto }) => (
              <div key={titulo} className="rounded-2xl border border-gray-200 bg-white p-6 transition hover:border-primary/40 hover:shadow-md">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
                  <Icono size={22} className="text-primary" />
                </span>
                <h3 className="mt-4 font-semibold">{titulo}</h3>
                <p className="mt-1 text-sm text-gray-600">{texto}</p>
              </div>
            ))}
          </div>
          <div className="mt-8 flex justify-center">
            <p className="flex items-center gap-2 rounded-full bg-gray-50 px-4 py-2 text-center text-sm text-gray-600 ring-1 ring-gray-200">
              <FileDown size={16} className="shrink-0 text-primary" /> Y un informe de gestión en PDF para el comité, en un clic.
            </p>
          </div>
        </section>

        {/* Qué resuelve para cada rol */}
        <SeccionRoles maquetaResidente={<MaquetaWhatsApp />} />

        {/* Comparación con la forma de trabajar de hoy */}
        <section id="comparacion" aria-label="Por qué Edificia" className="scroll-mt-20 border-y border-gray-100 bg-gray-50">
          <div className="mx-auto max-w-4xl px-5 py-16">
            <h2 className="text-center text-2xl font-bold sm:text-3xl">Lo mismo de siempre, pero ordenado</h2>
            <p className="mx-auto mt-3 max-w-xl text-center text-gray-600">
              Tus vecinos siguen usando WhatsApp. Lo que cambia es que del otro lado queda un registro.
            </p>
            <div className="mt-8 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-200">
              <div className="hidden grid-cols-[9rem_1fr_1fr] border-b border-gray-100 bg-gray-50 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500 sm:grid">
                <span />
                <span>Hoy</span>
                <span className="text-primary">Con Edificia</span>
              </div>
              <ul className="divide-y divide-gray-100">
                {COMPARACION.map(({ tema, antes, ahora }) => (
                  <li key={tema} className="grid gap-2 px-5 py-4 sm:grid-cols-[9rem_1fr_1fr] sm:items-center sm:gap-4">
                    <span className="font-semibold text-gray-900">{tema}</span>
                    <span className="flex items-start gap-2 text-sm text-gray-500">
                      <X size={16} className="mt-0.5 shrink-0 text-estado-critico" /> {antes}
                    </span>
                    <span className="flex items-start gap-2 text-sm text-gray-800">
                      <Check size={16} className="mt-0.5 shrink-0 text-estado-bueno" /> {ahora}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Cómo empezamos */}
        <section aria-label="Cómo funciona" className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="text-center text-2xl font-bold sm:text-3xl">Cómo empezamos</h2>
          <ol className="mt-10 grid gap-4 sm:grid-cols-3">
            {PASOS.map(({ titulo, texto }, i) => (
              <li key={titulo} className="rounded-2xl border border-gray-200 bg-white p-6">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-sm font-bold text-white">
                  {i + 1}
                </span>
                <h3 className="mt-4 font-semibold">{titulo}</h3>
                <p className="mt-1 text-sm text-gray-600">{texto}</p>
              </li>
            ))}
          </ol>
          <div className="mt-8 flex justify-center">
            <Link to="/ver-por-dentro" className="inline-flex min-h-[44px] items-center gap-1.5 font-medium text-primary hover:underline">
              Recorrer la demo paso a paso <ArrowRight size={16} />
            </Link>
          </div>
        </section>

        {/* Precio */}
        <section aria-label="Precio" className="px-5 pb-16">
          <div className="mx-auto max-w-4xl rounded-3xl bg-gradient-to-br from-primary to-primary-dark px-6 py-12 text-center text-white shadow-xl shadow-primary/20">
            <h2 className="text-2xl font-bold sm:text-3xl">Desde $65.000 CLP + IVA / mes por edificio</h2>
            <dl className="mx-auto mt-7 grid max-w-xl gap-3 text-left sm:grid-cols-2">
              <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/20">
                <dt className="text-sm font-semibold">1 a 4 edificios</dt>
                <dd className="mt-1 text-sm text-white/85">Desde $65.000 CLP + IVA al mes por cada edificio.</dd>
              </div>
              <div className="rounded-2xl bg-white/15 p-4 ring-1 ring-white/40">
                <dt className="text-sm font-semibold">5 o más edificios</dt>
                <dd className="mt-1 text-sm text-white/85">Evaluación especial: cuéntanos tu cartera y armamos la propuesta.</dd>
              </div>
            </dl>
            <p className="mx-auto mt-4 max-w-xl text-sm text-white/85">
              Te confirmamos el valor exacto en la propuesta, que te respondemos por WhatsApp.
            </p>
            <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <a
                href={CONTACTO_COTIZACION}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-white px-6 font-semibold text-primary transition hover:bg-white/90 active:scale-[0.98] sm:w-max"
              >
                <MessageCircle size={20} /> Pedir cotización
              </a>
              <Link
                to="/ver-por-dentro"
                className="flex min-h-[48px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-6 font-medium text-white ring-1 ring-white/50 transition hover:bg-white/10 sm:w-max"
              >
                <Eye size={20} /> Ver la demo
              </Link>
            </div>
          </div>
        </section>

        {/* Preguntas */}
        <section id="preguntas" aria-label="Preguntas frecuentes" className="mx-auto max-w-3xl scroll-mt-20 px-5 pb-16">
          <h2 className="text-center text-2xl font-bold sm:text-3xl">Preguntas frecuentes</h2>
          <div className="mt-8 space-y-3">
            {PREGUNTAS.map(({ p, r }) => (
              <details key={p} className="group rounded-xl border border-gray-200 bg-white p-4 transition open:shadow-sm">
                <summary className="flex min-h-[32px] cursor-pointer list-none items-center justify-between gap-3 font-medium">
                  {p}
                  <ArrowRight size={16} className="shrink-0 text-gray-400 transition-transform group-open:rotate-90" />
                </summary>
                <p className="mt-2 text-sm text-gray-600">{r}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-gray-200 bg-gray-50">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <MarcaEdificia />
            <p className="mt-3 max-w-xs text-sm text-gray-500">
              Reportes, gastos comunes y cumplimiento de la Ley 21.442 para condominios y edificios en Chile.
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-900">Contacto</p>
            <ul className="mt-3 space-y-2 text-sm text-gray-500">
              <li>
                <a href={CONTACTO} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 hover:text-primary">
                  <MessageCircle size={14} /> WhatsApp +56 9 8654 1306
                </a>
              </li>
              <li>
                <a href={`mailto:${CORREO_CONTACTO}`} className="flex items-center gap-1.5 hover:text-primary">
                  <Mail size={14} /> {CORREO_CONTACTO}
                </a>
              </li>
            </ul>
          </div>
          <nav aria-label="Enlaces">
            <p className="text-sm font-semibold text-gray-900">Edificia</p>
            <ul className="mt-3 space-y-2 text-sm text-gray-500">
              {ENLACES_PIE.map(({ to, texto }) => (
                <li key={to}>
                  <Link to={to} className="hover:text-primary">{texto}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="border-t border-gray-200">
          <p className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-4 text-xs text-gray-400">
            <span>© {anio} {EMPRESA}</span>
            <Link to="/estado" className="flex items-center gap-1 hover:text-primary">
              <Search size={12} /> ¿Ya reportaste? Consulta tu ticket
            </Link>
          </p>
        </div>
      </footer>

      {/* Móvil: el contacto queda siempre al alcance del pulgar. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 p-3 backdrop-blur sm:hidden">
        <BotonContacto className="w-full" />
      </div>
    </div>
  )
}
