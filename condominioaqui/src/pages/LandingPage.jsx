import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Camera, Eye, LogIn, MessageCircle, Search, ShieldCheck, Wallet } from 'lucide-react'
import { restaurarTemaPorDefecto } from '../utils/tema'

// Portada de Edificia. Tiene DOS públicos y los atiende en este orden:
//   1. El administrador que evalúa comprar: qué resuelve (en 5 segundos), una demo sin
//      registrarse y un botón para hablar con una persona.
//   2. El residente o el equipo que ya es cliente: enlaces discretos al pie. Cada condominio
//      reparte su propio link /:condominioSlug; esta página NO manda a ninguno en particular.
//
// Lo que se promete acá es lo que el producto hace hoy. El bot de WhatsApp avisa y consulta el
// estado de un reporte; el reporte en sí se crea desde el formulario web.

// Mismo criterio que VerPorDentroPage: solo https:// o mailto:, nada de javascript: ni datos.
const CONTACTO_CRUDO = import.meta.env.VITE_DEMO_CONTACTO_URL
const CONTACTO = /^(https:\/\/|mailto:)/.test(CONTACTO_CRUDO ?? '') ? CONTACTO_CRUDO : null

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

const ENLACES_PIE = [
  { to: '/estado', icono: Search, texto: '¿Ya reportaste? Consulta tu ticket' },
  { to: '/login', icono: LogIn, texto: 'Acceso del equipo' },
  { to: '/privacidad', texto: 'Privacidad' },
]

export default function LandingPage() {
  useEffect(() => {
    restaurarTemaPorDefecto()
  }, [])

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 py-4">
        <span className="text-lg font-bold text-primary">Edificia</span>
        <Link to="/login" className="flex min-h-[40px] items-center gap-1 text-sm text-gray-500 hover:text-primary">
          <LogIn size={16} /> Acceso del equipo
        </Link>
      </header>

      <main className="mx-auto max-w-3xl px-5 pb-12">
        <section className="py-8 text-center sm:py-14">
          <h1 className="text-3xl font-bold leading-tight sm:text-4xl">Tu edificio al día, sin perseguir a nadie</h1>
          <p className="mx-auto mt-4 max-w-xl text-base text-gray-600">
            Reportes de los residentes, gastos comunes y cumplimiento de la Ley 21.442 en un solo panel, con avisos
            por WhatsApp. Hecho para administradores de condominios en Chile.
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
            {CONTACTO && (
              <a
                href={CONTACTO}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 font-medium text-white shadow-sm sm:w-auto"
              >
                <MessageCircle size={20} /> Agendar demo por WhatsApp
              </a>
            )}
            <Link
              to="/ver-por-dentro"
              className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-6 font-medium sm:w-auto ${
                CONTACTO ? 'border border-gray-300 bg-white text-gray-800' : 'bg-primary text-white shadow-sm'
              }`}
            >
              <Eye size={20} /> Ver cómo funciona por dentro
            </Link>
          </div>
          <p className="mt-3 text-xs text-gray-500">La demo usa datos ficticios y no guarda nada.</p>
        </section>

        <section aria-label="Qué resuelve" className="grid gap-4 sm:grid-cols-3">
          {BENEFICIOS.map(({ icono: Icono, titulo, texto }) => (
            <div key={titulo} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <Icono size={24} className="text-primary" />
              <h2 className="mt-3 font-semibold">{titulo}</h2>
              <p className="mt-1 text-sm text-gray-600">{texto}</p>
            </div>
          ))}
        </section>

        <section aria-label="Cómo funciona" className="mt-10 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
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
        </section>
      </main>

      <footer className="border-t border-gray-200 bg-white">
        <nav aria-label="Enlaces" className="mx-auto flex max-w-3xl flex-wrap items-center justify-center gap-x-6 gap-y-1 px-5 py-4 text-sm text-gray-500">
          {ENLACES_PIE.map(({ to, icono: Icono, texto }) => (
            <Link key={to} to={to} className="flex min-h-[40px] items-center gap-1 hover:text-primary">
              {Icono && <Icono size={14} />} {texto}
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  )
}
