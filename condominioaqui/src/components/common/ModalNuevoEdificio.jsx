import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import Modal from './Modal'
import Boton from './Boton'
import { crearEdificio } from '../../services/condominiosService'
import { armarAlta, INSTALACIONES, slugDesdeNombre, totalUnidades } from '../../utils/edificios'

const TORRE_NUEVA = () => ({ nombre: '', pisos: '', unidades_por_piso: '' })
const campo = 'min-h-[44px] w-full rounded-xl border border-borde bg-white px-3 text-base text-tinta-fuerte focus:border-primary focus:outline-none'

// Formulario mínimo para dar de alta un edificio. Lo que se guarda lo valida y arma el servidor
// (ver bot/src/condominios.js); esto solo avisa rápido de lo evidente.
export default function ModalNuevoEdificio({ onCerrar, onCreado }) {
  const [nombre, setNombre] = useState('')
  const [id, setId] = useState('')
  const [idEditado, setIdEditado] = useState(false)
  const [torres, setTorres] = useState([{ ...TORRE_NUEVA(), nombre: 'Torre A' }])
  const [instalaciones, setInstalaciones] = useState({})
  const [error, setError] = useState('')

  function cambiarNombre(valor) {
    setNombre(valor)
    // Mientras nadie edite el link a mano, se deriva del nombre.
    if (!idEditado) setId(slugDesdeNombre(valor))
  }
  const cambiarTorre = (i, parte) => setTorres((t) => t.map((x, j) => (j === i ? { ...x, ...parte } : x)))

  async function enviar(e) {
    e.preventDefault()
    setError('')
    const { cuerpo, error: invalido } = armarAlta({ nombre, id, torres, instalaciones })
    if (invalido) return setError(invalido)
    try {
      const creado = await crearEdificio(cuerpo)
      await onCreado(creado)
    } catch (err) {
      setError(err.message)
    }
  }

  const unidades = totalUnidades(torres)

  return (
    <Modal titulo="Nuevo edificio" subtitulo="Queda en tu cuenta de inmediato." onCerrar={onCerrar} ancho="lg">
      <form onSubmit={enviar} className="flex flex-col gap-4 overflow-y-auto px-5 pb-5">
        <label className="flex flex-col gap-1 text-sm font-medium text-tinta-fuerte">
          Nombre
          <input className={campo} value={nombre} onChange={(e) => cambiarNombre(e.target.value)} placeholder="Condominio Los Alerces" maxLength={80} autoFocus />
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium text-tinta-fuerte">
          Link de los residentes
          <div className="flex items-center gap-1 text-sm text-tinta-suave">
            <span className="shrink-0">{window.location.host}/</span>
            <input
              className={campo}
              value={id}
              onChange={(e) => { setId(e.target.value.toLowerCase()); setIdEditado(true) }}
              placeholder="los-alerces"
              maxLength={40}
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-tinta-fuerte">Torres</legend>
          {torres.map((t, i) => (
            <div key={i} className="grid grid-cols-[1fr_4.5rem_4.5rem_auto] items-end gap-2">
              <label className="flex flex-col gap-1 text-xs text-tinta-suave">
                Nombre
                <input className={campo} value={t.nombre} onChange={(e) => cambiarTorre(i, { nombre: e.target.value })} maxLength={40} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-tinta-suave">
                Pisos
                <input className={campo} inputMode="numeric" value={t.pisos} onChange={(e) => cambiarTorre(i, { pisos: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-tinta-suave">
                Por piso
                <input className={campo} inputMode="numeric" value={t.unidades_por_piso} onChange={(e) => cambiarTorre(i, { unidades_por_piso: e.target.value })} />
              </label>
              <button
                type="button"
                onClick={() => setTorres((x) => x.filter((_, j) => j !== i))}
                disabled={torres.length === 1}
                aria-label={`Quitar ${t.nombre || 'torre'}`}
                className="toque rounded-xl text-tinta-suave hover:bg-tinta-fuerte/5 disabled:opacity-30"
              >
                <Trash2 size={18} />
              </button>
            </div>
          ))}
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setTorres((x) => [...x, TORRE_NUEVA()])} className="flex min-h-[40px] items-center gap-1 text-sm font-medium text-primary">
              <Plus size={16} /> Agregar torre
            </button>
            <span className="text-xs text-tinta-suave">{unidades} unidades</span>
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium text-tinta-fuerte">Instalaciones (para el calendario de la Ley 21.442)</legend>
          <div className="grid grid-cols-2 gap-1">
            {INSTALACIONES.map(({ clave, etiqueta }) => (
              <label key={clave} className="flex min-h-[44px] items-center gap-2 text-sm text-tinta-fuerte">
                <input type="checkbox" className="h-5 w-5" checked={instalaciones[clave] === true} onChange={(e) => setInstalaciones((x) => ({ ...x, [clave]: e.target.checked }))} />
                {etiqueta}
              </label>
            ))}
          </div>
        </fieldset>

        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <Boton type="submit" textoCargando="Creando…">Crear edificio</Boton>
      </form>
    </Modal>
  )
}
