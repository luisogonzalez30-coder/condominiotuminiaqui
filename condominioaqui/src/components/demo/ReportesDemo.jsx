import { useState } from 'react'
import { Camera, CheckCheck, CheckCircle2, ClipboardList, MapPin, Plus, UserCheck } from 'lucide-react'
import { etiquetaCategoria } from '../../utils/categorias'
import { formatearFechaISO } from '../../utils/gastosComunes'
import { CATEGORIAS_DEMO, LUGARES_DEMO } from '../../data/demoDatos'
import BadgeEstado from '../common/BadgeEstado'
import BadgeGravedad from '../common/BadgeGravedad'

// Reportes en la demo "Ver por dentro": el residente reporta y la administración lo resuelve.
// Como todo en la demo, vive en memoria (lo maneja VerPorDentroPage) y no importa servicios.

function FilaReporte({ reporte, children }) {
  return (
    <li className="rounded-2xl border border-borde bg-white p-4 shadow-tarjeta">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-tinta-fuerte">{etiquetaCategoria(reporte.categoria)}</p>
          <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-tinta-suave">
            <MapPin size={12} className="shrink-0" /> {reporte.lugar} · {formatearFechaISO(reporte.fecha)}
          </p>
        </div>
        <BadgeEstado estado={reporte.estado} />
      </div>
      <p className="mt-2 font-mono text-xs text-tinta-tenue">N° {reporte.folio}</p>
      {children}
    </li>
  )
}

// ── Lado del residente ───────────────────────────────────────────────

export function ReportesResidenteDemo({ reportes, onCrear }) {
  const [abierto, setAbierto] = useState(false)
  const [lugar, setLugar] = useState(LUGARES_DEMO[1])
  const [categoria, setCategoria] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [recien, setRecien] = useState(null)
  const propios = reportes.filter((r) => r.propio)

  async function enviar() {
    if (!categoria) return
    setEnviando(true)
    await new Promise((r) => setTimeout(r, 700)) // simula la subida de la foto
    const nuevo = onCrear({ lugar, categoria })
    setRecien(nuevo)
    setEnviando(false)
    setAbierto(false)
    setCategoria(null)
  }

  return (
    <section className="flex flex-col gap-3" data-demo="reportes-residente">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-tinta-fuerte">Mis reportes</h2>
        {!abierto && (
          <button
            type="button"
            onClick={() => { setAbierto(true); setRecien(null) }}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-medium text-white shadow-tarjeta"
          >
            <Plus size={16} /> Reportar un problema
          </button>
        )}
      </div>

      {abierto && (
        <div className="rounded-2xl border border-primary/30 bg-white p-4 shadow-tarjeta">
          <p className="text-sm font-medium text-tinta-fuerte">¿Dónde ocurre?</p>
          <select
            value={lugar}
            onChange={(e) => setLugar(e.target.value)}
            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-gray-300 bg-white px-3 text-sm"
          >
            {LUGARES_DEMO.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>

          <p className="mt-4 text-sm font-medium text-tinta-fuerte">¿Qué pasa?</p>
          <div className="mt-1.5 grid gap-2">
            {CATEGORIAS_DEMO.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategoria(c)}
                aria-pressed={categoria === c}
                className={`min-h-[44px] rounded-xl border px-3 text-left text-sm transition-colors ${
                  categoria === c ? 'border-primary bg-primary/5 font-medium text-primary' : 'border-gray-200 text-tinta hover:border-gray-300'
                }`}
              >
                {etiquetaCategoria(c)}
              </button>
            ))}
          </div>

          <p className="mt-4 flex items-center gap-2 rounded-xl bg-tinta-fuerte/[0.04] px-3 py-2 text-xs text-tinta-suave">
            <Camera size={14} className="shrink-0" /> En el sistema real el vecino adjunta una foto desde su celular.
          </p>

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setAbierto(false)}
              className="min-h-[44px] flex-1 rounded-xl border border-borde text-sm font-medium text-tinta"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={enviar}
              disabled={!categoria || enviando}
              className="min-h-[44px] flex-1 rounded-xl bg-primary text-sm font-medium text-white disabled:opacity-40"
            >
              {enviando ? 'Enviando…' : 'Enviar reporte'}
            </button>
          </div>
        </div>
      )}

      {recien && (
        <div role="status" className="flex items-start gap-2 rounded-2xl bg-green-50 p-3 text-sm text-green-900">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
          <span>
            Recibimos tu reporte. Tu número de seguimiento es <strong className="whitespace-nowrap font-mono">{recien.folio}</strong>.
            Te avisaremos por WhatsApp cuando quede resuelto.
          </span>
        </div>
      )}

      <ul className="flex flex-col gap-3">
        {propios.map((r) => (
          <FilaReporte key={r.id} reporte={r}>
            {r.estado === 'Resuelto' && r.avisado && (
              <p className="mt-3 flex items-center gap-1.5 rounded-xl bg-[#d9fdd3] px-3 py-2 text-xs text-gray-800">
                <CheckCheck size={14} className="shrink-0 text-sky-600" />
                Aviso de WhatsApp: "Tu reporte {r.folio} quedó resuelto".
              </p>
            )}
          </FilaReporte>
        ))}
      </ul>
    </section>
  )
}

// ── Lado de la administración ────────────────────────────────────────

// Lo abierto primero y, dentro de lo abierto, lo más grave y lo más nuevo: así el reporte que
// acaba de llegar no salta de lugar al asignarlo.
const ABIERTO = (r) => (r.estado === 'Resuelto' ? 1 : 0)
const GRAVEDAD = { Alta: 0, Media: 1, Baja: 2 }

export function ReportesAdminDemo({ reportes, onAsignar, onResolver }) {
  const abiertos = reportes.filter((r) => r.estado !== 'Resuelto').length
  const ordenados = [...reportes].sort(
    (a, b) => ABIERTO(a) - ABIERTO(b) || (GRAVEDAD[a.gravedad] ?? 1) - (GRAVEDAD[b.gravedad] ?? 1) || b.fecha.localeCompare(a.fecha),
  )

  return (
    <section className="flex flex-col gap-4" data-demo="reportes-admin">
      <div className="grid grid-cols-3 gap-3">
        {[
          { k: 'Sin equipo', v: reportes.filter((r) => r.estado === 'Pendiente').length },
          { k: 'En curso', v: reportes.filter((r) => r.estado === 'En Proceso').length },
          { k: 'Resueltos', v: reportes.filter((r) => r.estado === 'Resuelto').length },
        ].map(({ k, v }) => (
          <div key={k} className="rounded-2xl bg-white p-4 shadow-tarjeta ring-1 ring-borde">
            <p className="text-xs text-tinta-suave">{k}</p>
            <p className="text-2xl font-bold tabular-nums text-tinta-fuerte">{v}</p>
          </div>
        ))}
      </div>

      <p className="flex items-center gap-1.5 text-sm text-tinta-suave">
        <ClipboardList size={15} /> {abiertos} reporte{abiertos === 1 ? '' : 's'} abierto{abiertos === 1 ? '' : 's'}, el más urgente primero.
      </p>

      <ul className="grid gap-3 md:grid-cols-2">
        {ordenados.map((r) => (
          <FilaReporte key={r.id} reporte={r}>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <BadgeGravedad nivel={r.gravedad} />
              {r.propio && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">Torre A · 101</span>}
              {r.equipo && <span className="flex items-center gap-1 text-xs text-tinta-suave"><UserCheck size={13} /> {r.equipo}</span>}
            </div>
            {r.estado === 'Pendiente' && (
              <button
                type="button"
                onClick={() => onAsignar(r.id)}
                className="mt-3 min-h-[40px] w-full rounded-xl bg-primary text-sm font-medium text-white"
              >
                Asignar a Conserjería
              </button>
            )}
            {r.estado === 'En Proceso' && (
              <button
                type="button"
                onClick={() => onResolver(r.id)}
                className="mt-3 min-h-[40px] w-full rounded-xl bg-green-600 text-sm font-medium text-white"
              >
                Marcar como resuelto
              </button>
            )}
          </FilaReporte>
        ))}
      </ul>
    </section>
  )
}
