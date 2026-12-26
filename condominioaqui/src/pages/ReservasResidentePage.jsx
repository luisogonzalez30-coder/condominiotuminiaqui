import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CalendarCheck, CalendarDays, CheckCircle2, KeyRound, MapPinOff } from 'lucide-react'
import { useCondominio } from '../hooks/useCondominio'
import {
  cancelarMiReserva,
  consultarDisponibilidad,
  crearReserva,
  misReservas,
  reservasEnLineaDisponibles,
  suscribirEspacios,
} from '../services/reservasService'
import { esCodigoValido, formatearCodigo, normalizarCodigo } from '../utils/codigoUnidad'
import { guardarCodigo, leerCodigoGuardado, olvidarCodigo } from '../utils/codigoGuardado'
import { fechaCorta, fechaLarga, fechasReservables } from '../utils/reservas'
import { hoyISO } from '../utils/gastosComunes'
import Boton from '../components/common/Boton'
import Spinner from '../components/common/Spinner'

// Reserva de espacios comunes para el residente: "/:condominioSlug/reservas".
//
// Sin cuenta: entra con el mismo código de unidad del estado de cuenta (y si lo
// recordó en este dispositivo, no lo vuelve a escribir). Todo lo que escribe pasa por
// el servidor (api/reservas), que comprueba el código y que el horario siga libre en
// una transacción: dos vecinos que tocan el mismo turno a la vez no quedan ambos con él.

const MENSAJE_CODIGO_INVALIDO =
  'No encontramos ese código. Revisa que esté bien escrito, o pídele a la administración que te envíe tu enlace de nuevo.'

function Alerta({ children }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </div>
  )
}

export default function ReservasResidentePage() {
  const { condominioSlug } = useParams()
  const { condominio, cargando, noEncontrado, error } = useCondominio(condominioSlug)
  const hoy = hoyISO()

  const [espacios, setEspacios] = useState(null)
  const [codigo, setCodigo] = useState(null)
  const [entrada, setEntrada] = useState('')
  const [recordar, setRecordar] = useState(true)
  const [mias, setMias] = useState(null)
  const [errorCodigo, setErrorCodigo] = useState(null)
  const [validando, setValidando] = useState(false)

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirEspacios(condominio.id, (lista) => setEspacios(lista.filter((e) => e.activo)), () => setEspacios([]))
  }, [condominio?.id])

  const entrarCon = useCallback(async (valor, guardar) => {
    if (!condominio?.id) return
    setValidando(true)
    setErrorCodigo(null)
    try {
      const { reservas } = await misReservas(condominio.id, valor)
      if (guardar) guardarCodigo(condominioSlug, valor)
      setCodigo(valor)
      setMias(reservas)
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

  // Si el vecino pidió recordar su código (aquí o en el estado de cuenta), entra directo.
  useEffect(() => {
    if (!condominio?.id || !reservasEnLineaDisponibles) return
    const guardado = leerCodigoGuardado(condominioSlug)
    if (esCodigoValido(guardado)) entrarCon(guardado, false)
  }, [condominio?.id, condominioSlug, entrarCon])

  const refrescarMias = useCallback(async () => {
    if (!codigo || !condominio?.id) return
    try {
      const { reservas } = await misReservas(condominio.id, codigo)
      setMias(reservas)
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
            <h1 className="truncate text-base font-bold text-tinta-fuerte">Reservar espacios comunes</h1>
            <p className="truncate text-xs text-tinta-suave">{condominio.nombre}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-5">
        {!reservasEnLineaDisponibles ? (
          <p className="rounded-2xl border border-borde bg-white p-5 text-sm text-tinta-suave shadow-tarjeta">
            Las reservas en línea no están disponibles en este momento. Consulta con la administración o la conserjería.
          </p>
        ) : espacios === null ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : espacios.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-gray-300 bg-white py-10 text-center">
            <CalendarDays className="text-tinta-tenue" size={28} />
            <p className="max-w-xs text-sm text-tinta-suave">Tu edificio todavía no tiene espacios para reservar en línea.</p>
          </div>
        ) : !codigo ? (
          <form onSubmit={enviarCodigo} className="flex flex-col gap-4 rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
            <div className="flex items-center gap-2 text-tinta-fuerte">
              <KeyRound size={20} className="text-primary" />
              <h2 className="font-semibold">Código de tu unidad</h2>
            </div>
            <p className="text-sm text-tinta-suave">
              Es el mismo código de tu estado de cuenta, que te entregó la administración. No es el número de tu departamento.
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
            <MisReservas condominioId={condominio.id} codigo={codigo} reservas={mias || []} hoy={hoy} alCambiar={refrescarMias} />
            <NuevaReserva condominioId={condominio.id} codigo={codigo} espacios={espacios} hoy={hoy} alReservar={refrescarMias} />
            <button type="button" onClick={salir} className="mx-auto text-xs text-tinta-tenue underline">
              Usar otro código
            </button>
          </>
        )}
      </main>
    </div>
  )
}

function MisReservas({ condominioId, codigo, reservas, hoy, alCambiar }) {
  const [error, setError] = useState(null)
  const proximas = reservas.filter((r) => r.fecha >= hoy && r.estado === 'Confirmada')
  // Una cancelación de la administración se muestra, con su motivo: el vecino tiene que enterarse.
  const canceladas = reservas.filter((r) => r.fecha >= hoy && r.estado === 'Cancelada' && r.cancelada_por !== 'residente')
  if (proximas.length === 0 && canceladas.length === 0) return null

  async function cancelar(r) {
    setError(null)
    try {
      await cancelarMiReserva(condominioId, codigo, r.id)
      await alCambiar()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="rounded-2xl border border-borde bg-white p-5 shadow-tarjeta" aria-label="Mis reservas">
      <h2 className="flex items-center gap-2 font-semibold text-tinta-fuerte"><CalendarCheck size={18} className="text-primary" /> Mis reservas</h2>
      <ul className="mt-3 flex flex-col gap-2">
        {proximas.map((r) => (
          <li key={r.id} className="flex items-center gap-3 rounded-xl bg-tinta-fuerte/[0.03] px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-tinta-fuerte">{r.espacio_nombre}</p>
              <p className="text-xs first-letter:uppercase text-tinta-suave">{fechaLarga(r.fecha)} · {r.inicio}–{r.fin}</p>
            </div>
            <Boton variante="secundario" onClick={() => cancelar(r)}>Cancelar</Boton>
          </li>
        ))}
        {canceladas.map((r) => (
          <li key={r.id} className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            La administración canceló {r.espacio_nombre} del {fechaLarga(r.fecha)} ({r.inicio}–{r.fin})
            {r.motivo_cancelacion ? `: ${r.motivo_cancelacion}` : '.'}
          </li>
        ))}
      </ul>
      {error && <div className="mt-3"><Alerta>{error}</Alerta></div>}
    </section>
  )
}

function NuevaReserva({ condominioId, codigo, espacios, hoy, alReservar }) {
  const [espacioId, setEspacioId] = useState(espacios[0]?.id)
  const espacio = espacios.find((e) => e.id === espacioId) || espacios[0]
  const fechas = useMemo(() => fechasReservables(hoy, espacio?.dias_anticipacion || 30), [hoy, espacio?.dias_anticipacion])
  const [fecha, setFecha] = useState(hoy)
  const [bloques, setBloques] = useState(null)
  const [elegido, setElegido] = useState(null)
  const [error, setError] = useState(null)
  const [listo, setListo] = useState(null)

  const cargarBloques = useCallback(async () => {
    if (!espacio) return
    setBloques(null)
    setError(null)
    try {
      const datos = await consultarDisponibilidad(condominioId, espacio.id, fecha)
      setBloques(datos.bloques)
    } catch (err) {
      setError(err.message)
      setBloques([])
    }
  }, [condominioId, espacio, fecha])

  useEffect(() => { setElegido(null); setListo(null); cargarBloques() }, [cargarBloques])

  async function reservar() {
    setError(null)
    try {
      const { reserva } = await crearReserva(condominioId, codigo, espacio.id, fecha, elegido.bloque)
      setListo(reserva)
      setElegido(null)
      await Promise.all([cargarBloques(), alReservar()])
    } catch (err) {
      setError(err.message)
      if (err.estado === 409) cargarBloques()
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-borde bg-white p-5 shadow-tarjeta" aria-label="Nueva reserva">
      <h2 className="font-semibold text-tinta-fuerte">Nueva reserva</h2>

      {espacios.length > 1 && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Espacio">
          {espacios.map((e) => (
            <button
              key={e.id}
              type="button"
              role="radio"
              aria-checked={e.id === espacio.id}
              onClick={() => { setEspacioId(e.id); setFecha(hoy) }}
              className={`min-h-[40px] rounded-xl px-3 text-sm font-medium ring-1 ${
                e.id === espacio.id ? 'bg-primary text-white ring-primary' : 'bg-white text-tinta ring-borde hover:bg-tinta-fuerte/5'
              }`}
            >
              {e.nombre}
            </button>
          ))}
        </div>
      )}
      {espacio?.descripcion && <p className="-mt-1 text-sm text-tinta-suave">{espacio.descripcion}</p>}

      <div>
        <p className="mb-2 text-sm font-medium text-tinta">Día</p>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {fechas.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFecha(f)}
              aria-pressed={f === fecha}
              className={`min-h-[48px] min-w-[64px] shrink-0 rounded-xl px-2 text-sm capitalize ring-1 ${
                f === fecha ? 'bg-primary text-white ring-primary' : 'bg-white text-tinta ring-borde hover:bg-tinta-fuerte/5'
              }`}
            >
              {f === hoy ? 'Hoy' : fechaCorta(f)}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium first-letter:uppercase text-tinta">{fechaLarga(fecha)}</p>
        {bloques === null ? (
          <div className="flex justify-center py-4"><Spinner /></div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {bloques.map((b) => (
              <button
                key={b.bloque}
                type="button"
                disabled={!b.libre}
                onClick={() => setElegido(b)}
                aria-pressed={elegido?.bloque === b.bloque}
                className={`min-h-[52px] rounded-xl px-3 text-sm ring-1 transition-colors ${
                  !b.libre
                    ? 'cursor-not-allowed bg-gray-100 text-gray-400 ring-gray-200'
                    : elegido?.bloque === b.bloque
                      ? 'bg-primary text-white ring-primary'
                      : 'bg-white text-tinta-fuerte ring-borde hover:bg-primary/5'
                }`}
              >
                <span className="block font-mono font-medium">{b.inicio}–{b.fin}</span>
                <span className="block text-xs">{b.libre ? 'Libre' : 'Reservado'}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {elegido && (
        <Boton onClick={reservar}>Reservar {espacio.nombre} · {elegido.inicio}–{elegido.fin}</Boton>
      )}
      {listo && (
        <div className="flex items-start gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-800">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
          <span>Listo: {listo.espacio_nombre}, {fechaLarga(listo.fecha)}, {listo.inicio}–{listo.fin}. Lo verás arriba en «Mis reservas».</span>
        </div>
      )}
      {error && <Alerta>{error}</Alerta>}
      <p className="text-xs text-tinta-tenue">
        Hasta {espacio?.dias_anticipacion} días antes · máximo {espacio?.max_por_unidad} {espacio?.max_por_unidad === 1 ? 'reserva vigente' : 'reservas vigentes'} por unidad.
      </p>
    </section>
  )
}
