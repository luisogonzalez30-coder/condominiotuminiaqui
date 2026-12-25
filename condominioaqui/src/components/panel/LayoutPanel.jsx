import { NavLink } from 'react-router-dom'
import { LayoutDashboard, ShieldCheck, Wallet, BookOpen, Users, LogOut } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useObligacionesSinRespaldo } from '../../hooks/useObligacionesSinRespaldo'
import EncabezadoCondominio from '../common/EncabezadoCondominio'

// Marco común de las pantallas de /panel/*: menú lateral fijo en escritorio, barra inferior en el
// teléfono y, arriba, el edificio activo con su selector. Cada página aporta solo su contenido.
//
// El menú depende del rol y es solo navegación: lo que cada rol puede hacer lo decide
// firestore.rules, no esta lista.
const MENU = {
  ADMINISTRADOR: [
    { to: '/panel/administracion', etiqueta: 'Panel', corta: 'Panel', icono: LayoutDashboard },
    { to: '/panel/cumplimiento', etiqueta: 'Ley 21.442', corta: 'Ley', icono: ShieldCheck, insignia: true },
    { to: '/panel/gastos-comunes', etiqueta: 'Gastos comunes', corta: 'Gastos', icono: Wallet },
    { to: '/panel/reglamento', etiqueta: 'Reglamento', corta: 'Reglas', icono: BookOpen },
    { to: '/panel/usuarios', etiqueta: 'Usuarios', corta: 'Usuarios', icono: Users },
  ],
  COMITE: [
    { to: '/panel/area', etiqueta: 'Mi área', corta: 'Área', icono: LayoutDashboard },
    { to: '/panel/cumplimiento', etiqueta: 'Ley 21.442', corta: 'Ley', icono: ShieldCheck, insignia: true },
    { to: '/panel/gastos-comunes', etiqueta: 'Gastos comunes', corta: 'Gastos', icono: Wallet },
  ],
}

function Insignia({ cantidad }) {
  if (!cantidad) return null
  return (
    <span className="rounded-full bg-red-100 px-1.5 text-xs font-bold text-red-700" aria-hidden="true">
      {cantidad}
    </span>
  )
}

function etiquetaAccesible(item, sinRespaldo) {
  return item.insignia && sinRespaldo > 0
    ? `${item.etiqueta}: ${sinRespaldo} sin respaldo vigente`
    : item.etiqueta
}

export default function LayoutPanel({ condominio, tituloDefecto, subtitulo, acciones, children }) {
  const { perfil, cerrarSesion } = useAuth()
  const sinRespaldo = useObligacionesSinRespaldo(condominio)
  const items = MENU[perfil?.rol] || []

  return (
    <div className="min-h-screen lg:pl-60">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-borde bg-white lg:flex">
        <div className="px-5 py-5 text-lg font-bold tracking-tight text-tinta-fuerte">Edificia</div>
        <nav aria-label="Menú del panel" className="flex flex-1 flex-col gap-1 px-3">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              aria-label={etiquetaAccesible(item, sinRespaldo)}
              className={({ isActive }) =>
                `flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors ${
                  isActive ? 'bg-primary/10 text-primary' : 'text-tinta hover:bg-tinta-fuerte/5'
                }`}
            >
              <item.icono size={18} aria-hidden="true" />
              <span className="flex-1">{item.etiqueta}</span>
              {item.insignia && <Insignia cantidad={sinRespaldo} />}
            </NavLink>
          ))}
        </nav>
        {perfil && (
          <div className="border-t border-borde p-3">
            <p className="truncate px-3 pb-1 text-xs text-tinta-suave" title={perfil.nombre}>{perfil.nombre}</p>
            <button
              onClick={cerrarSesion}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-tinta-suave transition-colors hover:bg-tinta-fuerte/5 hover:text-estado-critico"
            >
              <LogOut size={18} aria-hidden="true" /> Cerrar sesión
            </button>
          </div>
        )}
      </aside>

      <header className="sticky top-0 z-30 border-b border-borde bg-white/85 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div>
            <EncabezadoCondominio condominio={condominio} tituloDefecto={tituloDefecto} conSelector />
            {subtitulo && <p className="text-sm text-tinta-suave">{subtitulo}</p>}
          </div>
          <div className="flex items-center gap-1">
            {acciones}
            {perfil && (
              <button
                onClick={cerrarSesion}
                className="toque rounded-xl text-tinta-suave transition-colors hover:bg-tinta-fuerte/5 hover:text-estado-critico lg:hidden"
                aria-label="Cerrar sesión"
                title={`${perfil.nombre} — cerrar sesión`}
              >
                <LogOut size={19} />
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="pb-20 lg:pb-0">{children}</div>

      <nav
        aria-label="Menú del panel"
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-borde bg-white/95 backdrop-blur-md lg:hidden"
      >
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            aria-label={etiquetaAccesible(item, sinRespaldo)}
            className={({ isActive }) =>
              `relative flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                isActive ? 'text-primary' : 'text-tinta-suave'
              }`}
          >
            <item.icono size={20} aria-hidden="true" />
            {item.corta}
            {item.insignia && sinRespaldo > 0 && (
              <span className="absolute right-[calc(50%-18px)] top-2 h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
