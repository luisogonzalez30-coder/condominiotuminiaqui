import { normalizarUrlBase } from '../utils/notificar'
import { PROVEEDORES_PAGO, leerProveedores } from '../utils/pagosEnLinea'

// Pago en línea del gasto común. Lo arma el servidor (api/pagos del bot): comprueba el código
// de la unidad y el monto en Firestore y devuelve el enlace del proveedor. El cobro queda
// Pagado cuando el proveedor le avisa al servidor que el pago se acreditó, no cuando el vecino
// vuelve a esta página.
//
// Dos proveedores, cada uno se enciende por separado con VITE_PAGOS_EN_LINEA (lista separada
// por coma: "mercadopago", "khipu" o "mercadopago,khipu") y VITE_URL_BOT. Sin ellas no aparece
// un botón que no funciona antes de que estén las claves en Vercel.
const URL_BOT = normalizarUrlBase(import.meta.env.VITE_URL_BOT || '')
const TIMEOUT_MS = 20000

export const proveedoresEnLinea = URL_BOT ? leerProveedores(import.meta.env.VITE_PAGOS_EN_LINEA) : []
export const pagoEnLineaDisponible = proveedoresEnLinea.length > 0

export async function pagarEnLinea(cobro, proveedor = proveedoresEnLinea[0]) {
  if (!proveedoresEnLinea.includes(proveedor)) throw new Error('El pago en línea no está disponible en este momento.')
  const abortador = new AbortController()
  const reloj = setTimeout(() => abortador.abort(), TIMEOUT_MS)
  let respuesta
  try {
    respuesta = await fetch(`${URL_BOT}/api/pagos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'crear', codigo: cobro.codigo_unidad, periodo: cobro.periodo, proveedor }),
      signal: abortador.signal,
    })
  } catch {
    throw new Error('No se pudo conectar. Revisa tu internet e intenta de nuevo.')
  } finally {
    clearTimeout(reloj)
  }
  const datos = await respuesta.json().catch(() => ({}))
  if (!respuesta.ok || !PROVEEDORES_PAGO[proveedor].enlace.test(String(datos.url || ''))) {
    throw new Error(datos?.error || 'No se pudo abrir el pago. Intenta de nuevo.')
  }
  window.location.assign(datos.url)
  // La página se va al proveedor: el botón se queda en "Procesando" hasta que cambie.
  await new Promise(() => {})
}

// Se mantiene el nombre anterior para no romper a quien lo importe.
export const pagarConMercadoPago = (cobro) => pagarEnLinea(cobro, 'mercadopago')
