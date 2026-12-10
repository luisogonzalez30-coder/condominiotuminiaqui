// Código de acceso de una unidad al estado de cuenta de gastos comunes.
//
// El residente no tiene cuenta, así que lo único que le impide a un vecino leer
// la deuda del de al lado es que NO PUEDE ADIVINAR la ruta del documento. El
// código es, literalmente, la llave: firestore.rules lo usa como id de
// cuentas_unidad/{codigo} y como prefijo del id de gastos_comunes/{codigo}_{periodo}.
//
// Por eso:
//   - Es aleatorio. NUNCA se deriva del número de departamento: "1204" lo
//     adivina cualquiera, y con él se leería el estado de cuenta de cualquier unidad.
//   - Se genera con el generador criptográfico del navegador, no con Math.random().
//   - 12 símbolos de un alfabeto de 31 ≈ 59 bits. A 10.000 intentos por segundo
//     (muy por encima de lo que Firestore deja pasar a un cliente) y con 2.000
//     unidades válidas en toda la plataforma, acertar UNA llevaría del orden de
//     decenas de años. Con 10 símbolos serían semanas: por eso son 12.
//   - Sin 0/O ni 1/I/L: se imprime en una hoja y se dicta por teléfono.
//
// Archivo sin imports a propósito: lo prueban los tests de Node directamente
// (pruebas/gastos-comunes.utils.test.mjs), y las importaciones sin extensión
// del resto de utils/ no las resuelve Node.

export const ALFABETO_CODIGO = '23456789ABCDEFGHJKMNPQRSTUVWXYZ' // 31 símbolos
export const LARGO_CODIGO = 12

// El mismo patrón que firestore.rules (`codigo.matches(...)`): si cambia uno,
// cambia el otro, y las pruebas de reglas lo vigilan.
export const PATRON_CODIGO = /^[2-9A-HJKMNP-Z]{12}$/

// Bytes de 0 a 255 y 31 símbolos: 256 no es múltiplo de 31, y usar `byte % 31`
// a secas haría más probables los primeros 8 símbolos. Se descartan los bytes
// ≥ 248 (= 31 × 8) para que cada símbolo salga con la misma probabilidad.
const LIMITE_SIN_SESGO = 248

function bytesAleatorios(cantidad) {
  return globalThis.crypto.getRandomValues(new Uint8Array(cantidad))
}

// `fuente` solo se inyecta en las pruebas, para fijar el resultado.
export function generarCodigo(fuente = bytesAleatorios) {
  let codigo = ''
  while (codigo.length < LARGO_CODIGO) {
    for (const byte of fuente(32)) {
      if (byte >= LIMITE_SIN_SESGO) continue
      codigo += ALFABETO_CODIGO[byte % ALFABETO_CODIGO.length]
      if (codigo.length === LARGO_CODIGO) break
    }
  }
  return codigo
}

// Lo que el residente escribe o pega: "k7m2-xq9p-4r3t", " K7M2 XQ9P 4R3T ", etc.
// Se deja en mayúsculas y sin separadores; si es válido, es la llave tal cual.
export function normalizarCodigo(texto) {
  return String(texto ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function esCodigoValido(codigo) {
  return PATRON_CODIGO.test(String(codigo ?? ''))
}

// "K7M2XQ9P4R3T" → "K7M2-XQ9P-4R3T": tres grupos de cuatro se leen y se dictan
// bien; doce caracteres corridos no.
export function formatearCodigo(codigo) {
  const limpio = normalizarCodigo(codigo)
  return limpio.match(/.{1,4}/g)?.join('-') ?? ''
}
