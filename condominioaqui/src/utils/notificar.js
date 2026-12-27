// Arma las peticiones a /api/notificar del bot. Es lógica pura (sin red, sin Firebase) para
// poder probarla con un fetch falso; el envío real vive en services/notificarService.js.
//
// Regla de diseño: el navegador solo dice QUÉ pasó y sobre QUÉ documento. Nunca manda un
// teléfono ni un texto: el bot los lee de Firestore. Así un navegador manipulado no puede
// usar este endpoint para mandar mensajes a un número cualquiera.

export const TIPOS_AVISO = Object.freeze({
  REPORTE_CREADO: 'reporte_creado',
  REPORTE_RESUELTO: 'reporte_resuelto',
  COBROS_EMITIDOS: 'cobros_emitidos',
  COMPROBANTE_REVISADO: 'comprobante_revisado',
  ENCOMIENDA_RECIBIDA: 'encomienda_recibida',
})

// Debe coincidir con MAX_COBROS_POR_LLAMADA de bot/src/notificar.js.
export const MAX_COBROS_POR_LLAMADA = 50

const TIPOS_DEL_PERSONAL = new Set([
  TIPOS_AVISO.REPORTE_RESUELTO,
  TIPOS_AVISO.COBROS_EMITIDOS,
  TIPOS_AVISO.COMPROBANTE_REVISADO,
  TIPOS_AVISO.ENCOMIENDA_RECIBIDA,
])

// Quita barras finales y un "/api" sobrante: la variable es la URL base del proyecto.
export function normalizarUrlBase(url) {
  return String(url || '').trim().replace(/\/+$/, '').replace(/\/api$/, '')
}

export function requiereSesion(tipo) {
  return TIPOS_DEL_PERSONAL.has(tipo)
}

// Devuelve { url, init } listo para fetch, o null si no hay nada que mandar.
export function armarPeticion({ urlBase, tipo, id, ids, token }) {
  const base = normalizarUrlBase(urlBase)
  if (!base) return null

  let cuerpo
  if (tipo === TIPOS_AVISO.COBROS_EMITIDOS) {
    const lista = (Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string' && x)
    if (lista.length === 0) return null
    cuerpo = { tipo, ids: lista }
  } else if (Object.values(TIPOS_AVISO).includes(tipo) && typeof id === 'string' && id) {
    cuerpo = { tipo, id }
  } else {
    return null
  }

  if (requiereSesion(tipo) && !token) return null

  return {
    url: `${base}/api/notificar`,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(cuerpo),
    },
  }
}

// Parte una lista larga de cobros en llamadas del tamaño que el bot acepta.
export function partirCobros(ids, tamano = MAX_COBROS_POR_LLAMADA) {
  const grupos = []
  for (let i = 0; i < ids.length; i += tamano) grupos.push(ids.slice(i, i + tamano))
  return grupos
}
