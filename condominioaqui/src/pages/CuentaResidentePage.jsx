import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CheckCircle2, KeyRound, LogOut, MapPinOff } from 'lucide-react'
import { useCondominio } from '../hooks/useCondominio'
import { adjuntarComprobante, obtenerCobros, obtenerUnidadPorCodigo } from '../services/gastosComunesService'
import { esCodigoValido, formatearCodigo, normalizarCodigo } from '../utils/codigoUnidad'
import { guardarCodigo as guardar, leerCodigoGuardado as leerGuardado, olvidarCodigo as olvidar } from '../utils/codigoGuardado'
import { formatearMonto, hoyISO, periodosVentana, resumenCobros } from '../utils/gastosComunes'
import Boton from '../components/common/Boton'
import Spinner from '../components/common/Spinner'
import TarjetaCobro from '../components/residente/TarjetaCobro'
import { pagarEnLinea, pagoEnLineaDisponible, proveedoresEnLinea } from '../services/pagosService'
import { botonesDePago } from '../utils/pagosEnLinea'

const BOTONES_PAGO = botonesDePago(proveedoresEnLinea)

// Estado de cuenta del residente: "/:condominioSlug/cuenta".
//
// El residente no tiene cuenta. Su llave es el código de su unidad (12 símbolos
// aleatorios, ver utils/codigoUnidad.js) que la administración le entrega como
// enlace o en una planilla. firestore.rules solo deja leer por la ruta exacta:
// ver el bloque "GASTOS COMUNES".
//
// Cuidados con el código, que es una contraseña:
//   - Si llega en el enlace (?c=…), se saca de la barra de direcciones apenas se
//     lee: no queda en el historial ni se comparte por error al copiar la URL.
//   - Solo se guarda en este dispositivo si la persona lo permite, y "Salir" lo borra.
//   - Un código inexistente y uno desactivado dan el mismo mensaje.

const MESES_POR_VENTANA = 12
const MAX_VENTANAS = 5 // hasta 5 años hacia atrás

// "Estás al día" es una afirmación que solo la administración puede hacer. Si el
// residente subió un comprobante y nadie lo ha confirmado, lo honesto es decir
// que no debe nada MÁS y que falta la confirmación, no que está al día.
//
// Lo mismo con el alcance: la pantalla solo conoce los meses que cargó (los
// últimos 12, y más si el residente pide "meses anteriores"). Decir "al día" a
// secas sería afirmar algo sobre una deuda antigua que todavía no se ha visto.
function mensajeDeEstado(resumen, aPagar, historiaCompleta) {
  const { cantidadVencidos: vencidos, cantidadEnRevision: enRevision } = resumen
  const alcance = historiaCompleta ? '' : ' en los últimos 12 meses'
  if (vencidos > 0) return `${vencidos} ${vencidos === 1 ? 'mes vencido' : 'meses vencidos'}`
  if (aPagar > 0) {
    return enRevision > 0 ? `Nada vencido${alcance} · ${enRevision} en revisión` : `Nada vencido${alcance}`
  }
  if (enRevision > 0) {
    return `Esperando que la administración confirme ${enRevision === 1 ? 'tu comprobante' : `tus ${enRevision} comprobantes`}`
  }
  return `Estás al día${alcance}`
}

const MENSAJE_CODIGO_INVALIDO =
  'No encontramos ese código. Revisa que esté bien escrito, o pídele a la administración que te envíe tu enlace de nuevo.'

export default function CuentaResidentePage() {
  const { condominioSlug } = useParams()
  const [params] = useSearchParams()
  const { condominio, cargando, noEncontrado, error } = useCondominio(condominioSlug)

  const [hoy] = useState(() => hoyISO())
  const [codigo, setCodigo] = useState(null)
  const [entrada, setEntrada] = useState('')
  const [recordar, setRecordar] = useState(true)
  const [unidad, setUnidad] = useState(null)
  const [cobros, setCobros] = useState(null)
  const [ventana, setVentana] = useState(0)
  const [agotado, setAgotado] = useState(false)
  const [cargandoCuenta, setCargandoCuenta] = useState(false)
  const [cargandoMas, setCargandoMas] = useState(false)
  const [errorCuenta, setErrorCuenta] = useState(null)
  // Vuelta desde el proveedor de pago: ?pago=ok|pendiente|error. Se lee una vez y se saca de la URL.
  const [vueltaDePago] = useState(() => {
    const v = params.get('pago')
    return ['ok', 'pendiente', 'error'].includes(v) ? v : null
  })

  useEffect(() => {
    if (vueltaDePago && !params.get('c')) window.history.replaceState(null, '', window.location.pathname)
  }, [vueltaDePago, params])

  // El código de partida: el del enlace, o el que quedó guardado.
  useEffect(() => {
    const delEnlace = normalizarCodigo(params.get('c'))
    if (delEnlace) {
      // Fuera de la barra de direcciones, esté bien o mal escrito.
      window.history.replaceState(null, '', window.location.pathname)
      if (esCodigoValido(delEnlace)) {
        setCodigo(delEnlace)
      } else {
        setErrorCuenta(MENSAJE_CODIGO_INVALIDO)
      }
      return
    }
    const guardado = leerGuardado(condominioSlug)
    if (esCodigoValido(guardado)) setCodigo(guardado)
    // Solo al abrir la página: cambiar la URL después no debe re-disparar esto.
  }, [])

  useEffect(() => {
    if (!codigo || !condominio) return
    let cancelado = false

    async function cargar() {
      setCargandoCuenta(true)
      setErrorCuenta(null)
      try {
        const encontrada = await obtenerUnidadPorCodigo(codigo)
        if (cancelado) return
        // Un código de OTRO condominio no abre nada acá: ni los datos ni el tema.
        if (!encontrada || encontrada.condominio_id !== condominioSlug) {
          olvidar(condominioSlug)
          setCodigo(null)
          setUnidad(null)
          setErrorCuenta(MENSAJE_CODIGO_INVALIDO)
          return
        }
        setUnidad(encontrada)
        const lista = await obtenerCobros(codigo, periodosVentana(new Date(), MESES_POR_VENTANA, 0))
        if (cancelado) return
        setCobros(lista)
        setVentana(0)
        setAgotado(false)
      } catch (err) {
        if (!cancelado) setErrorCuenta(err.message)
      } finally {
        if (!cancelado) setCargandoCuenta(false)
      }
    }

    cargar()
    return () => { cancelado = true }
  }, [codigo, condominio, condominioSlug])

  // Al volver del proveedor el aviso del pago puede tardar unos segundos en llegar al servidor
  // (Khipu vuelve siempre como "pendiente": concilia la transferencia después): se vuelven a
  // leer los cobros una vez, pasado ese rato.
  useEffect(() => {
    if (!['ok', 'pendiente'].includes(vueltaDePago) || !codigo || cobros === null) return
    const reloj = setTimeout(async () => {
      try {
        const lista = await obtenerCobros(codigo, periodosVentana(new Date(), MESES_POR_VENTANA, 0))
        setCobros((previos) => {
          const nuevos = new Map(lista.map((c) => [c.id, c]))
          return previos.map((c) => nuevos.get(c.id) || c)
        })
      } catch { /* se queda con lo que ya mostraba */ }
    }, 6000)
    return () => clearTimeout(reloj)
    // Solo una vez por vuelta: no depende de `cobros`, que cambia con esta misma lectura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vueltaDePago, codigo, cobros === null])

  function entrar(evento) {
    evento.preventDefault()
    const normalizado = normalizarCodigo(entrada)
    if (!esCodigoValido(normalizado)) {
      setErrorCuenta(MENSAJE_CODIGO_INVALIDO)
      return
    }
    if (recordar) guardar(condominioSlug, normalizado)
    setErrorCuenta(null)
    setCodigo(normalizado)
  }

  function salir() {
    olvidar(condominioSlug)
    setCodigo(null)
    setUnidad(null)
    setCobros(null)
    setEntrada('')
    setErrorCuenta(null)
  }

  async function verAnteriores() {
    setCargandoMas(true)
    try {
      const siguiente = ventana + 1
      const nuevos = await obtenerCobros(codigo, periodosVentana(new Date(), MESES_POR_VENTANA, siguiente))
      setCobros((previos) => [...previos, ...nuevos])
      setVentana(siguiente)
      // Una ventana entera sin cobros = no hay más historia que mostrar.
      if (nuevos.length === 0 || siguiente >= MAX_VENTANAS - 1) setAgotado(true)
    } catch (err) {
      setErrorCuenta(err.message)
    } finally {
      setCargandoMas(false)
    }
  }

  // Sube el archivo y vuelve a leer SOLO ese cobro, para mostrar lo que de verdad
  // quedó guardado y no lo que el cliente supone.
  const subirComprobante = useCallback(
    async (cobro, archivo) => {
      await adjuntarComprobante({ cobro, archivo })
      const [actualizado] = await obtenerCobros(codigo, [cobro.periodo])
      if (actualizado) setCobros((previos) => previos.map((c) => (c.id === actualizado.id ? actualizado : c)))
    },
    [codigo],
  )

  const resumen = useMemo(() => resumenCobros(cobros || [], hoy), [cobros, hoy])
  const aPagar = resumen.porCobrar - resumen.enRevision

  if (cargando) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    )
  }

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
          <Link
            to={`/${condominioSlug}`}
            className="toque -ml-2 rounded-xl text-tinta hover:bg-tinta-fuerte/5"
            aria-label="Volver a la portada"
          >
            <ArrowLeft size={20} />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-tinta-fuerte">Mi estado de cuenta</h1>
            <p className="truncate text-xs text-tinta-suave">{condominio.nombre}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-5">
        {!unidad ? (
          <form onSubmit={entrar} className="flex flex-col gap-4 rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
            <div className="flex items-center gap-2 text-tinta-fuerte">
              <KeyRound size={20} className="text-primary" />
              <h2 className="font-semibold">Código de tu unidad</h2>
            </div>
            <p className="text-sm text-tinta-suave">
              Es el código que te entregó la administración, o el enlace que te enviaron por WhatsApp o correo.
              No es el número de tu departamento.
            </p>

            {cargandoCuenta ? (
              <div className="flex justify-center py-4"><Spinner /></div>
            ) : (
              <>
                <div>
                  <label htmlFor="codigo" className="mb-1 block text-sm font-medium text-tinta">Código</label>
                  <input
                    id="codigo"
                    type="text"
                    value={entrada}
                    onChange={(e) => setEntrada(formatearCodigo(normalizarCodigo(e.target.value).slice(0, 12)))}
                    placeholder="K7M2-XQ9P-4R3T"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="w-full rounded-2xl border border-gray-300 p-3 text-center font-mono text-lg tracking-widest focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
                <label className="flex items-start gap-2 text-sm text-tinta-suave">
                  <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} className="mt-0.5" />
                  Recordar este código en este dispositivo
                </label>
                <Boton type="submit" disabled={!esCodigoValido(normalizarCodigo(entrada))}>Ver mi cuenta</Boton>
              </>
            )}

            {errorCuenta && (
              <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <span>{errorCuenta}</span>
              </div>
            )}
          </form>
        ) : (
          <>
            <section className="rounded-2xl border border-borde bg-white p-5 shadow-tarjeta" aria-label="Resumen">
              <p className="text-sm text-tinta-suave">{unidad.etiqueta}</p>
              {cargandoCuenta || cobros === null ? (
                <div className="flex justify-center py-4"><Spinner /></div>
              ) : (
                <>
                  <p className="mt-1 text-xs font-medium uppercase tracking-wide text-tinta-suave">Por pagar</p>
                  <p className={`text-3xl font-bold tabular-nums ${resumen.cantidadVencidos > 0 ? 'text-estado-critico' : 'text-tinta-fuerte'}`}>
                    {formatearMonto(aPagar)}
                  </p>
                  <p className="mt-1 text-sm text-tinta-suave">{mensajeDeEstado(resumen, aPagar, agotado)}</p>
                </>
              )}
            </section>

            {vueltaDePago && (
              <div
                role="status"
                className={`flex items-start gap-2 rounded-xl p-3 text-sm ${
                  vueltaDePago === 'error' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-800'
                }`}
              >
                {vueltaDePago === 'error' ? <AlertTriangle size={16} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0" />}
                <span>
                  {vueltaDePago === 'ok' && 'Tu pago fue aprobado. En unos segundos el cobro aparecerá como pagado.'}
                  {vueltaDePago === 'pendiente' && 'Tu pago está en proceso. Cuando el banco o el medio de pago lo confirme, el cobro aparecerá como pagado.'}
                  {vueltaDePago === 'error' && 'El pago no se completó y no se te cobró. Puedes intentarlo de nuevo.'}
                </span>
              </div>
            )}

            {errorCuenta && (
              <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <span>{errorCuenta}</span>
              </div>
            )}

            {cobros && cobros.length === 0 && (
              <p className="rounded-2xl border border-dashed border-gray-300 py-8 text-center text-sm text-tinta-suave">
                Todavía no hay cobros cargados para tu unidad.
              </p>
            )}

            {cobros && cobros.length > 0 && (
              <ul className="flex flex-col gap-3">
                {cobros.map((c) => (
                  <TarjetaCobro
                    key={c.id}
                    cobro={c}
                    hoy={hoy}
                    onSubirComprobante={subirComprobante}
                    onPagarEnLinea={pagoEnLineaDisponible ? pagarEnLinea : undefined}
                    proveedores={BOTONES_PAGO}
                  />
                ))}
              </ul>
            )}

            {cobros && !agotado && (
              <Boton variante="secundario" onClick={verAnteriores} disabled={cargandoMas} textoCargando="Buscando…">
                Ver meses anteriores
              </Boton>
            )}

            <div className="flex flex-col items-center gap-2 pt-2 text-center">
              <p className="text-xs text-tinta-tenue">
                Este estado de cuenta es personal: no compartas tu enlace ni tu código.
              </p>
              <button
                type="button"
                onClick={salir}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm text-tinta-suave hover:bg-tinta-fuerte/5 hover:text-tinta-fuerte"
              >
                <LogOut size={15} /> Salir de esta cuenta
              </button>
              <Link to={`/${condominioSlug}/privacidad`} className="text-xs text-tinta-tenue underline">
                Privacidad
              </Link>
            </div>
          </>
        )}
      </main>
    </div>
  )
}
