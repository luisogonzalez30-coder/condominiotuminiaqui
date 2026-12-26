import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, CreditCard, Info } from 'lucide-react'
import { conexionMpDisponible, desconectarMp, estadoConexionMp, iniciarConexionMp } from '../../services/mpConexionService'
import { formatearFechaISO } from '../../utils/gastosComunes'
import Boton from '../common/Boton'
import Spinner from '../common/Spinner'

// Pagos en línea: cada edificio conecta SU cuenta de Mercado Pago (OAuth). El dinero de los
// vecinos cae directo en esa cuenta; Edificia no recauda ni custodia fondos. Los tokens viven
// cifrados en el servidor: este panel solo muestra un resumen (cuenta enmascarada y vencimiento).

const MENSAJES_RETORNO = {
  conectado: ['ok', 'Cuenta de Mercado Pago conectada. Los vecinos ya pueden pagar sus gastos comunes en línea.'],
  cancelado: ['aviso', 'Cancelaste la autorización en Mercado Pago. No se conectó ninguna cuenta.'],
  error: ['error', 'No pudimos conectar la cuenta de Mercado Pago. Intenta de nuevo; si persiste, avísanos.'],
}

function leerRetorno() {
  const parametro = new URLSearchParams(window.location.search).get('mp')
  return MENSAJES_RETORNO[parametro] ? parametro : null
}

const fechaDe = (ms) => (ms ? formatearFechaISO(new Date(ms).toISOString().slice(0, 10)) : '—')

export default function PanelPagosEnLinea({ condominioId }) {
  const [estado, setEstado] = useState(null)
  const [error, setError] = useState('')
  const [retorno] = useState(leerRetorno)
  const [confirmando, setConfirmando] = useState(false)

  const cargar = useCallback(async () => {
    setError('')
    try {
      setEstado(await estadoConexionMp(condominioId))
    } catch (e) {
      setError(e.message)
      setEstado({ conectado: false, estado: 'desconocido' })
    }
  }, [condominioId])

  useEffect(() => {
    if (conexionMpDisponible) cargar()
  }, [cargar])

  // Se limpia ?mp= de la URL para que recargar la página no repita el aviso.
  useEffect(() => {
    if (!retorno) return
    const url = new URL(window.location.href)
    url.searchParams.delete('mp')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, [retorno])

  async function conectar() {
    setError('')
    try {
      const { url } = await iniciarConexionMp(condominioId)
      window.location.assign(url)
    } catch (e) {
      setError(e.message)
    }
  }

  async function desconectar() {
    setError('')
    try {
      await desconectarMp(condominioId)
      setConfirmando(false)
      await cargar()
    } catch (e) {
      setError(e.message)
    }
  }

  if (!conexionMpDisponible) {
    return <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Los pagos en línea no están disponibles en este momento.</p>
  }
  if (!estado) return <Spinner />

  const revocada = estado.estado === 'revocada'
  const [tipoRetorno, textoRetorno] = retorno ? MENSAJES_RETORNO[retorno] : []

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-white p-5 shadow-tarjeta">
      <header className="flex items-start gap-3">
        <CreditCard size={22} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <h2 className="text-base font-semibold text-tinta-fuerte">Pagos en línea con Mercado Pago</h2>
          <p className="text-sm text-tinta-suave">
            Conecta la cuenta de Mercado Pago de tu edificio. Los gastos comunes que paguen los vecinos llegan directo a esa
            cuenta; Edificia no recibe ni retiene el dinero.
          </p>
        </div>
      </header>

      {retorno && (
        <p role={tipoRetorno === 'error' ? 'alert' : 'status'} className={`rounded-xl p-3 text-sm ${
          tipoRetorno === 'ok' ? 'bg-green-50 text-green-800' : tipoRetorno === 'error' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'
        }`}>
          {textoRetorno}
        </p>
      )}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {estado.conectado ? (
        <>
          <p className="flex items-start gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-800">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              Conectado a la cuenta <strong>{estado.cuenta || 'de Mercado Pago'}</strong>
              {estado.modo_prueba && ' (modo de prueba: no se mueve dinero real)'}. La autorización se renueva sola antes de vencer (próximo vencimiento: {fechaDe(estado.vence_en)}).
            </span>
          </p>
          {confirmando ? (
            <div className="flex flex-col gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <p className="flex items-start gap-2">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Los vecinos dejarán de ver el botón de pago en línea. Para revocar también el acceso de Edificia, quita la
                  aplicación en tu cuenta de Mercado Pago (Tu perfil → Seguridad → Aplicaciones conectadas).
                </span>
              </p>
              <div className="flex gap-2">
                <Boton variante="peligro" onClick={desconectar}>Sí, desconectar</Boton>
                <Boton variante="secundario" onClick={() => setConfirmando(false)}>Cancelar</Boton>
              </div>
            </div>
          ) : (
            <div><Boton variante="secundario" onClick={() => setConfirmando(true)}>Desconectar cuenta</Boton></div>
          )}
        </>
      ) : (
        <>
          {revocada ? (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>La autorización venció o fue revocada en Mercado Pago. Vuelve a conectar la cuenta para reactivar los pagos en línea.</span>
            </p>
          ) : (
            <p className="flex items-start gap-2 rounded-xl bg-blue-50 p-3 text-sm text-blue-900">
              <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>Aún no hay una cuenta conectada: los vecinos no ven el pago en línea. Te llevaremos a Mercado Pago para que autorices.</span>
            </p>
          )}
          <div><Boton onClick={conectar}>{revocada ? 'Reconectar Mercado Pago' : 'Conectar Mercado Pago'}</Boton></div>
        </>
      )}
    </section>
  )
}
