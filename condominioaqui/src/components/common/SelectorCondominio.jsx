import { useEffect, useRef, useState } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { Building2, Check, ChevronDown, Plus } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { db, COLECCIONES } from '../../firebase/firebase'
import { altaDeEdificiosDisponible } from '../../services/condominiosService'
import ModalNuevoEdificio from './ModalNuevoEdificio'

// Selector de edificio de la barra superior del panel. Un administrador ve todos los suyos y
// puede agregar uno nuevo; los demás roles no lo ven (tienen un solo edificio).
//
// Solo cambia cuál edificio se muestra. Quién puede ver qué lo deciden las reglas de Firestore.
export default function SelectorCondominio() {
  const { perfil, edificios, seleccionarCondominio, recargarPerfil } = useAuth()
  const [abierto, setAbierto] = useState(false)
  const [nombres, setNombres] = useState({})
  const [creando, setCreando] = useState(false)
  const raiz = useRef(null)

  const clave = edificios.join('|')
  useEffect(() => {
    let cancelado = false
    Promise.all(
      edificios.map((id) =>
        getDoc(doc(db, COLECCIONES.CONDOMINIOS, id))
          .then((s) => [id, s.exists() ? s.data().nombre || id : id])
          .catch(() => [id, id]),
      ),
    ).then((pares) => !cancelado && setNombres(Object.fromEntries(pares)))
    return () => { cancelado = true }
  }, [clave])

  useEffect(() => {
    if (!abierto) return undefined
    const fuera = (e) => raiz.current && !raiz.current.contains(e.target) && setAbierto(false)
    const tecla = (e) => e.key === 'Escape' && setAbierto(false)
    document.addEventListener('mousedown', fuera)
    window.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('mousedown', fuera); window.removeEventListener('keydown', tecla) }
  }, [abierto])

  const esAdministrador = perfil?.rol === 'ADMINISTRADOR'
  const puedeAgregar = esAdministrador && altaDeEdificiosDisponible
  // Con un solo edificio y sin poder agregar, no hay nada que elegir.
  if (!perfil || !esAdministrador || (edificios.length < 2 && !puedeAgregar)) return null

  async function alCrear(creado) {
    await recargarPerfil(creado.id)
    setCreando(false)
    setAbierto(false)
  }

  return (
    <div ref={raiz} className="relative">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={abierto}
        className="flex min-h-[40px] max-w-[11rem] items-center gap-1.5 rounded-xl border border-borde bg-white px-2.5 text-sm font-medium text-tinta-fuerte hover:border-primary"
      >
        <Building2 size={16} className="shrink-0 text-primary" />
        <span className="truncate">{nombres[perfil.condominio_id] || 'Edificio'}</span>
        <ChevronDown size={14} className="shrink-0 text-tinta-suave" />
      </button>

      {abierto && (
        <div role="listbox" aria-label="Tus edificios" className="absolute right-0 z-40 mt-1 w-64 max-w-[85vw] overflow-hidden rounded-xl border border-borde bg-white shadow-flotante sm:left-0 sm:right-auto">
          <ul className="max-h-72 overflow-y-auto py-1">
            {edificios.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={id === perfil.condominio_id}
                  onClick={() => { seleccionarCondominio(id); setAbierto(false) }}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 text-left text-sm text-tinta-fuerte hover:bg-tinta-fuerte/5"
                >
                  <span className="truncate">{nombres[id] || id}</span>
                  {id === perfil.condominio_id && <Check size={16} className="shrink-0 text-primary" />}
                </button>
              </li>
            ))}
          </ul>
          {puedeAgregar && (
            <button
              type="button"
              onClick={() => { setAbierto(false); setCreando(true) }}
              className="flex min-h-[44px] w-full items-center gap-2 border-t border-borde px-3 text-sm font-medium text-primary hover:bg-tinta-fuerte/5"
            >
              <Plus size={16} /> Agregar edificio
            </button>
          )}
        </div>
      )}

      {creando && <ModalNuevoEdificio onCerrar={() => setCreando(false)} onCreado={alCrear} />}
    </div>
  )
}
