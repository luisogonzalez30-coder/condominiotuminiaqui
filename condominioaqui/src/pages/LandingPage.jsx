import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Camera,
  CheckCheck,
  Eye,
  FileSpreadsheet,
  LogIn,
  MessageCircle,
  MessagesSquare,
  Scale,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react'
import { restaurarTemaPorDefecto } from '../utils/tema'
import { CONTACTO } from '../utils/contacto'

// Portada de Edificia. Tiene DOS públicos y los atiende en este orden:
//   1. El administrador que evalúa comprar: el dolor que tiene hoy, cómo se ve el producto,
//      cómo se cotiza y un botón para hablar con una persona (siempre visible, también en móvil).
//   2. El residente o el equipo que ya es cliente: enlaces discretos al pie. Cada condominio
//      reparte su propio link /:condominioSlug; esta página NO manda a ninguno en particular.
//
// Lo que se promete acá es lo que el producto hace hoy. El bot de WhatsApp avisa y consulta el
// estado de un reporte; el reporte en sí se crea desde el formulario web. No hay cifras de
// clientes inventadas. El precio "desde $65.000 CLP + IVA al mes por edificio" (evaluación especial desde 5
// edificios) lo definió el dueño del producto el 25-dic-2026; no cambiarlo sin que él lo indique.

// Capturas reales del panel con datos ficticios. Se regeneran con `npm run capturas:landing`
// cuando cambie el diseño del panel (ver RETOMAR-AQUI.md).
function Captura({ archivo, ancho, alto, alt, className = '' }) {
  return (
    <img
      src={`/capturas/${archivo}.webp`}
      width={ancho}
      height={alto}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={`h-auto w-full rounded-xl border border-gray-200 shadow-md ${className}`}
    />
  )
}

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

const BENEFICIOS = [
  {
    icono: Camera,
    titulo: 'Reportes sin fricción',
    texto: 'El residente reporta con foto desde su celular, sin crear cuenta ni instalar nada, y recibe su número de seguimiento.',
  },
  {
    icono: Wallet,
    titulo: 'Gastos comunes ordenados',
    texto: 'Cobros por unidad, comprobantes de pago por revisar y avisos por WhatsApp. Cada hogar ve solo su estado de cuenta.',
  },
  {
    icono: ShieldCheck,
    titulo: 'Al día con la Ley 21.442',
    texto: 'Calendario de mantenciones y certificaciones obligatorias, y el reglamento consultable por los residentes.',
  },
]

const PASOS = [
  'Te creamos tu condominio con sus torres y unidades.',
  'Cada hogar recibe su enlace; los vecinos reportan y consultan sin cuenta.',
  'Tú gestionas todo desde un panel y el residente se entera por WhatsApp.',
]

const PREGUNTAS = [
  {
    p: '¿El residente tiene que instalar una app o crear una cuenta?',
    r: 'No. Reporta desde el navegador del celular con su enlace y consulta el estado por WhatsApp o con su número de seguimiento.',
  },
  {
    p: '¿Cómo se crea un reporte?',
    r: 'Desde el formulario web, con foto y ubicación. El bot de WhatsApp avisa cuando cambia el estado y responde consultas como "mis reportes".',
  },
  {
    p: '¿Cuánto cuesta?',
    r: 'Desde $65.000 CLP + IVA al mes por edificio. Desde 5 edificios hacemos una evaluación especial. Escríbenos por WhatsApp y te respondemos con una propuesta.',
  },
  {
    p: '¿Qué pasa con los datos de los residentes?',
    r: 'Se usan solo para la gestión del edificio y los avisos. El detalle está en la política de privacidad.',
  },
  {
    p: '¿Puedo ver el producto antes de hablar con alguien?',
    r: 'Sí. La demo es navegable, usa datos ficticios y no guarda nada.',
  },
]

const ENLACES_PIE = [
  { to: '/estado', icono: Search, texto: '¿Ya reportaste? Consulta tu ticket' },
  { to: '/login', icono: LogIn, texto: 'Acceso del equipo' },
  { to: '/privacidad', texto: 'Privacidad' },
]

function BotonContacto({ className = '', children = 'Agendar demo por WhatsApp' }) {
  return (
    <a
      href={CONTACTO}
      target="_blank"
      rel="noopener noreferrer"
      className={`flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-6 font-medium text-white shadow-sm transition hover:brightness-110 active:scale-[0.98] ${className}`}
    >
      <MessageCircle size={20} /> {children}
    </a>
  )
}

// Maqueta ilustrativa del bot. Usa los mismos textos que el bot envía de verdad
// ("Tus últimos reportes…") con los datos ficticios de la demo.
function MaquetaWhatsApp() {
  return (
    <figure aria-label="Ejemplo de conversación con el bot de Edificia" className="mx-auto w-full max-w-sm">
      <div className="overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-xl">
        <div className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-sm font-bold">E</span>
          <div>
            <p className="text-sm font-semibold leading-tight">Edificia</p>
            <p className="text-xs text-white/70">Cuenta de empresa</p>
          </div>
        </div>
        <div className="space-y-2 bg-[#ece5dd] px-3 py-4 text-sm">
          <div className="ml-auto max-w-[70%] rounded-2xl rounded-tr-sm bg-[#d9fdd3] px-3 py-2 text-gray-800 shadow-sm">
            mis reportes
            <span className="mt-0.5 flex items-center justify-end gap-0.5 text-[10px] text-gray-500">
              10:31 <CheckCheck size={12} className="text-sky-500" />
            </span>
          </div>
          <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-gray-800 shadow-sm">
            <p className="font-medium">Tus últimos reportes:</p>
            <ul className="mt-1 space-y-0.5">
              <li>• 898 108 — Otro</li>
              <li>• 784 636 — Alcantarillado</li>
            </ul>
            <p className="mt-1 text-gray-500">Detalle en edificia.web.app/demo/estado</p>
            <span className="mt-0.5 block text-right text-[10px] text-gray-500">10:31</span>
          </div>
        </div>
      </div>
      <figcaption className="mt-2 text-center text-xs text-gray-500">Ejemplo con datos ficticios de la demo.</figcaption>
    </figure>
  )
}

export default function LandingPage() {
  useEffect(() => {
    restaurarTemaPorDefecto()
  }, [])

  return (
    <div className="min-h-screen bg-gray-50 pb-24 text-gray-900 sm:pb-0">
      <header className="sticky top-0 z-20 border-b border-gray-200/70 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-3">
          <span className="text-lg font-bold text-primary">Edificia</span>
          <div className="flex items-center gap-4">
            <Link to="/login" className="hidden min-h-[40px] items-center gap-1 text-sm text-gray-500 hover:text-primary sm:flex">
              <LogIn size={16} /> Acceso del equipo
            </Link>
            <BotonContacto className="!min-h-[40px] !px-4 text-sm">Pedir demo</BotonContacto>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-5xl items-center gap-10 px-5 py-10 sm:py-16 lg:grid-cols-2">
          <div className="text-center lg:text-left">
            <p className="text-sm font-medium text-primary">Para administradores de condominios en Chile</p>
            <h1 className="mt-2 text-3xl font-bold leading-tight sm:text-5xl">Tu edificio al día, sin perseguir a nadie</h1>
            <p className="mx-auto mt-4 max-w-xl text-base text-gray-600 sm:text-lg lg:mx-0">
              Reportes de los residentes, gastos comunes y cumplimiento de la Ley 21.442 en un solo panel, con avisos
              por WhatsApp.
            </p>
            <div className="mt-7 flex flex-col items-center gap-3 sm:flex-row sm:flex-wrap sm:justify-center lg:justify-start">
              <BotonContacto className="w-full sm:w-auto" />
              <Link
                to="/ver-por-dentro"
                className="flex min-h-[48px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-gray-300 bg-white px-6 font-medium text-gray-800 sm:w-auto"
              >
                <Eye size={20} /> Ver cómo funciona por dentro
              </Link>
            </div>
            <p className="mt-3 text-xs text-gray-500">La demo usa datos ficticios y no guarda nada.</p>
          </div>
          <MaquetaWhatsApp />
        </section>

        <section aria-label="El problema de hoy" className="border-y border-gray-200 bg-white">
          <div className="mx-auto max-w-5xl px-5 py-12">
            <h2 className="text-center text-2xl font-bold">Administrar así desgasta</h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {DOLORES.map(({ icono: Icono, titulo, texto }) => (
                <div key={titulo} className="rounded-2xl bg-gray-50 p-5">
                  <Icono size={24} className="text-estado-critico" />
                  <h3 className="mt-3 font-semibold">{titulo}</h3>
                  <p className="mt-1 text-sm text-gray-600">{texto}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section aria-label="Qué resuelve" className="mx-auto max-w-5xl px-5 py-12">
          <h2 className="text-center text-2xl font-bold">Todo en un solo lugar</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {BENEFICIOS.map(({ icono: Icono, titulo, texto }) => (
              <div key={titulo} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <Icono size={24} className="text-primary" />
                <h3 className="mt-3 font-semibold">{titulo}</h3>
                <p className="mt-1 text-sm text-gray-600">{texto}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="Así se ve por dentro" className="mx-auto max-w-5xl px-5 pb-12">
          <h2 className="text-center text-2xl font-bold">Así se ve por dentro</h2>
          <p className="mx-auto mt-2 max-w-xl text-center text-sm text-gray-600">
            Lo primero que ves al entrar: qué requiere tu atención hoy, sin buscar en planillas ni chats.
          </p>
          <Captura archivo="panel" alto={875} ancho={1400} alt="Panel de administración de Edificia con los pendientes del día" className="mt-6" />
          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            <Captura archivo="ley" alto={875} ancho={1400} alt="Cumplimiento de la Ley 21.442 con obligaciones vencidas y al día" />
            <Captura archivo="gastos" alto={875} ancho={1400} alt="Gastos comunes del mes con cobros pagados, pendientes y comprobantes por revisar" />
          </div>
          <div className="mt-6 flex flex-col items-center gap-4 sm:flex-row sm:justify-center sm:gap-8">
            <Captura archivo="panel-movil" alto={1082} ancho={500} alt="El panel de Edificia en el celular" className="max-w-[14rem] shrink-0" />
            <p className="max-w-sm text-center text-sm text-gray-600 sm:text-left">
              También funciona en el celular: revisas comprobantes y vencimientos desde donde estés.
            </p>
          </div>
          <p className="mt-4 text-center text-xs text-gray-500">Capturas con datos ficticios de un edificio de ejemplo.</p>
        </section>

        <section aria-label="Cómo funciona" className="mx-auto max-w-3xl px-5 pb-12">
          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold">Cómo empezamos</h2>
            <ol className="mt-4 space-y-3">
              {PASOS.map((paso, i) => (
                <li key={paso} className="flex gap-3 text-sm text-gray-700">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
                    {i + 1}
                  </span>
                  <span>{paso}</span>
                </li>
              ))}
            </ol>
            <Link to="/ver-por-dentro" className="mt-5 inline-flex min-h-[40px] items-center gap-1 text-sm font-medium text-primary">
              Recorrer la demo <ArrowRight size={16} />
            </Link>
          </div>
        </section>

        <section aria-label="Precio" className="border-y border-gray-200 bg-white">
          <div className="mx-auto max-w-3xl px-5 py-12 text-center">
            <h2 className="text-2xl font-bold">Desde $65.000 CLP + IVA al mes por edificio</h2>
            <p className="mx-auto mt-3 max-w-xl text-gray-600">
              Si administras 5 edificios o más, hacemos una evaluación especial. Cuéntanos cuántos y cuántas unidades
              tiene cada uno, y te respondemos con una propuesta por WhatsApp.
            </p>
            <BotonContacto className="mx-auto mt-6 w-full sm:w-auto">Pedir cotización</BotonContacto>
          </div>
        </section>

        <section aria-label="Preguntas frecuentes" className="mx-auto max-w-3xl px-5 py-12">
          <h2 className="text-center text-2xl font-bold">Preguntas frecuentes</h2>
          <div className="mt-6 space-y-3">
            {PREGUNTAS.map(({ p, r }) => (
              <details key={p} className="group rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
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

      <footer className="border-t border-gray-200 bg-white">
        <nav aria-label="Enlaces" className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-6 gap-y-1 px-5 py-4 text-sm text-gray-500">
          {ENLACES_PIE.map(({ to, icono: Icono, texto }) => (
            <Link key={to} to={to} className="flex min-h-[40px] items-center gap-1 hover:text-primary">
              {Icono && <Icono size={14} />} {texto}
            </Link>
          ))}
        </nav>
      </footer>

      {/* Móvil: el contacto queda siempre al alcance del pulgar. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 p-3 backdrop-blur sm:hidden">
        <BotonContacto className="w-full" />
      </div>
    </div>
  )
}
