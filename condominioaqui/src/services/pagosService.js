import { normalizarUrlBase } from '../utils/notificar'

// Pago en línea del gasto común con Mercado Pago (Checkout Pro). Lo arma el servidor
// (api/pagos del bot): comprueba el código de la unidad y el monto en Firestore y devuelve el
// enlace de Mercado Pago. El cobro queda Pagado cuando Mercado Pago le avisa al servidor que
// el pago se aprobó, no cuando el vecino vuelve a esta página.
//
// Apagado salvo con VITE_PAGOS_EN_LINEA=mercadopago y VITE_URL_BOT: así no aparece un botón
// que no funciona antes de que estén las claves en Vercel.
const URL_BOT = normalizarUrlBase(import.meta.env.VITE_URL_BOT || '')
const PROVEEDOR = String(import.meta.env.VITE_PAGOS_EN_LINEA || '').trim().toLowerCase()
const TIMEOUT_MS = 20000

export const pagoEnLineaDisponible = Boolean(URL_BOT) && PROVEEDOR === 'mercadopago'

export async function pagarConMercadoPago(cobro) {
  if (!pagoEnLineaDisponible) throw new Error('El pago en línea no está disponible en este momento.')
  const abortador = new AbortController()
  const reloj = setTimeout(() => abortador.abort(), TIMEOUT_MS)
  let respuesta
  try {
    respuesta = await fetch(`${URL_BOT}/api/pagos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'crear', codigo: cobro.codigo_unidad, periodo: cobro.periodo }),
      signal: abortador.signal,
    })
  } catch {
    throw new Error('No se pudo conectar. Revisa tu internet e intenta de nuevo.')
  } finally {
    clearTimeout(reloj)
  }
  const datos = await respuesta.json().catch(() => ({}))
  if (!respuesta.ok || !/^https:\/\/([a-z0-9-]+\.)*mercadopago\.(cl|com)\//.test(String(datos.url || ''))) {
    throw new Error(datos?.error || 'No se pudo abrir el pago. Intenta de nuevo.')
  }
  window.location.assign(datos.url)
  // La página se va a Mercado Pago: el botón se queda en "Procesando" hasta que cambie.
  await new Promise(() => {})
}
