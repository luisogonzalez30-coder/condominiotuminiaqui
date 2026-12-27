import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BellRing,
  BookOpen,
  CalendarDays,
  Camera,
  Check,
  ConciergeBell,
  Eye,
  FileDown,
  FileSpreadsheet,
  Home,
  LogIn,
  Mail,
  Plus,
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
import HeroEscena from '../components/landing/HeroEscena'
import { MaquetaConciliar, MaquetaPagos, MaquetaPanel, MaquetaWhatsApp } from '../components/landing/MaquetasProducto'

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

// Botón de contacto. `tono`: "claro" sobre fondos oscuros (hero, precio), "oscuro" sobre papel.
const TONOS_BOTON = {
  oscuro: 'bg-noche text-white shadow-[0_1px_0_rgb(255_255_255/0.08)_inset,0_8px_24px_-8px_rgb(14_16_21/0.5)] hover:bg-noche/90',
  claro: 'bg-white text-noche shadow-[0_8px_30px_-10px_rgb(0_0_0/0.6)] hover:bg-papel',
}

function BotonContacto({ className = '', href = CONTACTO, tono = 'oscuro', children = 'Agendar demo por WhatsApp' }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-full px-6 text-[15px] font-medium transition duration-300 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-bronce/60 focus-visible:ring-offset-2 focus-visible:ring-offset-noche ${TONOS_BOTON[tono]} ${className}`}
    >
      <MessageCircle size={18} aria-hidden="true" /> {children}
    </a>
  )
}

// Encabezado de sección: antetítulo en versalitas bronce, título con interletra apretada y
// bajada opcional. Una sola pieza para que todas las secciones tengan la misma jerarquía.
function Encabezado({ antetitulo, titulo, bajada, claro = false, className = '' }) {
  return (
    <div className={`mx-auto max-w-2xl text-center ${className}`}>
      {antetitulo && (
        <p data-revelar className={`revelar text-[11px] font-medium uppercase tracking-[0.24em] ${claro ? 'text-bronce-claro' : 'text-bronce'}`}>
          {antetitulo}
        </p>
      )}
      <h2
        data-revelar
        className={`revelar mt-3 text-3xl font-semibold tracking-[-0.02em] sm:text-4xl ${claro ? 'text-white' : 'text-tinta-fuerte'}`}
        style={{ '--retraso': '60ms' }}
      >
        {titulo}
      </h2>
      {bajada && (
        <p
          data-revelar
          className={`revelar mx-auto mt-4 max-w-xl text-[15px] leading-relaxed ${claro ? 'text-white/60' : 'text-tinta-suave'}`}
          style={{ '--retraso': '120ms' }}
        >
          {bajada}
        </p>
      )}
    </div>
  )
}

// Un solo IntersectionObserver para toda la portada: marca .revelado en cada [data-revelar]
// cuando entra en pantalla y deja de observarlo. Sin IntersectionObserver (o con movimiento
// reducido) todo se muestra de inmediato: el contenido nunca queda oculto.
function useRevelarAlScroll(raiz) {
  useEffect(() => {
    const nodos = raiz.current?.querySelectorAll('[data-revelar]') ?? []
    const reducido = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducido || !('IntersectionObserver' in window)) {
      nodos.forEach((n) => n.classList.add('revelado'))
      return undefined
    }
    const observador = new IntersectionObserver(
      (entradas) => {
        for (const e of entradas) {
          if (!e.isIntersecting) continue
          e.target.classList.add('revelado')
          observador.unobserve(e.target)
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    )
    nodos.forEach((n) => observador.observe(n))
    return () => observador.disconnect()
  }, [raiz])
}

// Borde que sigue al puntero en las tarjetas .brillo. Un solo listener delegado; solo con
// mouse (en táctil no hay hover y el efecto no aporta).
function useBrilloTarjetas(raiz) {
  useEffect(() => {
    const nodo = raiz.current
    if (!nodo) return undefined
    const mover = (e) => {
      if (e.pointerType !== 'mouse') return
      const tarjeta = e.target.closest?.('.brillo')
      if (!tarjeta) return
      const caja = tarjeta.getBoundingClientRect()
      tarjeta.style.setProperty('--px', `${e.clientX - caja.left}px`)
      tarjeta.style.setProperty('--py', `${e.clientY - caja.top}px`)
    }
    nodo.addEventListener('pointermove', mover, { passive: true })
    return () => nodo.removeEventListener('pointermove', mover)
  }, [raiz])
}

export default function LandingPage() {
  const raiz = useRef(null)
  useRevelarAlScroll(raiz)
  useBrilloTarjetas(raiz)

  useEffect(() => {
    restaurarTemaPorDefecto()
  }, [])

  const anio = new Date().getFullYear()

  return (
    <div ref={raiz} className="min-h-screen bg-papel pb-24 text-tinta sm:pb-0">
      <header className="fixed inset-x-0 top-0 z-30 border-b border-white/[0.08] bg-noche/80 backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3">
          <MarcaEdificia clara />
          <nav aria-label="Secciones" className="hidden items-center gap-7 text-[13px] text-white/60 md:flex">
            <a href="#producto" className="transition-colors hover:text-white">Producto</a>
            <a href="#comparacion" className="transition-colors hover:text-white">Por qué Edificia</a>
            <a href="#precio" className="transition-colors hover:text-white">Precio</a>
            <a href="#preguntas" className="transition-colors hover:text-white">Preguntas</a>
          </nav>
          <div className="flex items-center gap-4">
            <Link to="/estado" className="flex min-h-[40px] items-center gap-1.5 text-[13px] font-medium text-white/80 transition-colors hover:text-white">
              <Home size={15} aria-hidden="true" /> Soy residente
            </Link>
            <Link to="/login" className="hidden min-h-[40px] items-center gap-1.5 text-[13px] text-white/55 transition-colors hover:text-white sm:flex">
              <LogIn size={15} aria-hidden="true" /> Acceso del equipo
            </Link>
            <BotonContacto tono="claro" className="hidden !min-h-[38px] !px-4 !text-[13px] sm:flex">Pedir demo</BotonContacto>
          </div>
        </div>
      </header>

      <main>
        {/* Hero: escena arquitectónica a sangre, titular en el espacio negativo de la izquierda. */}
        <section className="relative isolate flex min-h-[640px] items-end overflow-hidden bg-noche pt-24 text-white sm:min-h-[760px] lg:min-h-[820px]">
          <HeroEscena />
          <div className="relative mx-auto w-full max-w-6xl px-5 pb-44 sm:pb-56">
            <div className="max-w-2xl">
              <p data-revelar className="revelar inline-flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.2em] text-bronce-claro sm:text-[11px] sm:tracking-[0.24em]">
                <span className="hidden h-px w-8 bg-bronce-claro/60 sm:block" aria-hidden="true" /> Administración de condominios · Chile
              </p>
              <h1
                data-revelar
                className="revelar mt-6 text-[2.6rem] font-semibold leading-[1.04] tracking-[-0.035em] sm:text-6xl lg:text-[4.6rem]"
                style={{ '--retraso': '80ms' }}
              >
                Tu edificio al día, <span className="text-white/55">sin perseguir a nadie.</span>
              </h1>
              <p
                data-revelar
                className="revelar mt-6 max-w-lg text-base leading-relaxed text-white/70 sm:text-lg"
                style={{ '--retraso': '160ms' }}
              >
                Reportes de los residentes, gastos comunes y cumplimiento de la Ley 21.442 en un solo panel, con avisos
                por WhatsApp.
              </p>
              <div data-revelar className="revelar mt-9 flex flex-col gap-3 sm:flex-row" style={{ '--retraso': '240ms' }}>
                <BotonContacto tono="claro" className="w-full sm:w-auto" />
                <Link
                  to="/ver-por-dentro"
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full px-6 text-[15px] font-medium text-white ring-1 ring-inset ring-white/25 transition duration-300 hover:bg-white/[0.06] hover:ring-white/45 focus:outline-none focus-visible:ring-2 focus-visible:ring-bronce/60 sm:w-auto"
                >
                  <Eye size={18} aria-hidden="true" /> Probar la demo
                </Link>
              </div>
              <ul data-revelar className="revelar mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-white/55" style={{ '--retraso': '320ms' }}>
                {['Sin app para los residentes', 'Avisos por WhatsApp', 'Ley 21.442 incluida'].map((t) => (
                  <li key={t} className="flex items-center gap-1.5">
                    <Check size={14} className="text-bronce-claro" aria-hidden="true" /> {t}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Producto: las maquetas en cristal sobre un fondo ambiental oscuro, montadas sobre el
            borde del hero para dar profundidad. */}
        <section id="producto" aria-label="El producto" className="grano relative scroll-mt-20 bg-noche pb-20 text-white sm:pb-28">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute -left-40 top-10 h-[520px] w-[520px] rounded-full bg-[#b98a6f]/[0.16] blur-[120px]" />
            <div className="absolute -right-32 top-72 h-[480px] w-[480px] rounded-full bg-[#4a5578]/[0.22] blur-[120px]" />
          </div>
          <div className="relative mx-auto -mt-36 max-w-6xl px-5 sm:-mt-44">
            <div data-revelar className="revelar mx-auto max-w-4xl">
              <MaquetaPanel />
            </div>
            <div className="mx-auto mt-6 grid max-w-5xl gap-6 lg:grid-cols-2">
              <div data-revelar className="revelar" style={{ '--retraso': '80ms' }}>
                <MaquetaConciliar />
                <p className="mt-3 px-2 text-[13px] leading-relaxed text-white/55">
                  <span className="font-medium text-white/85">Conciliar.</span> Sube la cartola del banco y Edificia propone qué
                  abono paga cada cobro.
                </p>
              </div>
              <div data-revelar className="revelar" style={{ '--retraso': '160ms' }}>
                <MaquetaPagos />
                <p className="mt-3 px-2 text-[13px] leading-relaxed text-white/55">
                  <span className="font-medium text-white/85">Pagos y WhatsApp.</span> Cada cobro pasa de por pagar a pagado, y el
                  vecino se entera en cada paso.
                </p>
              </div>
            </div>
            <p className="mt-8 text-center text-xs text-white/35">Ilustraciones con datos ficticios.</p>
          </div>
        </section>

        {/* El problema */}
        <section aria-label="El problema de hoy" className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
          <Encabezado antetitulo="El punto de partida" titulo="Administrar así desgasta" />
          <div className="mt-12 grid gap-px overflow-hidden rounded-3xl bg-noche/[0.08] ring-1 ring-noche/[0.08] sm:grid-cols-3">
            {DOLORES.map(({ icono: Icono, titulo, texto }, i) => (
              <div key={titulo} data-revelar className="revelar bg-papel p-8" style={{ '--retraso': `${i * 80}ms` }}>
                <Icono size={20} strokeWidth={1.6} className="text-estado-critico/80" aria-hidden="true" />
                <h3 className="mt-6 text-[17px] font-semibold tracking-[-0.01em] text-tinta-fuerte">{titulo}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-tinta-suave">{texto}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Funciones */}
        <section aria-label="Qué resuelve" className="border-t border-noche/[0.06] bg-white">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
            <Encabezado antetitulo="Todo en un solo lugar" titulo="Una herramienta para la administración, el comité y los vecinos" />
            <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FUNCIONES.map(({ icono: Icono, titulo, texto }, i) => (
                <div
                  key={titulo}
                  data-revelar
                  className="revelar brillo rounded-2xl bg-papel/60 p-6 ring-1 ring-noche/[0.07] transition-[background-color,box-shadow] duration-500 hover:bg-white hover:shadow-[0_24px_48px_-24px_rgb(14_16_21/0.18)]"
                  style={{ '--retraso': `${(i % 4) * 60}ms` }}
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white ring-1 ring-noche/[0.08]">
                    <Icono size={19} strokeWidth={1.7} className="text-tinta-fuerte" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 font-semibold tracking-[-0.01em] text-tinta-fuerte">{titulo}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-tinta-suave">{texto}</p>
                </div>
              ))}
            </div>
            <div className="mt-10 flex justify-center">
              <p className="flex items-center gap-2 rounded-full bg-papel px-4 py-2 text-center text-sm text-tinta-suave ring-1 ring-noche/[0.07]">
                <FileDown size={15} className="shrink-0 text-bronce" aria-hidden="true" /> Y un informe de gestión en PDF para el comité, en un clic.
              </p>
            </div>
          </div>
        </section>

        {/* Qué resuelve para cada rol */}
        <SeccionRoles maquetaResidente={<MaquetaWhatsApp />} />

        {/* Comparación con la forma de trabajar de hoy */}
        <section id="comparacion" aria-label="Por qué Edificia" className="scroll-mt-20 border-y border-noche/[0.06] bg-white">
          <div className="mx-auto max-w-4xl px-5 py-20 sm:py-28">
            <Encabezado
              antetitulo="Por qué Edificia"
              titulo="Lo mismo de siempre, pero ordenado"
              bajada="Tus vecinos siguen usando WhatsApp. Lo que cambia es que del otro lado queda un registro."
            />
            <div data-revelar className="revelar mt-12 overflow-hidden rounded-3xl bg-papel/50 ring-1 ring-noche/[0.08]">
              <div className="hidden grid-cols-[9rem_1fr_1fr] border-b border-noche/[0.07] px-6 py-3.5 text-[11px] font-medium uppercase tracking-[0.18em] text-tinta-tenue sm:grid">
                <span />
                <span>Hoy</span>
                <span className="text-bronce">Con Edificia</span>
              </div>
              <ul className="divide-y divide-noche/[0.06]">
                {COMPARACION.map(({ tema, antes, ahora }) => (
                  <li key={tema} className="grid gap-2 px-6 py-5 sm:grid-cols-[9rem_1fr_1fr] sm:items-center sm:gap-5">
                    <span className="font-semibold text-tinta-fuerte">{tema}</span>
                    <span className="flex items-start gap-2 text-sm text-tinta-suave">
                      <X size={15} className="mt-0.5 shrink-0 text-tinta-tenue" aria-hidden="true" /> {antes}
                    </span>
                    <span className="flex items-start gap-2 text-sm text-tinta-fuerte">
                      <Check size={15} className="mt-0.5 shrink-0 text-estado-bueno" aria-hidden="true" /> {ahora}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Cómo empezamos */}
        <section aria-label="Cómo funciona" className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
          <Encabezado antetitulo="Puesta en marcha" titulo="Cómo empezamos" />
          <ol className="mt-14 grid gap-10 sm:grid-cols-3 sm:gap-6">
            {PASOS.map(({ titulo, texto }, i) => (
              <li key={titulo} data-revelar className="revelar border-t border-noche/[0.12] pt-6" style={{ '--retraso': `${i * 80}ms` }}>
                <span className="font-mono text-xs tabular-nums text-bronce">0{i + 1}</span>
                <h3 className="mt-3 text-[17px] font-semibold tracking-[-0.01em] text-tinta-fuerte">{titulo}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-tinta-suave">{texto}</p>
              </li>
            ))}
          </ol>
          <div className="mt-12 flex justify-center">
            <Link
              to="/ver-por-dentro"
              className="inline-flex min-h-[44px] items-center gap-1.5 font-medium text-tinta-fuerte underline decoration-bronce/50 underline-offset-4 transition hover:decoration-bronce"
            >
              Recorrer la demo paso a paso <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Precio. El ancla "Desde $65.000 CLP + IVA / mes por edificio" la fijó el dueño del
            producto: no cambiar el texto sin que él lo indique. */}
        <section id="precio" aria-label="Precio" className="scroll-mt-20 px-5 pb-20 sm:pb-28">
          <div data-revelar className="revelar grano relative mx-auto max-w-4xl overflow-hidden rounded-[32px] bg-noche px-6 py-14 text-center text-white ring-1 ring-white/10 sm:px-12">
            <div aria-hidden="true" className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[36rem] -translate-x-1/2 rounded-full bg-[#b98a6f]/20 blur-[100px]" />
            <p className="relative text-[11px] font-medium uppercase tracking-[0.24em] text-bronce-claro">Precio</p>
            <h2 className="relative mt-4 text-3xl font-semibold tracking-[-0.025em] sm:text-[2.6rem] sm:leading-tight">
              Desde $65.000 CLP + IVA / mes por edificio
            </h2>
            <dl className="relative mx-auto mt-10 grid max-w-xl gap-3 text-left sm:grid-cols-2">
              <div className="cristal rounded-2xl p-5">
                <dt className="text-sm font-semibold">1 a 4 edificios</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-white/65">Desde $65.000 CLP + IVA al mes por cada edificio.</dd>
              </div>
              <div className="cristal rounded-2xl p-5 ring-1 ring-bronce-claro/30">
                <dt className="text-sm font-semibold">5 o más edificios</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-white/65">Evaluación especial: cuéntanos tu cartera y armamos la propuesta.</dd>
              </div>
            </dl>
            <p className="relative mx-auto mt-6 max-w-xl text-sm text-white/55">
              Te confirmamos el valor exacto en la propuesta, que te respondemos por WhatsApp.
            </p>
            <div className="relative mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <BotonContacto tono="claro" href={CONTACTO_COTIZACION} className="w-full sm:w-auto">Pedir cotización</BotonContacto>
              <Link
                to="/ver-por-dentro"
                className="flex min-h-[48px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full px-6 text-[15px] font-medium text-white ring-1 ring-inset ring-white/25 transition duration-300 hover:bg-white/[0.06] hover:ring-white/45 sm:w-auto"
              >
                <Eye size={18} aria-hidden="true" /> Ver la demo
              </Link>
            </div>
          </div>
        </section>

        {/* Preguntas */}
        <section id="preguntas" aria-label="Preguntas frecuentes" className="mx-auto max-w-3xl scroll-mt-20 px-5 pb-24">
          <Encabezado antetitulo="Preguntas" titulo="Preguntas frecuentes" />
          <div className="mt-12 divide-y divide-noche/[0.08] border-y border-noche/[0.08]">
            {PREGUNTAS.map(({ p, r }) => (
              <details key={p} className="group py-1">
                <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium text-tinta-fuerte">
                  {p}
                  <Plus size={16} className="shrink-0 text-tinta-tenue transition-transform duration-300 group-open:rotate-45" aria-hidden="true" />
                </summary>
                <p className="pb-5 pr-8 text-[15px] leading-relaxed text-tinta-suave">{r}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="grano relative bg-noche text-white/55">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <MarcaEdificia clara />
            <p className="mt-4 max-w-xs text-sm leading-relaxed">
              Reportes, gastos comunes y cumplimiento de la Ley 21.442 para condominios y edificios en Chile.
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-white/80">Contacto</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <a href={CONTACTO} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 transition-colors hover:text-white">
                  <MessageCircle size={14} aria-hidden="true" /> WhatsApp +56 9 8654 1306
                </a>
              </li>
              <li>
                <a href={`mailto:${CORREO_CONTACTO}`} className="flex items-center gap-1.5 transition-colors hover:text-white">
                  <Mail size={14} aria-hidden="true" /> {CORREO_CONTACTO}
                </a>
              </li>
            </ul>
          </div>
          <nav aria-label="Enlaces">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-white/80">Edificia</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {ENLACES_PIE.map(({ to, texto }) => (
                <li key={to}>
                  <Link to={to} className="transition-colors hover:text-white">{texto}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="border-t border-white/[0.08]">
          <p className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-5 text-xs text-white/40">
            <span>© {anio} {EMPRESA}</span>
            <Link to="/estado" className="flex items-center gap-1 transition-colors hover:text-white">
              <Search size={12} aria-hidden="true" /> ¿Ya reportaste? Consulta tu ticket
            </Link>
          </p>
        </div>
      </footer>

      {/* Móvil: el contacto queda siempre al alcance del pulgar. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-noche/80 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] backdrop-blur-xl sm:hidden">
        <BotonContacto tono="claro" className="w-full" />
      </div>
    </div>
  )
}
