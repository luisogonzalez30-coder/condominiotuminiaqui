import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, Copy, Pencil, Plus, Trash2, XCircle } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCondominio } from '../hooks/useCondominio'
import {
  cancelarReservaComoAdministracion,
  eliminarEspacio,
  guardarEspacio,
  reservasEnLineaDisponibles,
  suscribirEspacios,
  suscribirReservas,
} from '../services/reservasService'
import {
  DIAS_ANTICIPACION_POR_DEFECTO,
  MAX_POR_UNIDAD_POR_DEFECTO,
  agruparPorFecha,
  fechaLarga,
  idEspacio,
  leerBloques,
  mesesEntre,
  textoBloques,
} from '../utils/reservas'
import { hoyISO } from '../utils/gastosComunes'
import Boton from '../components/common/Boton'
import Spinner from '../components/common/Spinner'
import LayoutPanel from '../components/layout/LayoutPanel'

// Reservas de espacios comunes: "/panel/reservas".
//
//   ADMINISTRADOR  configura los espacios y puede cancelar una reserva (con motivo)
//   COMITE         mira
//   CONSERJERIA    mira: es quien entrega el quincho y necesita saber a qué unidad
//
// Los residentes reservan desde /{edificio}/reservas con el código de su unidad. Qué
// puede cada rol lo decide firestore.rules; esta pantalla solo no muestra lo que no toca.

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const VENTANA_DIAS = 60

const ESPACIO_VACIO = {
  nombre: '', descripcion: '', horarios: '12:00-16:00, 18:00-23:00',
  dias_anticipacion: DIAS_ANTICIPACION_POR_DEFECTO, max_por_unidad: MAX_POR_UNIDAD_POR_DEFECTO, activo: true,
}

export default function ReservasAdminPage() {
  const { perfil } = useAuth()
  const { condominio, cargando } = useCondominio(perfil?.condominio_id)
  const puedeEditar = perfil?.rol === 'ADMINISTRADOR'
  const hoy = hoyISO()
  const meses = useMemo(() => mesesEntre(hoy, VENTANA_DIAS), [hoy])

  const [pestana, setPestana] = useState('proximas')
  const [espacios, setEspacios] = useState(null)
  const [reservas, setReservas] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirEspacios(condominio.id, setEspacios, () => setError('No pudimos leer los espacios. Revisa tu conexión.'))
  }, [condominio?.id])

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirReservas(condominio.id, meses, setReservas, () => setError('No pudimos leer las reservas. Revisa tu conexión.'))
  }, [condominio?.id, meses])

  const grupos = useMemo(() => agruparPorFecha(reservas || [], hoy), [reservas, hoy])
  const deHoy = grupos.find((g) => g.fecha === hoy)?.reservas.length || 0

  if (cargando || (condominio && (espacios === null || reservas === null) && !error)) {
    return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>
  }
  if (!condominio) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-tinta-suave">No pudimos cargar los datos de tu condominio. Revisa tu conexión e intenta de nuevo.</p>
        <Link to="/panel" className="font-medium text-primary hover:underline">Volver al panel</Link>
      </div>
    )
  }

  const enlaceResidentes = `${window.location.origin}/${condominio.id}/reservas`
  const pestanas = [['proximas', 'Próximas'], ['espacios', 'Espacios']]

  return (
    <LayoutPanel
      condominio={condominio}
      titulo="Reservas"
      subtitulo={deHoy ? `${deHoy} ${deHoy === 1 ? 'reserva' : 'reservas'} para hoy` : 'Quincho, sala de eventos y otros espacios comunes'}
      anchoMax="max-w-5xl"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-tinta-suave">Los vecinos reservan solos con el código de su unidad. Sin planillas ni dobles reservas.</p>
          <div role="tablist" className="flex rounded-2xl bg-tinta-fuerte/[0.06] p-1">
            {pestanas.map(([id, texto]) => (
              <button
                key={id}
                role="tab"
                aria-selected={pestana === id}
                onClick={() => setPestana(id)}
                className={`min-h-[40px] rounded-xl px-4 text-sm font-medium transition-colors ${
                  pestana === id ? 'bg-white text-tinta-fuerte shadow-tarjeta' : 'text-tinta-suave hover:text-tinta'
                }`}
              >
                {texto}
              </button>
            ))}
          </div>
        </div>

        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        {!reservasEnLineaDisponibles && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Las reservas en línea de los residentes no están activas en este momento: falta conectar el servidor.
          </p>
        )}

        {pestana === 'proximas' ? (
          <Proximas grupos={grupos} hoy={hoy} puedeCancelar={puedeEditar} hayEspacios={espacios?.length > 0} irAEspacios={() => setPestana('espacios')} />
        ) : (
          <Espacios condominioId={condominio.id} espacios={espacios || []} puedeEditar={puedeEditar} enlace={enlaceResidentes} />
        )}
      </div>
    </LayoutPanel>
  )
}

function Proximas({ grupos, hoy, puedeCancelar, hayEspacios, irAEspacios }) {
  if (grupos.length === 0) {
    return (
      <div className="tarjeta flex flex-col items-center gap-3 py-10 text-center">
        <CalendarDays className="text-tinta-tenue" size={32} />
        <p className="font-medium text-tinta-fuerte">No hay reservas para los próximos días</p>
        {!hayEspacios && (
          <>
            <p className="max-w-sm text-sm text-tinta-suave">Primero configura qué espacios se pueden reservar y en qué horarios.</p>
            <Boton onClick={irAEspacios}><Plus size={16} /> Configurar espacios</Boton>
          </>
        )}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {grupos.map(({ fecha, reservas }) => (
        <section key={fecha} className="tarjeta p-0">
          <h3 className="border-b border-borde px-5 py-3 text-sm font-semibold first-letter:uppercase text-tinta-fuerte">
            {fecha === hoy ? 'Hoy · ' : ''}{fechaLarga(fecha)}
          </h3>
          <ul className="divide-y divide-borde">
            {reservas.map((r) => <FilaReserva key={r.id} reserva={r} puedeCancelar={puedeCancelar} />)}
          </ul>
        </section>
      ))}
    </div>
  )
}

function FilaReserva({ reserva, puedeCancelar }) {
  const [cancelando, setCancelando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState(null)

  async function confirmar() {
    setError(null)
    try {
      await cancelarReservaComoAdministracion(reserva.id, motivo.trim())
    } catch {
      setError('No se pudo cancelar. Intenta de nuevo.')
    }
  }

  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="w-28 shrink-0 font-mono text-sm text-tinta-fuerte">{reserva.inicio}–{reserva.fin}</span>
        <span className="font-medium text-tinta-fuerte">{reserva.espacio_nombre}</span>
        <span className="text-sm text-tinta-suave">{reserva.unidad_etiqueta || 'Unidad'}</span>
        {puedeCancelar && !cancelando && (
          <button type="button" onClick={() => setCancelando(true)} className="ml-auto flex min-h-[40px] items-center gap-1 rounded-xl px-2 text-sm text-tinta-suave hover:bg-red-50 hover:text-red-700">
            <XCircle size={16} /> Cancelar
          </button>
        )}
      </div>
      {cancelando && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            maxLength={300}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Motivo (lo verá la unidad), por ejemplo: mantención del quincho"
            className={campo}
            aria-label="Motivo de la cancelación"
          />
          <div className="flex gap-2">
            <Boton variante="peligro" disabled={!motivo.trim()} onClick={confirmar}>Cancelar reserva</Boton>
            <Boton variante="secundario" onClick={() => { setCancelando(false); setMotivo('') }}>Volver</Boton>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </li>
  )
}

function Espacios({ condominioId, espacios, puedeEditar, enlace }) {
  const [editando, setEditando] = useState(null) // null | 'nuevo' | id
  const [copiado, setCopiado] = useState(false)

  async function copiar() {
    try {
      await navigator.clipboard.writeText(enlace)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch { /* sin portapapeles: el enlace sigue a la vista */ }
  }

  return (
    <div className="flex flex-col gap-4">
      {espacios.length > 0 && (
        <div className="tarjeta flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-tinta-fuerte">Enlace para los residentes</p>
            <p className="truncate text-sm text-tinta-suave">{enlace}</p>
          </div>
          <Boton variante="secundario" onClick={copiar}><Copy size={16} /> {copiado ? 'Copiado' : 'Copiar'}</Boton>
        </div>
      )}

      {espacios.map((e) =>
        editando === e.id ? (
          <FormularioEspacio key={e.id} condominioId={condominioId} espacio={e} existentes={espacios} alTerminar={() => setEditando(null)} />
        ) : (
          <div key={e.id} className="tarjeta flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-tinta-fuerte">
                {e.nombre}
                {!e.activo && <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">Pausado</span>}
              </p>
              {e.descripcion && <p className="mt-0.5 text-sm text-tinta-suave">{e.descripcion}</p>}
              <p className="mt-2 text-sm text-tinta">Horarios: {textoBloques(e.bloques)}</p>
              <p className="text-sm text-tinta-suave">
                Hasta {e.dias_anticipacion} días antes · máximo {e.max_por_unidad} {e.max_por_unidad === 1 ? 'reserva' : 'reservas'} vigentes por unidad
              </p>
            </div>
            {puedeEditar && (
              <div className="flex gap-1">
                <button type="button" onClick={() => setEditando(e.id)} className="toque rounded-xl text-tinta-suave hover:bg-tinta-fuerte/5" aria-label={`Editar ${e.nombre}`}><Pencil size={18} /></button>
                <BotonEliminar onConfirmar={() => eliminarEspacio(condominioId, e.id)} nombre={e.nombre} />
              </div>
            )}
          </div>
        ),
      )}

      {puedeEditar && (editando === 'nuevo' ? (
        <FormularioEspacio condominioId={condominioId} existentes={espacios} alTerminar={() => setEditando(null)} />
      ) : (
        <div><Boton onClick={() => setEditando('nuevo')}><Plus size={16} /> Agregar espacio</Boton></div>
      ))}

      {!puedeEditar && espacios.length === 0 && (
        <p className="tarjeta text-sm text-tinta-suave">La administración todavía no configura espacios reservables.</p>
      )}
    </div>
  )
}

function BotonEliminar({ onConfirmar, nombre }) {
  const [seguro, setSeguro] = useState(false)
  if (!seguro) {
    return (
      <button type="button" onClick={() => setSeguro(true)} className="toque rounded-xl text-tinta-suave hover:bg-red-50 hover:text-red-700" aria-label={`Eliminar ${nombre}`}>
        <Trash2 size={18} />
      </button>
    )
  }
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm text-tinta">¿Eliminar? Las reservas ya hechas se mantienen.</span>
      <Boton variante="peligro" onClick={onConfirmar}>Eliminar</Boton>
      <Boton variante="secundario" onClick={() => setSeguro(false)}>No</Boton>
    </div>
  )
}

function FormularioEspacio({ condominioId, espacio, existentes, alTerminar }) {
  const [datos, setDatos] = useState(() =>
    espacio ? { ...espacio, horarios: textoBloques(espacio.bloques) } : ESPACIO_VACIO,
  )
  const [error, setError] = useState(null)
  const cambiar = (campoNombre) => (e) => setDatos((d) => ({ ...d, [campoNombre]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  async function guardar(evento) {
    evento.preventDefault()
    setError(null)
    const nombre = datos.nombre.trim()
    if (!nombre) return setError('Ponle un nombre al espacio.')
    const id = espacio?.id || idEspacio(nombre)
    if (!id) return setError('Usa letras o números en el nombre.')
    if (!espacio && existentes.some((e) => e.id === id)) return setError('Ya hay un espacio con ese nombre.')
    const { bloques, error: errorBloques } = leerBloques(datos.horarios)
    if (errorBloques) return setError(errorBloques)
    const dias = Number(datos.dias_anticipacion)
    const maximo = Number(datos.max_por_unidad)
    if (!Number.isInteger(dias) || dias < 1 || dias > 90) return setError('La anticipación va de 1 a 90 días.')
    if (!Number.isInteger(maximo) || maximo < 1 || maximo > 10) return setError('El máximo por unidad va de 1 a 10.')
    try {
      await guardarEspacio(condominioId, id, {
        nombre: nombre.slice(0, 60), descripcion: (datos.descripcion || '').trim().slice(0, 300),
        bloques, dias_anticipacion: dias, max_por_unidad: maximo, activo: Boolean(datos.activo),
      })
      alTerminar()
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  return (
    <form onSubmit={guardar} className="tarjeta flex flex-col gap-3">
      <p className="font-semibold text-tinta-fuerte">{espacio ? `Editar ${espacio.nombre}` : 'Nuevo espacio'}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-tinta">
          Nombre
          <input type="text" maxLength={60} value={datos.nombre} onChange={cambiar('nombre')} disabled={Boolean(espacio)} placeholder="Quincho" className={`${campo} mt-1`} />
        </label>
        <label className="text-sm font-medium text-tinta">
          Horarios que se reservan
          <input type="text" value={datos.horarios} onChange={cambiar('horarios')} className={`${campo} mt-1`} />
          <span className="mt-1 block text-xs font-normal text-tinta-suave">Separados por coma. Cada uno es un turno completo.</span>
        </label>
        <label className="text-sm font-medium text-tinta sm:col-span-2">
          Descripción (opcional)
          <input type="text" maxLength={300} value={datos.descripcion} onChange={cambiar('descripcion')} placeholder="Capacidad 20 personas. Dejar limpio y con la basura retirada." className={`${campo} mt-1`} />
        </label>
        <label className="text-sm font-medium text-tinta">
          Se puede reservar con hasta (días)
          <input type="number" min={1} max={90} value={datos.dias_anticipacion} onChange={cambiar('dias_anticipacion')} className={`${campo} mt-1`} />
        </label>
        <label className="text-sm font-medium text-tinta">
          Reservas vigentes por unidad
          <input type="number" min={1} max={10} value={datos.max_por_unidad} onChange={cambiar('max_por_unidad')} className={`${campo} mt-1`} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-tinta">
        <input type="checkbox" checked={datos.activo} onChange={cambiar('activo')} className="h-4 w-4" />
        Disponible para reservar (desmárcalo para pausarlo, por ejemplo en una mantención)
      </label>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <Boton type="submit">Guardar</Boton>
        <Boton variante="secundario" onClick={alTerminar}>Cancelar</Boton>
      </div>
    </form>
  )
}
