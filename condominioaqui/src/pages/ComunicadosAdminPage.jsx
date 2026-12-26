import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Copy, Eye, EyeOff, Megaphone, Pencil, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCondominio } from '../hooks/useCondominio'
import {
  actualizarComunicado,
  crearComunicado,
  eliminarComunicado,
  suscribirComunicadosDelPersonal,
} from '../services/comunicadosService'
import { MAX_TEXTO, MAX_TITULO, fechaComunicado, ordenarComunicados, textoParaWhatsapp, validarComunicado } from '../utils/comunicados'
import Boton from '../components/common/Boton'
import Spinner from '../components/common/Spinner'
import LayoutPanel from '../components/layout/LayoutPanel'

// Comunicados de la administración: "/panel/comunicados".
//
//   ADMINISTRADOR  escribe, publica, despublica y borra
//   COMITE, CONSERJERIA  leen (borradores incluidos)
//
// Lo publicado aparece en la portada del edificio y en /{edificio}/avisos. Para el grupo de
// WhatsApp, "Copiar para WhatsApp" arma el texto y el administrador lo pega él: un envío
// masivo desde Edificia necesita una plantilla aprobada por Meta.

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const VACIO = { titulo: '', texto: '', importancia: 'normal', publicado: true }

export default function ComunicadosAdminPage() {
  const { perfil } = useAuth()
  const { condominio, cargando } = useCondominio(perfil?.condominio_id)
  const puedeEditar = perfil?.rol === 'ADMINISTRADOR'
  const [lista, setLista] = useState(null)
  const [editando, setEditando] = useState(null) // null | 'nuevo' | id
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirComunicadosDelPersonal(condominio.id, setLista, () => {
      setError('No pudimos leer los comunicados. Revisa tu conexión.')
      setLista([])
    })
  }, [condominio?.id])

  if (cargando || (condominio && lista === null)) {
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

  const enlaceAvisos = `${window.location.origin}/${condominio.id}/avisos`
  const ordenados = ordenarComunicados(lista)
  const publicados = lista.filter((c) => c.publicado).length

  return (
    <LayoutPanel
      condominio={condominio}
      titulo="Comunicados"
      subtitulo={`${publicados} ${publicados === 1 ? 'publicado' : 'publicados'} para los vecinos`}
      anchoMax="max-w-4xl"
      acciones={puedeEditar && editando !== 'nuevo' ? <Boton onClick={() => setEditando('nuevo')}><Plus size={16} /> Nuevo</Boton> : null}
    >
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        <p className="text-sm text-tinta-suave">
          Lo que publiques aparece en la portada del edificio y en{' '}
          <a href={enlaceAvisos} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">la página de avisos</a>.
          Para el grupo de WhatsApp, copia el texto listo con un clic.
        </p>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

        {editando === 'nuevo' && (
          <Formulario condominioId={condominio.id} alTerminar={() => setEditando(null)} />
        )}

        {ordenados.length === 0 && editando !== 'nuevo' && (
          <div className="tarjeta flex flex-col items-center gap-3 py-10 text-center">
            <Megaphone className="text-tinta-tenue" size={32} />
            <p className="font-medium text-tinta-fuerte">Todavía no hay comunicados</p>
            <p className="max-w-sm text-sm text-tinta-suave">Un corte de agua, una fumigación o la próxima asamblea: publícalo una vez y queda a la vista de todos.</p>
            {puedeEditar && <Boton onClick={() => setEditando('nuevo')}><Plus size={16} /> Escribir el primero</Boton>}
          </div>
        )}

        {ordenados.map((c) =>
          editando === c.id ? (
            <Formulario key={c.id} condominioId={condominio.id} comunicado={c} alTerminar={() => setEditando(null)} />
          ) : (
            <Tarjeta key={c.id} comunicado={c} condominioId={condominio.id} puedeEditar={puedeEditar} enlace={enlaceAvisos} alEditar={() => setEditando(c.id)} />
          ),
        )}
      </div>
    </LayoutPanel>
  )
}

function Tarjeta({ comunicado: c, condominioId, puedeEditar, enlace, alEditar }) {
  const [copiado, setCopiado] = useState(false)
  const [seguro, setSeguro] = useState(false)
  const [error, setError] = useState(null)

  async function copiar() {
    try {
      await navigator.clipboard.writeText(textoParaWhatsapp(c, enlace))
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      setError('Tu navegador no dejó copiar. Selecciona el texto y cópialo a mano.')
    }
  }

  async function alternarPublicado() {
    setError(null)
    try {
      await actualizarComunicado(condominioId, c.id, { ...c, publicado: !c.publicado })
    } catch {
      setError('No se pudo guardar. Intenta de nuevo.')
    }
  }

  return (
    <article className={`tarjeta ${c.importancia === 'urgente' ? 'ring-2 ring-amber-300' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        {c.importancia === 'urgente' && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Urgente</span>}
        {!c.publicado && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">Borrador</span>}
        <span className="text-xs text-tinta-suave">{fechaComunicado(c.creado_en)}</span>
      </div>
      <h3 className="mt-2 font-semibold text-tinta-fuerte">{c.titulo}</h3>
      <p className="mt-1 whitespace-pre-line text-sm text-tinta">{c.texto}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Boton variante="secundario" onClick={copiar}><Copy size={16} /> {copiado ? 'Copiado' : 'Copiar para WhatsApp'}</Boton>
        {puedeEditar && (
          <>
            <Boton variante="secundario" onClick={alternarPublicado}>
              {c.publicado ? <><EyeOff size={16} /> Despublicar</> : <><Eye size={16} /> Publicar</>}
            </Boton>
            <button type="button" onClick={alEditar} className="toque rounded-xl text-tinta-suave hover:bg-tinta-fuerte/5" aria-label="Editar"><Pencil size={18} /></button>
            {seguro ? (
              <span className="flex items-center gap-2">
                <span className="text-sm text-tinta">¿Borrarlo?</span>
                <Boton variante="peligro" onClick={() => eliminarComunicado(condominioId, c.id)}>Borrar</Boton>
                <Boton variante="secundario" onClick={() => setSeguro(false)}>No</Boton>
              </span>
            ) : (
              <button type="button" onClick={() => setSeguro(true)} className="toque rounded-xl text-tinta-suave hover:bg-red-50 hover:text-red-700" aria-label="Borrar"><Trash2 size={18} /></button>
            )}
          </>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </article>
  )
}

function Formulario({ condominioId, comunicado, alTerminar }) {
  const [datos, setDatos] = useState(() => (comunicado ? { ...comunicado } : VACIO))
  const [error, setError] = useState(null)

  async function guardar(evento) {
    evento.preventDefault()
    const problema = validarComunicado(datos)
    if (problema) return setError(problema)
    setError(null)
    try {
      if (comunicado) await actualizarComunicado(condominioId, comunicado.id, datos)
      else await crearComunicado(condominioId, datos)
      alTerminar()
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  return (
    <form onSubmit={guardar} className="tarjeta flex flex-col gap-3">
      <p className="font-semibold text-tinta-fuerte">{comunicado ? 'Editar comunicado' : 'Nuevo comunicado'}</p>
      <label className="text-sm font-medium text-tinta">
        Título
        <input type="text" maxLength={MAX_TITULO} value={datos.titulo} onChange={(e) => setDatos({ ...datos, titulo: e.target.value })} placeholder="Corte de agua el martes" className={`${campo} mt-1`} />
      </label>
      <label className="text-sm font-medium text-tinta">
        Texto
        <textarea rows={5} maxLength={MAX_TEXTO} value={datos.texto} onChange={(e) => setDatos({ ...datos, texto: e.target.value })} placeholder="Aguas Andinas cortará el suministro el martes de 10:00 a 14:00 por trabajos en la red." className={`${campo} mt-1`} />
      </label>
      <div className="flex flex-wrap gap-4 text-sm text-tinta">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={datos.importancia === 'urgente'} onChange={(e) => setDatos({ ...datos, importancia: e.target.checked ? 'urgente' : 'normal' })} className="h-4 w-4" />
          Urgente (se destaca arriba durante una semana)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={datos.publicado} onChange={(e) => setDatos({ ...datos, publicado: e.target.checked })} className="h-4 w-4" />
          Publicar ahora (si no, queda como borrador)
        </label>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <Boton type="submit">{datos.publicado ? 'Publicar' : 'Guardar borrador'}</Boton>
        <Boton variante="secundario" onClick={alTerminar}>Cancelar</Boton>
      </div>
    </form>
  )
}
