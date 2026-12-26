import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'

// Selector de rol de la landing. Cada rol muestra qué resuelve Edificia para esa persona; el
// residente además ve la maqueta de WhatsApp. Las capturas del panel se sacaron el 26-dic-2026
// porque mostraban el menú anterior: volver a ponerlas solo después de regenerarlas con
// `npm run capturas:landing`.
//
// Lo que se afirma acá sale del código y de firestore.rules:
//   - Administrador: lee y escribe cobros y obligaciones; ve "Para hoy" en Inicio y los reportes.
//   - Comité: en gastos comunes y Ley 21.442 SOLO LEE (fiscaliza a la administración);
//     el jefe de área además atiende las solicitudes de su área.
//   - Residente: reporta y consulta sin cuenta; el bot avisa y responde "mis reportes".

const ROLES = [
  {
    id: 'administrador',
    etiqueta: 'Administrador',
    titulo: 'Lo que pide tu atención, apenas abres el panel',
    puntos: [
      'Comprobantes por revisar, cobros vencidos y obligaciones de la Ley 21.442 sin respaldo, en una sola vista.',
      'Reportes de los residentes con estado y gravedad, asignados a un equipo.',
      'Cobros por unidad y un reporte de gestión para presentar al comité.',
      'Comunicados al edificio (corte de agua, asamblea) publicados una vez y listos para pegar en el grupo de WhatsApp.',
    ],
  },
  {
    id: 'comite',
    etiqueta: 'Comité',
    titulo: 'Fiscaliza sin pedir planillas',
    puntos: [
      'Ve el cumplimiento de la Ley 21.442: qué está vencido, por vencer y al día.',
      'Consulta los gastos comunes: lo cobrado, lo que falta y los comprobantes por revisar.',
      'Solo lectura en cobros y mantenciones: controla a la administración sin poder modificar pagos.',
    ],
  },
  {
    id: 'residente',
    etiqueta: 'Residente',
    titulo: 'Reporta y consulta sin crear cuenta',
    puntos: [
      'Reporta con foto y ubicación desde el navegador del celular, sin instalar nada.',
      'Recibe un número de seguimiento y consulta el estado cuando quiera.',
      'El bot de WhatsApp avisa cuando cambia el estado y responde "mis reportes".',
      'Ve los avisos de la administración en la portada de su edificio, sin depender del grupo.',
    ],
  },
]

export default function SeccionRoles({ maquetaResidente }) {
  const [activo, setActivo] = useState(ROLES[0].id)
  const refs = useRef({})
  const rol = ROLES.find((r) => r.id === activo)

  // Teclado de pestañas (patrón WAI-ARIA): flechas, Inicio y Fin cambian de pestaña y mueven el foco.
  function alTeclear(e, indice) {
    const ultimo = ROLES.length - 1
    let destino = null
    if (e.key === 'ArrowRight') destino = indice === ultimo ? 0 : indice + 1
    else if (e.key === 'ArrowLeft') destino = indice === 0 ? ultimo : indice - 1
    else if (e.key === 'Home') destino = 0
    else if (e.key === 'End') destino = ultimo
    if (destino === null) return
    e.preventDefault()
    const id = ROLES[destino].id
    setActivo(id)
    refs.current[id]?.focus()
  }

  return (
    <section aria-label="Qué resuelve para cada rol" className="mx-auto max-w-5xl px-5 pb-12">
      <h2 className="text-center text-2xl font-bold">Qué resuelve para cada persona</h2>
      <p className="mx-auto mt-2 max-w-xl text-center text-sm text-gray-600">
        Cada persona del edificio ve solo lo que le sirve. Elige un rol.
      </p>

      <div role="tablist" aria-label="Rol" className="mx-auto mt-6 flex max-w-md rounded-xl bg-gray-200/70 p-1">
        {ROLES.map((r, i) => {
          const seleccionado = r.id === activo
          return (
            <button
              key={r.id}
              ref={(el) => {
                refs.current[r.id] = el
              }}
              id={`tab-${r.id}`}
              role="tab"
              type="button"
              aria-selected={seleccionado}
              aria-controls={`panel-${r.id}`}
              tabIndex={seleccionado ? 0 : -1}
              onClick={() => setActivo(r.id)}
              onKeyDown={(e) => alTeclear(e, i)}
              className={`min-h-[44px] flex-1 rounded-lg px-2 text-sm font-medium transition ${
                seleccionado ? 'bg-white text-primary shadow-sm' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {r.etiqueta}
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        id={`panel-${rol.id}`}
        aria-labelledby={`tab-${rol.id}`}
        tabIndex={0}
        className={`mx-auto mt-6 grid items-start gap-6 ${rol.id === 'residente' ? 'max-w-3xl md:grid-cols-[1fr_auto]' : 'max-w-2xl'}`}
      >
        <div>
          <h3 className="text-lg font-semibold">{rol.titulo}</h3>
          <ul className="mt-3 space-y-2.5">
            {rol.puntos.map((punto) => (
              <li key={punto} className="flex gap-2 text-sm text-gray-700">
                <Check size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <span>{punto}</span>
              </li>
            ))}
          </ul>
          {rol.id === 'residente' && (
            <Link
              to="/estado"
              className="mt-4 inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-primary"
            >
              Soy residente: consultar mi reporte <ArrowRight size={16} />
            </Link>
          )}
        </div>
        {rol.id === 'residente' && (
          <div className="flex justify-center">
            {maquetaResidente}
          </div>
        )}
      </div>

      {rol.id === 'residente' && (
        <p className="mt-6 text-center text-xs text-gray-500">Ilustración con datos ficticios.</p>
      )}
    </section>
  )
}
