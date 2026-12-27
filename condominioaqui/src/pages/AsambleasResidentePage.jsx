import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CheckCircle2, KeyRound, MapPinOff, Vote } from 'lucide-react'
import { useCondominio } from '../hooks/useCondominio'
import { misAsambleas, votarEnAsamblea, votoEnLineaDisponible } from '../services/asambleasService'
import { esCodigoValido, formatearCodigo, normalizarCodigo } from '../utils/codigoUnidad'
import { guardarCodigo, leerCodigoGuardado, olvidarCodigo } from '../utils/codigoGuardado'
import { MODALIDADES, OPCIONES_VOTO, TIPOS_ASAMBLEA, fechaLarga } from '../utils/asambleas'
import Boton from '../components/common/Boton'
import Spinner from '../components/common/Spinner'

// Asambleas para el residente: "/:condominioSlug/asambleas".
//
// Con el código de su unidad ve las asambleas citadas (fecha, lugar, enlace y tabla), vota las
// materias que la mesa abrió si la asamblea permite votar a distancia, y después ve si cada
// materia se aprobó. Pasa por el servidor (api/comunidad): el voto queda a nombre de la unidad.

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

export default function AsambleasResidentePage() {
  const { condominioSlug } = useParams()
  const { condominio, cargando, noEncontrado, error } = useCondominio(condominioSlug)
  const [codigo, setCodigo] = useState(null)
  const [entrada, setEntrada] = useState('')
  const [recordar, setRecordar] = useState(true)
  const [asambleas, setAsambleas] = useState(null)
  const [errorCodigo, setErrorCodigo] = useState(null)
  const [validando, setValidando] = useState(false)

  const entrarCon = useCallback(async (valor, guardar) => {
    if (!condominio?.id) return
    setValidando(true)
    setErrorCodigo(null)
    try {
      const r = await misAsambleas(condominio.id, valor)
      if (guardar) guardarCodigo(condominioSlug, valor)
      setCodigo(valor)
      setAsambleas(r.asambleas)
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
    if (!condominio?.id || !votoEnLineaDisponible) return
    const guardado = leerCodigoGuardado(condominioSlug)
    if (esCodigoValido(guardado)) entrarCon(guardado, false)
  }, [condominio?.id, condominioSlug, entrarCon])

  const refrescar = useCallback(async () => {
    if (!codigo || !condominio?.id) return
    try { setAsambleas((await misAsambleas(condominio.id, codigo)).asambleas) } catch { /* queda la lista anterior */ }
  }, [codigo, condominio?.id])

  // Mientras hay una asamblea en curso, la mesa va abriendo materias: se refresca sola.
  const hayEnCurso = asambleas?.some((a) => a.estado === 'En curso')
  useEffect(() => {
    if (!hayEnCurso) return undefined
    const reloj = setInterval(refrescar, 20000)
    return () => clearInterval(reloj)
  }, [hayEnCurso, refrescar])

  function enviarCodigo(evento) {
    evento.preventDefault()
    const normalizado = normalizarCodigo(entrada)
    if (!esCodigoValido(normalizado)) return setErrorCodigo(MENSAJE_CODIGO_INVALIDO)
    entrarCon(normalizado, recordar)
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
            <h1 className="truncate text-base font-bold text-tinta-fuerte">Asambleas</h1>
            <p className="truncate text-xs text-tinta-suave">{condominio.nombre}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-5">
        {!votoEnLineaDisponible ? (
          <p className="rounded-2xl border border-borde bg-white p-5 text-sm text-tinta-suave shadow-tarjeta">
            Las asambleas en línea no están disponibles en este momento. Revisa la citación que te envió la administración.
          </p>
        ) : !codigo ? (
          <form onSubmit={enviarCodigo} className="flex flex-col gap-4 rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
            <div className="flex items-center gap-2 text-tinta-fuerte">
              <KeyRound size={20} className="text-primary" />
              <h2 className="font-semibold">Código de tu unidad</h2>
            </div>
            <p className="text-sm text-tinta-suave">Es el mismo código de tu estado de cuenta. Tu voto queda a nombre de tu unidad.</p>
            {validando ? (
              <div className="flex justify-center py-4"><Spinner /></div>
            ) : (
              <>
                <input
                  aria-label="Código" type="text" value={entrada}
                  onChange={(e) => setEntrada(formatearCodigo(normalizarCodigo(e.target.value).slice(0, 12)))}
                  placeholder="K7M2-XQ9P-4R3T" autoComplete="off" autoCapitalize="characters" spellCheck={false}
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
            {asambleas?.length === 0 && (
              <p className="rounded-2xl border border-borde bg-white p-5 text-sm text-tinta-suave shadow-tarjeta">No hay asambleas citadas ni recientes.</p>
            )}
            {(asambleas || []).map((a) => <TarjetaAsamblea key={a.id} asamblea={a} condominioId={condominio.id} codigo={codigo} alVotar={refrescar} />)}
            <button type="button" onClick={() => { olvidarCodigo(condominioSlug); setCodigo(null); setAsambleas(null); setEntrada('') }} className="mx-auto text-xs text-tinta-tenue underline">
              Usar otro código
            </button>
          </>
        )}
      </main>
    </div>
  )
}

function TarjetaAsamblea({ asamblea: a, condominioId, codigo, alVotar }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
      <div className="flex items-start gap-2">
        <Vote size={20} className="mt-0.5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-tinta-fuerte">{a.titulo}</h2>
          <p className="text-xs text-tinta-suave">{TIPOS_ASAMBLEA[a.tipo]} · {a.estado}</p>
        </div>
      </div>
      <p className="text-sm text-tinta">
        {fechaLarga(a.fecha)}, primera citación {a.hora_primera} h y segunda {a.hora_segunda} h. {MODALIDADES[a.modalidad]}.
        {a.lugar ? ` Lugar: ${a.lugar}.` : ''}
      </p>
      {a.enlace && a.estado !== 'Cerrada' && (
        <a href={a.enlace} target="_blank" rel="noreferrer" className="text-sm text-primary underline">Entrar a la reunión a distancia</a>
      )}
      {a.estado === 'En curso' && !a.votacion_remota && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">En esta asamblea se vota en la sala.</p>
      )}
      <ol className="flex flex-col gap-2">
        {a.materias.map((m, i) => (
          <MateriaResidente key={m.id} numero={i + 1} materia={m} asamblea={a} condominioId={condominioId} codigo={codigo} alVotar={alVotar} />
        ))}
      </ol>
    </section>
  )
}

function MateriaResidente({ numero, materia: m, asamblea, condominioId, codigo, alVotar }) {
  const [error, setError] = useState(null)
  const [eligiendo, setEligiendo] = useState(null)

  async function votar() {
    setError(null)
    try {
      await votarEnAsamblea(condominioId, codigo, { asamblea: asamblea.id, materia: m.id, opcion: eligiendo })
      setEligiendo(null)
      await alVotar()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <li className="rounded-xl bg-gray-50 p-3 text-sm">
      <p className="font-medium text-tinta-fuerte">{numero}. {m.texto}</p>
      {m.resultado && (
        <p className={`mt-1 ${m.resultado.aprobada ? 'text-green-800' : 'text-tinta-suave'}`}>
          {m.resultado.aprobada ? 'Aprobada' : 'No aprobada'} · {m.resultado.pct_si}% a favor
        </p>
      )}
      {m.mi_voto && (
        <p className="mt-1 flex items-center gap-1.5 text-green-800"><CheckCircle2 size={15} /> Tu unidad votó: {OPCIONES_VOTO[m.mi_voto]}</p>
      )}
      {!m.mi_voto && m.abierta && asamblea.votacion_remota && (
        <div className="mt-2 flex flex-col gap-2">
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(OPCIONES_VOTO).map(([k, v]) => (
              <button
                key={k} type="button" aria-pressed={eligiendo === k} onClick={() => setEligiendo(k)}
                className={`min-h-[44px] rounded-xl border text-sm font-medium ${eligiendo === k ? 'border-primary bg-primary/10 text-primary' : 'border-borde bg-white text-tinta'}`}
              >
                {v}
              </button>
            ))}
          </div>
          {eligiendo && (
            <Boton onClick={votar} textoCargando="Votando…">Confirmar: {OPCIONES_VOTO[eligiendo]}</Boton>
          )}
          <p className="text-xs text-tinta-suave">El voto no se puede cambiar después de confirmarlo.</p>
        </div>
      )}
      {error && <div className="mt-2"><Alerta>{error}</Alerta></div>}
    </li>
  )
}
