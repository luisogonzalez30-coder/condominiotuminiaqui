import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useCondominio } from '../hooks/useCondominio'
import CuentasDelMes from '../components/finanzas/CuentasDelMes'
import FondoReserva from '../components/finanzas/FondoReserva'
import Presupuesto from '../components/finanzas/Presupuesto'
import Spinner from '../components/common/Spinner'
import LayoutPanel from '../components/layout/LayoutPanel'

// Finanzas del comité: "/panel/finanzas". La cuenta que la administración rinde cada mes y el
// comité aprueba (Ley 21.442 art. 21), el fondo común de reserva (art. 39) y el presupuesto
// anual contra el gasto real (art. 22).
//
//   ADMINISTRADOR  anota ingresos y egresos, y envía la cuenta del mes
//   COMITE         revisa, aprueba u observa
//
// Quién puede qué lo decide firestore.rules; la pantalla solo evita mostrar botones que el rol
// no puede usar.

const PESTANAS = [
  { id: 'cuentas', texto: 'Cuentas del mes' },
  { id: 'fondo', texto: 'Fondo de reserva' },
  { id: 'presupuesto', texto: 'Presupuesto anual' },
]

export default function FinanzasPage() {
  const { perfil } = useAuth()
  const { condominio, cargando } = useCondominio(perfil?.condominio_id)
  const [pestana, setPestana] = useState('cuentas')
  const esAdministracion = perfil?.rol === 'ADMINISTRADOR'
  const esComite = perfil?.rol === 'COMITE'

  if (cargando || !condominio) {
    return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>
  }

  return (
    <LayoutPanel
      condominio={condominio}
      titulo="Finanzas"
      subtitulo={esComite ? 'Revisa y aprueba la cuenta que rinde la administración' : 'La cuenta mensual que se rinde al comité'}
    >
      <div className="flex flex-col gap-5">
        {PESTANAS.length > 1 && (
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Secciones de finanzas">
            {PESTANAS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={pestana === p.id}
                onClick={() => setPestana(p.id)}
                className={`min-h-[40px] rounded-full px-4 text-sm font-medium ring-1 transition-colors ${
                  pestana === p.id ? 'bg-primary text-white ring-primary' : 'bg-white text-tinta ring-borde hover:ring-primary/40'
                }`}
              >
                {p.texto}
              </button>
            ))}
          </div>
        )}
        {pestana === 'cuentas' && <CuentasDelMes condominio={condominio} esAdministracion={esAdministracion} esComite={esComite} />}
        {pestana === 'fondo' && <FondoReserva condominio={condominio} esAdministracion={esAdministracion} esComite={esComite} />}
        {pestana === 'presupuesto' && <Presupuesto condominio={condominio} esAdministracion={esAdministracion} esComite={esComite} />}
      </div>
    </LayoutPanel>
  )
}
