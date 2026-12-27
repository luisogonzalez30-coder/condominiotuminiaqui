import { useEffect, useMemo, useState } from 'react'
import { Car, CheckCircle2, DoorOpen, Package, PackageCheck, Plus, Search, Trash2, UserCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCondominio } from '../hooks/useCondominio'
import {
  anotarVisitaSinAviso,
  eliminarPatente,
  entregarEncomienda,
  recibirEncomienda,
  suscribirEncomiendasPendientes,
  guardarPatente,
  marcarIngreso,
  suscribirPatentes,
  suscribirVisitas,
} from '../services/porteriaService'
import { buscarPatente, esPatenteValida, formatearPatente, ordenarVisitas } from '../utils/patentes'
import { formatearFechaISO, hoyISO } from '../utils/gastosComunes'
import { sumarDias } from '../utils/cobranza'
import { listarUbicaciones, TIPO_UNIDAD } from '../utils/unidades'
import Boton from '../components/common/Boton'
import Spinner from '../components/common/Spinner'
import LayoutPanel from '../components/layout/LayoutPanel'

// Portería: "/panel/porteria". El cuaderno de la conserjería, en línea.
//
//   CONSERJERIA, ADMINISTRADOR  ven las visitas de hoy y mañana, marcan el ingreso, anotan
//                               las que llegan sin aviso, buscan una patente, reciben y
//                               entregan encomiendas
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
  const [encomiendas, setEncomiendas] = useState(null)
  const [busqueda, setBusqueda] = useState('')
  const [anotando, setAnotando] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!condominio?.id) return
    const fallo = () => setError('No pudimos leer todos los datos. Revisa tu conexión.')
    const a = suscribirVisitas(condominio.id, fechas, setVisitas, fallo)
    const b = suscribirPatentes(condominio.id, setPatentes, fallo)
    const c = suscribirEncomiendasPendientes(condominio.id, setEncomiendas, fallo)
    return () => { a(); b(); c() }
  }, [condominio?.id, fechas])

  const deHoy = useMemo(() => ordenarVisitas((visitas || []).filter((v) => v.fecha === hoy)), [visitas, hoy])
  const deManana = useMemo(() => ordenarVisitas((visitas || []).filter((v) => v.fecha !== hoy)), [visitas, hoy])
  const encontrados = useMemo(
    () => (busqueda.trim().length >= 2 ? buscarPatente(busqueda, { patentes: patentes || [], visitas: deHoy }) : null),
    [busqueda, patentes, deHoy],
  )
  const esperando = deHoy.filter((v) => v.estado === 'Autorizada').length
  const unidadesDelEdificio = useMemo(
    () => listarUbicaciones(condominio).filter((u) => u.tipo === TIPO_UNIDAD).map((u) => u.etiqueta),
    [condominio],
  )

  if (cargando || !condominio) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>

  return (
    <LayoutPanel
      condominio={condominio}
      titulo="Portería"
      subtitulo="Visitas, encomiendas y patentes del edificio"
      acciones={esPortero && pestana === 'visitas' ? <Boton onClick={() => setAnotando((v) => !v)}><Plus size={16} /> Visita sin aviso</Boton> : null}
    >
      <div className="flex flex-col gap-5">
        <div className="inline-flex w-fit gap-1 rounded-2xl bg-tinta-fuerte/[0.05] p-1" role="tablist">
          {[['visitas', `Visitas${esperando ? ` · ${esperando}` : ''}`], ['encomiendas', `Encomiendas${encomiendas?.length ? ` · ${encomiendas.length}` : ''}`], ['patentes', 'Patentes']].map(([id, texto]) => (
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
        ) : pestana === 'encomiendas' ? (
          <Encomiendas condominioId={condominio.id} encomiendas={encomiendas} puedeGestionar={esPortero} unidades={unidadesDelEdificio} />
        ) : (
          <Patentes condominioId={condominio.id} patentes={patentes} puedeEditar={esAdministracion} />
        )}
        <datalist id="unidades-edificio">
          {unidadesDelEdificio.map((u) => <option key={u} value={u} />)}
        </datalist>

        <p className="text-xs text-tinta-tenue">
          Los residentes autorizan sus visitas y ven sus encomiendas con el código de su unidad en <strong>edificia.web.app/{condominio.id}/visitas</strong> o por WhatsApp.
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
        <input aria-label="A qué unidad va" list="unidades-edificio" placeholder="A qué unidad va (Torre A · 402)" maxLength={80} value={unidad} onChange={(e) => setUnidad(e.target.value)} className={campo} />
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
            <input aria-label="Unidad" list="unidades-edificio" placeholder="Torre A · 402" maxLength={80} value={unidad} onChange={(e) => setUnidad(e.target.value)} className={campo} />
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

function Encomiendas({ condominioId, encomiendas, puedeGestionar, unidades }) {
  const [unidad, setUnidad] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [destinatario, setDestinatario] = useState('')
  const [error, setError] = useState(null)
  const [aviso, setAviso] = useState(null)
  const conocida = !unidades.length || unidades.includes(unidad.trim())
  const valido = unidad.trim().length > 0 && descripcion.trim().length > 0

  async function recibir() {
    setError(null)
    setAviso(null)
    try {
      await recibirEncomienda(condominioId, { unidadEtiqueta: unidad, descripcion, destinatario })
      setAviso(`Recibida para ${unidad.trim()}. Si la unidad tiene WhatsApp registrado y los avisos están activos, le llega un mensaje.`)
      setDescripcion('')
      setDestinatario('')
    } catch {
      setError('No se pudo registrar. Revisa los datos e intenta de nuevo.')
    }
  }

  if (encomiendas === null) return <div className="flex justify-center py-10"><Spinner /></div>

  return (
    <div className="flex flex-col gap-4">
      {puedeGestionar && (
        <section className="tarjeta flex flex-col gap-3 p-4">
          <h3 className="flex items-center gap-2 font-semibold text-tinta-fuerte"><Package size={17} /> Recibir una encomienda</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <input aria-label="Unidad" list="unidades-edificio" placeholder="Torre A · 402" maxLength={80} value={unidad} onChange={(e) => setUnidad(e.target.value)} className={campo} />
            <input aria-label="Qué es" placeholder="Caja Falabella, sobre Chilexpress…" maxLength={80} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={campo} />
            <input aria-label="A nombre de" placeholder="A nombre de (opcional)" maxLength={60} value={destinatario} onChange={(e) => setDestinatario(e.target.value)} className={campo} />
          </div>
          {!conocida && <p className="text-xs text-amber-700">Esa unidad no está en la lista del edificio: revisa cómo está escrita para que el aviso le llegue.</p>}
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          {aviso && <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">{aviso}</p>}
          <div><Boton onClick={recibir} disabled={!valido} textoCargando="Registrando…"><Plus size={15} /> Registrar</Boton></div>
        </section>
      )}
      <section className="tarjeta p-0">
        <h3 className="border-b border-borde px-5 py-3 text-sm font-semibold text-tinta-fuerte">
          {encomiendas.length} {encomiendas.length === 1 ? 'encomienda espera' : 'encomiendas esperan'} retiro
        </h3>
        {encomiendas.length === 0 ? (
          <p className="px-5 py-6 text-sm text-tinta-suave">No hay encomiendas en conserjería.</p>
        ) : (
          <ul className="divide-y divide-borde">
            {encomiendas.map((e) => <FilaEncomienda key={e.id} encomienda={e} puedeEntregar={puedeGestionar} />)}
          </ul>
        )}
      </section>
    </div>
  )
}

function FilaEncomienda({ encomienda, puedeEntregar }) {
  const [entregando, setEntregando] = useState(false)
  const [quien, setQuien] = useState('')
  const [error, setError] = useState(null)
  const recibida = encomienda.recibida_en?.toDate?.()

  async function entregar() {
    setError(null)
    try { await entregarEncomienda(encomienda.id, quien) } catch { setError('No se pudo registrar la entrega. Intenta de nuevo.') }
  }

  return (
    <li className="flex flex-col gap-2 px-5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-tinta-fuerte">{encomienda.unidad_etiqueta}</p>
          <p className="text-sm text-tinta-suave">
            {encomienda.descripcion}{encomienda.destinatario ? ` · para ${encomienda.destinatario}` : ''}
            {recibida ? ` · llegó ${recibida.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })} ${recibida.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}` : ''}
          </p>
        </div>
        {puedeEntregar && !entregando && (
          <Boton variante="secundario" onClick={() => setEntregando(true)}><PackageCheck size={15} /> Entregar</Boton>
        )}
      </div>
      {entregando && (
        <div className="flex flex-wrap gap-2">
          <input aria-label="Quién la retira" placeholder="Nombre de quien la retira" maxLength={60} value={quien} onChange={(e) => setQuien(e.target.value)} className={`${campo} min-w-0 flex-1`} />
          <Boton onClick={entregar} disabled={quien.trim().length < 2} textoCargando="Guardando…">Confirmar entrega</Boton>
          <Boton variante="secundario" onClick={() => setEntregando(false)}>Cancelar</Boton>
        </div>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </li>
  )
}
