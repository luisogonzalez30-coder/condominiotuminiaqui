import { useEffect, useMemo, useState } from 'react'
import { Car, CheckCircle2, DoorOpen, Plus, Search, Trash2, UserCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCondominio } from '../hooks/useCondominio'
import {
  anotarVisitaSinAviso,
  eliminarPatente,
  guardarPatente,
  marcarIngreso,
  suscribirPatentes,
  suscribirVisitas,
} from '../services/porteriaService'
import { buscarPatente, esPatenteValida, formatearPatente, ordenarVisitas } from '../utils/patentes'
import { formatearFechaISO, hoyISO } from '../utils/gastosComunes'
import { sumarDias } from '../utils/cobranza'
import Boton from '../components/common/Boton'
import Spinner from '../components/common/Spinner'
import LayoutPanel from '../components/layout/LayoutPanel'

// Portería: "/panel/porteria". El cuaderno de la conserjería, en línea.
//
//   CONSERJERIA, ADMINISTRADOR  ven las visitas de hoy y mañana, marcan el ingreso, anotan
//                               las que llegan sin aviso y buscan una patente
//   ADMINISTRADOR               además carga las patentes de los residentes
//   COMITE                      mira
//
// Los residentes autorizan sus visitas desde /{edificio}/visitas o por WhatsApp.

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const COLOR_ESTADO = {
  Autorizada: 'bg-amber-50 text-amber-800 ring-amber-200',
  Ingresó: 'bg-green-50 text-green-800 ring-green-200',
  Cancelada: 'bg-gray-100 text-tinta-suave ring-gray-200',
}

export default function PorteriaPage() {
  const { perfil } = useAuth()
  const { condominio, cargando } = useCondominio(perfil?.condominio_id)
  const rol = perfil?.rol
  const esPortero = rol === 'ADMINISTRADOR' || rol === 'CONSERJERIA'
  const esAdministracion = rol === 'ADMINISTRADOR'
  const [hoy] = useState(() => hoyISO())
  const fechas = useMemo(() => [hoy, sumarDias(hoy, 1)], [hoy])

  const [pestana, setPestana] = useState('visitas')
  const [visitas, setVisitas] = useState(null)
  const [patentes, setPatentes] = useState(null)
  const [busqueda, setBusqueda] = useState('')
  const [anotando, setAnotando] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!condominio?.id) return
    const fallo = () => setError('No pudimos leer todos los datos. Revisa tu conexión.')
    const a = suscribirVisitas(condominio.id, fechas, setVisitas, fallo)
    const b = suscribirPatentes(condominio.id, setPatentes, fallo)
    return () => { a(); b() }
  }, [condominio?.id, fechas])

  const deHoy = useMemo(() => ordenarVisitas((visitas || []).filter((v) => v.fecha === hoy)), [visitas, hoy])
  const deManana = useMemo(() => ordenarVisitas((visitas || []).filter((v) => v.fecha !== hoy)), [visitas, hoy])
  const encontrados = useMemo(
    () => (busqueda.trim().length >= 2 ? buscarPatente(busqueda, { patentes: patentes || [], visitas: deHoy }) : null),
    [busqueda, patentes, deHoy],
  )
  const esperando = deHoy.filter((v) => v.estado === 'Autorizada').length

  if (cargando || !condominio) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>

  return (
    <LayoutPanel
      condominio={condominio}
      titulo="Portería"
      subtitulo="Visitas autorizadas por los residentes y patentes del edificio"
      acciones={esPortero && pestana === 'visitas' ? <Boton onClick={() => setAnotando((v) => !v)}><Plus size={16} /> Visita sin aviso</Boton> : null}
    >
      <div className="flex flex-col gap-5">
        <div className="inline-flex w-fit gap-1 rounded-2xl bg-tinta-fuerte/[0.05] p-1" role="tablist">
          {[['visitas', `Visitas${esperando ? ` · ${esperando}` : ''}`], ['patentes', 'Patentes']].map(([id, texto]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={pestana === id}
              onClick={() => setPestana(id)}
              className={`min-h-[40px] rounded-xl px-4 text-sm font-medium transition-colors ${pestana === id ? 'bg-white text-tinta-fuerte shadow-tarjeta' : 'text-tinta-suave hover:text-tinta'}`}
            >
              {texto}
            </button>
          ))}
        </div>

        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

        <section className="tarjeta p-4">
          <label htmlFor="buscar-patente" className="mb-1 flex items-center gap-2 text-sm font-medium text-tinta">
            <Search size={15} /> ¿De quién es esta patente?
          </label>
          <input id="buscar-patente" type="text" autoComplete="off" placeholder="BCDF12" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className={`${campo} uppercase`} />
          {encontrados && (
            <div className="mt-3 flex flex-col gap-2 text-sm">
              {encontrados.residentes.map((p) => (
                <p key={p.id} className="flex items-center gap-2 rounded-xl bg-green-50 p-2.5 text-green-900">
                  <Car size={16} /> <strong>{formatearPatente(p.patente)}</strong> es de {p.unidad_etiqueta}{p.descripcion ? ` (${p.descripcion})` : ''}.
                </p>
              ))}
              {encontrados.visitas.map((v) => (
                <p key={v.id} className="flex items-center gap-2 rounded-xl bg-amber-50 p-2.5 text-amber-900">
                  <UserCheck size={16} /> Visita de hoy: <strong>{v.nombre}</strong> para {v.unidad_etiqueta} ({formatearPatente(v.patente)}, {v.estado.toLowerCase()}).
                </p>
              ))}
              {encontrados.residentes.length === 0 && encontrados.visitas.length === 0 && (
                <p className="rounded-xl bg-gray-50 p-2.5 text-tinta-suave">No es de un residente ni de una visita autorizada para hoy.</p>
              )}
            </div>
          )}
        </section>

        {pestana === 'visitas' ? (
          <>
            {anotando && esPortero && <FormularioSinAviso condominioId={condominio.id} hoy={hoy} onListo={() => setAnotando(false)} />}
            {visitas === null ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : (
              <>
                <ListaVisitas titulo={`Hoy · ${formatearFechaISO(hoy)}`} visitas={deHoy} puedeMarcar={esPortero} vacio="Nadie tiene visitas autorizadas para hoy." />
                {deManana.length > 0 && <ListaVisitas titulo={`Mañana · ${formatearFechaISO(fechas[1])}`} visitas={deManana} puedeMarcar={false} />}
              </>
            )}
          </>
        ) : (
          <Patentes condominioId={condominio.id} patentes={patentes} puedeEditar={esAdministracion} />
        )}

        <p className="text-xs text-tinta-tenue">
          Los residentes autorizan sus visitas con el código de su unidad en <strong>edificia.web.app/{condominio.id}/visitas</strong> o por WhatsApp.
        </p>
      </div>
    </LayoutPanel>
  )
}

function ListaVisitas({ titulo, visitas, puedeMarcar, vacio }) {
  return (
    <section className="tarjeta p-0">
      <h3 className="border-b border-borde px-5 py-3 text-sm font-semibold text-tinta-fuerte">{titulo}</h3>
      {visitas.length === 0 ? (
        <p className="px-5 py-6 text-sm text-tinta-suave">{vacio}</p>
      ) : (
        <ul className="divide-y divide-borde">
          {visitas.map((v) => <FilaVisita key={v.id} visita={v} puedeMarcar={puedeMarcar} />)}
        </ul>
      )}
    </section>
  )
}

function FilaVisita({ visita, puedeMarcar }) {
  const [error, setError] = useState(null)
  async function ingreso() {
    setError(null)
    try { await marcarIngreso(visita.id) } catch { setError('No se pudo marcar. Intenta de nuevo.') }
  }
  return (
    <li className="flex flex-wrap items-center gap-3 px-5 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-tinta-fuerte">{visita.nombre}</p>
        <p className="text-sm text-tinta-suave">
          {visita.unidad_etiqueta}
          {visita.patente ? ` · ${formatearPatente(visita.patente)}` : ''}
          {visita.origen === 'whatsapp' ? ' · por WhatsApp' : visita.origen === 'conserjeria' ? ' · sin aviso' : ''}
        </p>
        {visita.nota && <p className="text-sm text-tinta">{visita.nota}</p>}
        {error && <p className="text-sm text-red-700">{error}</p>}
      </div>
      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${COLOR_ESTADO[visita.estado] || ''}`}>{visita.estado}</span>
      {puedeMarcar && visita.estado === 'Autorizada' && (
        <Boton onClick={ingreso} textoCargando="Marcando…"><CheckCircle2 size={15} /> Ingresó</Boton>
      )}
    </li>
  )
}

function FormularioSinAviso({ condominioId, hoy, onListo }) {
  const [nombre, setNombre] = useState('')
  const [unidad, setUnidad] = useState('')
  const [patente, setPatente] = useState('')
  const [nota, setNota] = useState('')
  const [error, setError] = useState(null)
  const patenteOk = !patente.trim() || esPatenteValida(patente)
  const valido = nombre.trim().length >= 2 && unidad.trim().length > 0 && patenteOk

  async function guardar() {
    setError(null)
    try {
      await anotarVisitaSinAviso(condominioId, { fecha: hoy, nombre, patente, nota, unidadEtiqueta: unidad })
      onListo()
    } catch {
      setError('No se pudo anotar. Revisa los datos e intenta de nuevo.')
    }
  }

  return (
    <section className="tarjeta flex flex-col gap-3 p-4">
      <h3 className="flex items-center gap-2 font-semibold text-tinta-fuerte"><DoorOpen size={17} /> Visita que llegó sin aviso</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <input aria-label="Nombre de la visita" placeholder="Nombre de la visita" maxLength={60} value={nombre} onChange={(e) => setNombre(e.target.value)} className={campo} />
        <input aria-label="A qué unidad va" placeholder="A qué unidad va (Torre A · 402)" maxLength={80} value={unidad} onChange={(e) => setUnidad(e.target.value)} className={campo} />
        <input aria-label="Patente" placeholder="Patente (si viene en auto)" value={patente} onChange={(e) => setPatente(e.target.value)} className={`${campo} uppercase ${patenteOk ? '' : 'border-red-400'}`} />
        <input aria-label="Nota" placeholder="Nota (opcional)" maxLength={120} value={nota} onChange={(e) => setNota(e.target.value)} className={campo} />
      </div>
      {!patenteOk && <p className="text-xs text-red-600">La patente no tiene un formato chileno válido (BCDF12, AB1234, motos ABC12).</p>}
      <p className="text-xs text-tinta-tenue">Queda registrada con tu nombre y la hora. Antes de dejarla pasar, confirma con el residente.</p>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <div><Boton onClick={guardar} disabled={!valido} textoCargando="Guardando…">Anotar ingreso</Boton></div>
    </section>
  )
}

function Patentes({ condominioId, patentes, puedeEditar }) {
  const [patente, setPatente] = useState('')
  const [unidad, setUnidad] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [error, setError] = useState(null)
  const valido = esPatenteValida(patente) && unidad.trim().length > 0

  async function guardar() {
    setError(null)
    try {
      await guardarPatente(condominioId, { patente, unidadEtiqueta: unidad, descripcion })
      setPatente('')
      setDescripcion('')
    } catch {
      setError('No se pudo guardar. Revisa los datos e intenta de nuevo.')
    }
  }

  if (patentes === null) return <div className="flex justify-center py-10"><Spinner /></div>

  return (
    <div className="flex flex-col gap-4">
      {puedeEditar && (
        <section className="tarjeta flex flex-col gap-3 p-4">
          <h3 className="font-semibold text-tinta-fuerte">Agregar patente de un residente</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <input aria-label="Patente" placeholder="BCDF12" value={patente} onChange={(e) => setPatente(e.target.value)} className={`${campo} uppercase`} />
            <input aria-label="Unidad" placeholder="Torre A · 402" maxLength={80} value={unidad} onChange={(e) => setUnidad(e.target.value)} className={campo} />
            <input aria-label="Descripción" placeholder="Auto rojo (opcional)" maxLength={60} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={campo} />
          </div>
          {patente && !esPatenteValida(patente) && <p className="text-xs text-red-600">La patente no tiene un formato chileno válido.</p>}
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div><Boton onClick={guardar} disabled={!valido} textoCargando="Guardando…"><Plus size={15} /> Guardar</Boton></div>
        </section>
      )}
      <section className="tarjeta p-0">
        <h3 className="border-b border-borde px-5 py-3 text-sm font-semibold text-tinta-fuerte">{patentes.length} {patentes.length === 1 ? 'patente' : 'patentes'} de residentes</h3>
        {patentes.length === 0 ? (
          <p className="px-5 py-6 text-sm text-tinta-suave">{puedeEditar ? 'Agrega las patentes de los autos de los residentes para que conserjería sepa quién es quién.' : 'La administración todavía no carga patentes.'}</p>
        ) : (
          <ul className="divide-y divide-borde">
            {patentes.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-5 py-3">
                <span className="w-24 font-mono font-semibold text-tinta-fuerte">{formatearPatente(p.patente)}</span>
                <span className="min-w-0 flex-1 text-sm text-tinta">{p.unidad_etiqueta}{p.descripcion ? ` · ${p.descripcion}` : ''}</span>
                {puedeEditar && (
                  <button type="button" onClick={() => eliminarPatente(p.id)} aria-label={`Quitar ${p.patente}`} className="rounded-xl p-2 text-tinta-suave hover:bg-red-50 hover:text-red-700">
                    <Trash2 size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
