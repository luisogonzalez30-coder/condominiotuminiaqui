import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CheckCircle2, DoorOpen, KeyRound, MapPinOff, Package } from 'lucide-react'
import { useCondominio } from '../hooks/useCondominio'
import { autorizarVisita, cancelarVisita, misEncomiendas, misVisitas, visitasEnLineaDisponibles } from '../services/porteriaService'
import { esCodigoValido, formatearCodigo, normalizarCodigo } from '../utils/codigoUnidad'
import { guardarCodigo, leerCodigoGuardado, olvidarCodigo } from '../utils/codigoGuardado'
import { esPatenteValida, formatearPatente } from '../utils/patentes'
import { formatearFechaISO, hoyISO } from '../utils/gastosComunes'
import { sumarDias } from '../utils/cobranza'
import Boton from '../components/common/Boton'
import Spinner from '../components/common/Spinner'

// Visitas y encomiendas para el residente: "/:condominioSlug/visitas".
//
// El residente avisa a conserjería quién viene, qué día y en qué auto, con el código de su
// unidad (el mismo del estado de cuenta). Pasa por el servidor (api/comunidad): la visita
// guarda la huella del código, nunca el código. También se puede por WhatsApp.

const MENSAJE_CODIGO_INVALIDO =
  'No encontramos ese código. Revisa que esté bien escrito, o pídele a la administración que te envíe tu enlace de nuevo.'
const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

function Alerta({ children }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </div>
  )
}

export default function VisitasResidentePage() {
  const { condominioSlug } = useParams()
  const { condominio, cargando, noEncontrado, error } = useCondominio(condominioSlug)
  const [hoy] = useState(() => hoyISO())

  const [codigo, setCodigo] = useState(null)
  const [entrada, setEntrada] = useState('')
  const [recordar, setRecordar] = useState(true)
  const [mias, setMias] = useState(null)
  const [errorCodigo, setErrorCodigo] = useState(null)
  const [validando, setValidando] = useState(false)

  const entrarCon = useCallback(async (valor, guardar) => {
    if (!condominio?.id) return
    setValidando(true)
    setErrorCodigo(null)
    try {
      const { visitas } = await misVisitas(condominio.id, valor)
      if (guardar) guardarCodigo(condominioSlug, valor)
      setCodigo(valor)
      setMias(visitas)
    } catch (err) {
      if (err.estado === 404) {
        olvidarCodigo(condominioSlug)
        setErrorCodigo(MENSAJE_CODIGO_INVALIDO)
      } else {
        setErrorCodigo(err.message)
      }
    } finally {
      setValidando(false)
    }
  }, [condominio?.id, condominioSlug])

  useEffect(() => {
    if (!condominio?.id || !visitasEnLineaDisponibles) return
    const guardado = leerCodigoGuardado(condominioSlug)
    if (esCodigoValido(guardado)) entrarCon(guardado, false)
  }, [condominio?.id, condominioSlug, entrarCon])

  const refrescar = useCallback(async () => {
    if (!codigo || !condominio?.id) return
    try {
      const { visitas } = await misVisitas(condominio.id, codigo)
      setMias(visitas)
    } catch { /* se queda con la lista anterior */ }
  }, [codigo, condominio?.id])

  function enviarCodigo(evento) {
    evento.preventDefault()
    const normalizado = normalizarCodigo(entrada)
    if (!esCodigoValido(normalizado)) return setErrorCodigo(MENSAJE_CODIGO_INVALIDO)
    entrarCon(normalizado, recordar)
  }

  function salir() {
    olvidarCodigo(condominioSlug)
    setCodigo(null)
    setMias(null)
    setEntrada('')
  }

  if (cargando) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>
  if (error || noEncontrado) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        {noEncontrado ? <MapPinOff size={32} className="text-gray-400" /> : <AlertTriangle size={32} className="text-red-500" />}
        <p className="text-sm text-gray-600">
          {noEncontrado ? <>No encontramos el condominio «{condominioSlug}». Revisa el link que te compartieron.</> : error}
        </p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-10">
      <header className="border-b border-borde bg-white">
        <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-3">
          <Link to={`/${condominioSlug}`} className="toque -ml-2 rounded-xl text-tinta hover:bg-tinta-fuerte/5" aria-label="Volver a la portada">
            <ArrowLeft size={20} />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-tinta-fuerte">Visitas y encomiendas</h1>
            <p className="truncate text-xs text-tinta-suave">{condominio.nombre}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-5">
        {!visitasEnLineaDisponibles ? (
          <p className="rounded-2xl border border-borde bg-white p-5 text-sm text-tinta-suave shadow-tarjeta">
            Autorizar visitas en línea no está disponible en este momento. Avisa directo a conserjería.
          </p>
        ) : !codigo ? (
          <form onSubmit={enviarCodigo} className="flex flex-col gap-4 rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
            <div className="flex items-center gap-2 text-tinta-fuerte">
              <KeyRound size={20} className="text-primary" />
              <h2 className="font-semibold">Código de tu unidad</h2>
            </div>
            <p className="text-sm text-tinta-suave">
              Es el mismo código de tu estado de cuenta. Con él, conserjería sabe que la visita la autorizó tu unidad.
            </p>
            {validando ? (
              <div className="flex justify-center py-4"><Spinner /></div>
            ) : (
              <>
                <input
                  aria-label="Código"
                  type="text"
                  value={entrada}
                  onChange={(e) => setEntrada(formatearCodigo(normalizarCodigo(e.target.value).slice(0, 12)))}
                  placeholder="K7M2-XQ9P-4R3T"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="w-full rounded-2xl border border-gray-300 p-3 text-center font-mono text-lg tracking-widest focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                <label className="flex items-start gap-2 text-sm text-tinta-suave">
                  <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} className="mt-0.5" />
                  Recordar este código en este dispositivo
                </label>
                <Boton type="submit" disabled={!esCodigoValido(normalizarCodigo(entrada))}>Continuar</Boton>
              </>
            )}
            {errorCodigo && <Alerta>{errorCodigo}</Alerta>}
          </form>
        ) : (
          <>
            <NuevaVisita condominioId={condominio.id} codigo={codigo} hoy={hoy} alGuardar={refrescar} />
            <MisVisitas condominioId={condominio.id} codigo={codigo} visitas={mias || []} hoy={hoy} alCambiar={refrescar} />
            <MisEncomiendas condominioId={condominio.id} codigo={codigo} />
            <button type="button" onClick={salir} className="mx-auto text-xs text-tinta-tenue underline">Usar otro código</button>
          </>
        )}
      </main>
    </div>
  )
}

function NuevaVisita({ condominioId, codigo, hoy, alGuardar }) {
  const [nombre, setNombre] = useState('')
  const [fecha, setFecha] = useState(hoy)
  const [patente, setPatente] = useState('')
  const [nota, setNota] = useState('')
  const [error, setError] = useState(null)
  const [listo, setListo] = useState(null)
  const patenteOk = !patente.trim() || esPatenteValida(patente)
  const maximo = sumarDias(hoy, 30)
  const valido = nombre.trim().length >= 2 && fecha >= hoy && fecha <= maximo && patenteOk

  async function guardar() {
    setError(null)
    setListo(null)
    try {
      const { visita } = await autorizarVisita(condominioId, codigo, { nombre, fecha, patente, nota })
      setListo(`Listo: conserjería ya ve a ${visita.nombre} autorizada para el ${formatearFechaISO(visita.fecha)}.`)
      setNombre('')
      setPatente('')
      setNota('')
      alGuardar()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
      <div className="flex items-center gap-2 text-tinta-fuerte">
        <DoorOpen size={20} className="text-primary" />
        <h2 className="font-semibold">¿Quién viene?</h2>
      </div>
      <input aria-label="Nombre de la visita" placeholder="Nombre y apellido" maxLength={60} value={nombre} onChange={(e) => setNombre(e.target.value)} className={campo} />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="visita-fecha" className="mb-1 block text-sm font-medium text-tinta">Día</label>
          <input id="visita-fecha" type="date" min={hoy} max={maximo} value={fecha} onChange={(e) => setFecha(e.target.value)} className={campo} />
        </div>
        <div>
          <label htmlFor="visita-patente" className="mb-1 block text-sm font-medium text-tinta">Patente</label>
          <input id="visita-patente" placeholder="Si viene en auto" value={patente} onChange={(e) => setPatente(e.target.value)} className={`${campo} uppercase ${patenteOk ? '' : 'border-red-400'}`} />
        </div>
      </div>
      {!patenteOk && <p className="text-xs text-red-600">Revisa la patente: por ejemplo BCDF12 o AB1234.</p>}
      <input aria-label="Nota para conserjería" placeholder="Nota para conserjería (opcional)" maxLength={120} value={nota} onChange={(e) => setNota(e.target.value)} className={campo} />
      {error && <Alerta>{error}</Alerta>}
      {listo && (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-800">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {listo}
        </p>
      )}
      <Boton onClick={guardar} disabled={!valido} textoCargando="Autorizando…">Autorizar visita</Boton>
    </section>
  )
}

function MisVisitas({ condominioId, codigo, visitas, hoy, alCambiar }) {
  const [error, setError] = useState(null)
  const vigentes = visitas.filter((v) => v.fecha >= hoy && v.estado !== 'Cancelada')
  if (vigentes.length === 0) return null

  async function anular(v) {
    setError(null)
    try {
      await cancelarVisita(condominioId, codigo, v.id)
      alCambiar()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
      <h2 className="mb-3 font-semibold text-tinta-fuerte">Tus visitas</h2>
      <ul className="flex flex-col divide-y divide-borde">
        {vigentes.map((v) => (
          <li key={v.id} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-tinta-fuerte">{v.nombre}</p>
              <p className="text-xs text-tinta-suave">{formatearFechaISO(v.fecha)}{v.patente ? ` · ${formatearPatente(v.patente)}` : ''} · {v.estado}</p>
            </div>
            {v.estado === 'Autorizada' && (
              <Boton variante="secundario" onClick={() => anular(v)} textoCargando="Anulando…">Anular</Boton>
            )}
          </li>
        ))}
      </ul>
      {error && <div className="mt-3"><Alerta>{error}</Alerta></div>}
    </section>
  )
}

function MisEncomiendas({ condominioId, codigo }) {
  const [lista, setLista] = useState(null)
  useEffect(() => {
    let cancelado = false
    misEncomiendas(condominioId, codigo)
      .then(({ encomiendas }) => { if (!cancelado) setLista(encomiendas) })
      .catch(() => { if (!cancelado) setLista([]) })
    return () => { cancelado = true }
  }, [condominioId, codigo])
  if (!lista) return null
  return (
    <section className="rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
      <div className="mb-2 flex items-center gap-2 text-tinta-fuerte">
        <Package size={20} className="text-primary" />
        <h2 className="font-semibold">Encomiendas en conserjería</h2>
      </div>
      {lista.length === 0 ? (
        <p className="text-sm text-tinta-suave">No tienes nada esperando.</p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-sm text-tinta">
          {lista.map((e) => <li key={e.id}>• {e.descripcion || 'Paquete'}{e.destinatario ? ` (para ${e.destinatario})` : ''}</li>)}
        </ul>
      )}
    </section>
  )
}
