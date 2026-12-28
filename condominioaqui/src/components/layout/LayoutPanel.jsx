import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import {
  BookOpen,
  CalendarDays,
  ClipboardList,
  ConciergeBell,
  DoorOpen,
  ExternalLink,
  HandCoins,
  Landmark,
  Home,
  LogOut,
  Megaphone,
  MoreHorizontal,
  ShieldCheck,
  Users,
  Vote,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import MarcaEdificia from '../common/MarcaEdificia'
import SelectorCondominio from '../common/SelectorCondominio'
import BarraContexto from './BarraContexto'

// Estructura común de todas las pantallas del panel: menú lateral fijo en escritorio, barra
// inferior en el celular y un encabezado con el título de la sección y sus acciones.
//
// Antes cada página dibujaba su propio encabezado, con enlaces sueltos y un "Volver al panel"
// distinto en cada una: el panel se sentía como varias páginas pegadas y no como un producto.
// Ahora la navegación vive acá, una sola vez, y las páginas solo aportan su contenido.
//
// Qué secciones se ven depende del rol. Quién puede LEER o ESCRIBIR qué no se decide acá:
// eso lo hacen RutaProtegida y firestore.rules. Esto solo evita mostrar enlaces que el rol no
// puede abrir.

const ETIQUETA_ROL = {
  ADMINISTRADOR: 'Administración',
  COMITE: 'Comité',
  CONSERJERIA: 'Conserjería',
}

function seccionesPara(rol) {
  if (rol === 'COMITE') {
    return [
      { to: '/panel/area', texto: 'Reportes', icono: ClipboardList },
      { to: '/panel/gastos-comunes', texto: 'Gastos comunes', icono: Wallet },
      { to: '/panel/cobranza', texto: 'Cobranza', icono: HandCoins },
      { to: '/panel/finanzas', texto: 'Finanzas', icono: Landmark },
      { to: '/panel/cumplimiento', texto: 'Ley 21.442', icono: ShieldCheck, alerta: 'cumplimiento' },
      { to: '/panel/comunicados', texto: 'Comunicados', icono: Megaphone },
      { to: '/panel/reservas', texto: 'Reservas', icono: CalendarDays },
      { to: '/panel/porteria', texto: 'Portería', icono: DoorOpen },
      { to: '/panel/asambleas', texto: 'Asambleas', icono: Vote },
    ]
  }
  if (rol === 'CONSERJERIA') {
    return [
      { to: '/conserjeria', texto: 'Conserjería', icono: ConciergeBell },
      { to: '/panel/porteria', texto: 'Portería', icono: DoorOpen },
      { to: '/panel/reservas', texto: 'Reservas', icono: CalendarDays },
      { to: '/panel/comunicados', texto: 'Comunicados', icono: Megaphone },
    ]
  }
  return [
    { to: '/panel/inicio', texto: 'Inicio', icono: Home },
    { to: '/panel/administracion', texto: 'Reportes', icono: ClipboardList, alerta: 'reportes' },
    { to: '/panel/gastos-comunes', texto: 'Gastos comunes', icono: Wallet, alerta: 'gastos' },
    { to: '/panel/cobranza', texto: 'Cobranza', icono: HandCoins },
    { to: '/panel/finanzas', texto: 'Finanzas', icono: Landmark },
    { to: '/panel/cumplimiento', texto: 'Ley 21.442', icono: ShieldCheck, alerta: 'cumplimiento' },
    { to: '/panel/reservas', texto: 'Reservas', icono: CalendarDays },
    { to: '/panel/porteria', texto: 'Portería', icono: DoorOpen },
    { to: '/panel/comunicados', texto: 'Comunicados', icono: Megaphone },
    { to: '/panel/asambleas', texto: 'Asambleas', icono: Vote },
    { to: '/panel/reglamento', texto: 'Reglamento', icono: BookOpen },
    { to: '/panel/usuarios', texto: 'Usuarios', icono: Users },
  ]
}

function Contador({ valor, claro = false }) {
  if (!valor) return null
  return (
    <span
      className={`ml-auto min-w-[1.25rem] rounded-full px-1.5 text-center text-[11px] font-bold leading-5 ${
        claro ? 'bg-white text-red-700' : 'bg-red-100 text-red-700'
      }`}
    >
      {valor > 99 ? '99+' : valor}
    </span>
  )
}

function claseEnlace({ isActive }) {
  return `flex min-h-[40px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${
    isActive ? 'bg-primary/10 text-primary' : 'text-tinta hover:bg-tinta-fuerte/5 hover:text-tinta-fuerte'
  }`
}

export default function LayoutPanel({
  condominio,
  titulo,
  subtitulo,
  acciones,
  bajoTitulo,
  alertas = {},
  anchoMax = 'max-w-6xl',
  children,
}) {
  const { perfil, cerrarSesion } = useAuth()
  const [masAbierto, setMasAbierto] = useState(false)
  const { pathname } = useLocation()
  const rol = perfil?.rol
  const secciones = seccionesPara(rol)
  const esAdministrador = rol === 'ADMINISTRADOR'

  // El menú "Más" del celular se cierra solo al navegar.
  useEffect(() => { setMasAbierto(false) }, [pathname])

  const secundarias = [
    ...(esAdministrador ? [{ to: '/conserjeria', texto: 'Conserjería', icono: ConciergeBell }] : []),
    ...(esAdministrador && condominio?.id
      ? [{ to: `/${condominio.id}`, texto: 'Ver como residente', icono: ExternalLink, externo: true }]
      : []),
  ]

  // En el celular caben cuatro secciones en la barra y el resto va en "Más".
  const enBarra = secciones.slice(0, 4)
  const enMas = [...secciones.slice(4), ...secundarias]

  return (
    <div className="min-h-screen bg-[var(--superficie-hundida)]">
      {/* ── Menú lateral (escritorio) ─────────────────────────────────── */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-borde bg-white lg:flex">
        <div className="px-5 pb-4 pt-5">
          <MarcaEdificia enlace={esAdministrador ? '/panel/inicio' : '/panel'} />
        </div>

        <div className="mx-3 mb-3 rounded-2xl bg-tinta-fuerte/[0.03] p-3 ring-1 ring-borde">
          <div className="flex items-center gap-2.5">
            {condominio?.logo_url ? (
              <img src={condominio.logo_url} alt="" className="h-9 w-9 shrink-0 rounded-lg bg-white object-contain p-0.5 ring-1 ring-black/5" />
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-sm font-bold text-primary">
                {(condominio?.nombre || 'E').slice(0, 1)}
              </span>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-tinta-fuerte">{condominio?.nombre || 'Edificia'}</h2>
              <p className="text-xs text-tinta-suave">{ETIQUETA_ROL[rol] || 'Panel'}</p>
            </div>
          </div>
          <div className="mt-2 empty:hidden">
            <SelectorCondominio />
          </div>
        </div>

        <nav aria-label="Secciones del panel" className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {secciones.map(({ to, texto, icono: Icono, alerta }) => (
            <NavLink key={to} to={to} className={claseEnlace}>
              <Icono size={18} className="shrink-0" />
              {texto}
              <Contador valor={alerta ? alertas[alerta] : 0} />
            </NavLink>
          ))}

          {secundarias.length > 0 && (
            <>
              <p className="px-3 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-wide text-tinta-tenue">Otras vistas</p>
              {secundarias.map(({ to, texto, icono: Icono, externo }) =>
                externo ? (
                  <Link key={to} to={to} target="_blank" rel="noopener noreferrer" className={claseEnlace({ isActive: false })}>
                    <Icono size={18} className="shrink-0" /> {texto}
                  </Link>
                ) : (
                  <NavLink key={to} to={to} className={claseEnlace}>
                    <Icono size={18} className="shrink-0" /> {texto}
                  </NavLink>
                ),
              )}
            </>
          )}
        </nav>

        {perfil && (
          <div className="flex items-center gap-3 border-t border-borde px-4 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">
              {(perfil.nombre || '?').slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-tinta-fuerte">{perfil.nombre}</p>
              <p className="truncate text-xs text-tinta-suave">{ETIQUETA_ROL[rol] || rol}</p>
            </div>
            <button
              type="button"
              onClick={cerrarSesion}
              className="toque rounded-xl text-tinta-suave transition-colors hover:bg-tinta-fuerte/5 hover:text-estado-critico"
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
            >
              <LogOut size={18} />
            </button>
          </div>
        )}
      </aside>

      {/* ── Contenido ─────────────────────────────────────────────────── */}
      <div className="flex min-h-screen flex-col pb-[calc(var(--alto-barra-inferior)+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-borde bg-white/85 backdrop-blur-md">
          <div className={`mx-auto flex w-full ${anchoMax} flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6`}>
            <div className="min-w-0">
              {/* En el celular no hay menú lateral: el nombre del edificio va arriba del título. */}
              <p className="truncate text-xs font-medium text-tinta-suave lg:hidden">{condominio?.nombre || 'Edificia'}</p>
              <h1 className="truncate text-lg font-bold leading-tight text-tinta-fuerte sm:text-xl">{titulo}</h1>
              {subtitulo && <p className="mt-0.5 truncate text-sm text-tinta-suave">{subtitulo}</p>}
            </div>
            <div className="flex items-center gap-3">
              <BarraContexto condominio={condominio} />
              {acciones}
              <span className="lg:hidden"><SelectorCondominio /></span>
            </div>
          </div>
          {bajoTitulo && <div className={`mx-auto w-full ${anchoMax} px-4 sm:px-6`}>{bajoTitulo}</div>}
        </header>

        <main className="flex-1">{children}</main>
      </div>

      {/* ── Barra inferior (celular) ──────────────────────────────────── */}
      <nav
        aria-label="Secciones del panel"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-borde bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <ul className="mx-auto flex h-[var(--alto-barra-inferior)] max-w-lg items-stretch">
          {enBarra.map(({ to, texto, icono: Icono, alerta }) => (
            <li key={to} className="flex-1">
              <NavLink
                to={to}
                className={({ isActive }) =>
                  `relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium ${isActive ? 'text-primary' : 'text-tinta-suave'}`
                }
              >
                <Icono size={21} />
                <span className="max-w-full truncate px-1">{texto}</span>
                {alerta && alertas[alerta] > 0 && (
                  <span className="absolute right-[calc(50%-18px)] top-2.5 h-2 w-2 rounded-full bg-red-500" aria-label={`${alertas[alerta]} pendientes`} />
                )}
              </NavLink>
            </li>
          ))}
          <li className="flex-1">
            <button
              type="button"
              onClick={() => setMasAbierto((v) => !v)}
              aria-expanded={masAbierto}
              className={`flex h-full w-full flex-col items-center justify-center gap-1 text-[11px] font-medium ${masAbierto ? 'text-primary' : 'text-tinta-suave'}`}
            >
              <MoreHorizontal size={21} />
              Más
            </button>
          </li>
        </ul>
      </nav>

      {/* Hoja "Más" del celular: el resto de las secciones y cerrar sesión. */}
      {masAbierto && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Más opciones">
          <button type="button" aria-label="Cerrar" onClick={() => setMasAbierto(false)} className="absolute inset-0 bg-black/30" />
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-flotante">
            <div className="mb-3 flex items-center justify-between">
              <div className="min-w-0">
                <p className="truncate font-semibold text-tinta-fuerte">{perfil?.nombre}</p>
                <p className="truncate text-xs text-tinta-suave">{ETIQUETA_ROL[rol] || rol} · {condominio?.nombre}</p>
              </div>
              <button type="button" onClick={() => setMasAbierto(false)} className="toque rounded-xl text-tinta-suave hover:bg-tinta-fuerte/5" aria-label="Cerrar">
                <X size={20} />
              </button>
            </div>
            <ul className="space-y-0.5">
              {enMas.map(({ to, texto, icono: Icono, externo }) => (
                <li key={to}>
                  <Link
                    to={to}
                    {...(externo ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                    className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-sm font-medium text-tinta hover:bg-tinta-fuerte/5"
                  >
                    <Icono size={19} /> {texto}
                  </Link>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={cerrarSesion}
                  className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-estado-critico hover:bg-red-50"
                >
                  <LogOut size={19} /> Cerrar sesión
                </button>
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}
