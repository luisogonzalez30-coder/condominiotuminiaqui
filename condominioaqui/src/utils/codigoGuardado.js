import { normalizarCodigo } from './codigoUnidad'

// El código de la unidad que el residente pidió recordar en este dispositivo.
// Lo comparten el estado de cuenta y las reservas: el vecino lo escribe una vez.
// localStorage puede fallar (modo privado, almacenamiento bloqueado): la app
// tiene que funcionar igual, solo sin recordar el código.
const CLAVE = (slug) => `condominioaqui:cuenta:${slug}`

export function leerCodigoGuardado(slug) {
  try {
    return normalizarCodigo(window.localStorage.getItem(CLAVE(slug)))
  } catch {
    return ''
  }
}

export function guardarCodigo(slug, codigo) {
  try {
    window.localStorage.setItem(CLAVE(slug), codigo)
  } catch { /* sin almacenamiento: no se recuerda */ }
}

export function olvidarCodigo(slug) {
  try {
    window.localStorage.removeItem(CLAVE(slug))
  } catch { /* nada que borrar */ }
}
