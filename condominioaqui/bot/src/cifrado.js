// Cifrado de secretos en reposo (los tokens de Mercado Pago de cada edificio).
//
// AES-256-GCM con la clave MP_TOKEN_KEY (32 bytes, en Vercel; nunca en Firestore). Cada valor
// lleva su propio IV aleatorio y un "contexto" autenticado (AAD): un texto cifrado para el
// edificio A no se puede copiar al documento del edificio B ni a otro campo, porque al
// descifrar con otro contexto la etiqueta de GCM no calza y falla.
//
// Formato guardado: "v1.<iv>.<etiqueta>.<texto>" en base64url. El prefijo permite rotar la
// clave o el algoritmo sin adivinar qué hay guardado.

const crypto = require('crypto')

const VERSION = 'v1'

// La clave viene como 64 caracteres hexadecimales o como base64 de 32 bytes
// (`openssl rand -base64 32`). Cualquier otra cosa se rechaza: una clave corta debilita todo.
function leerClave(texto) {
  const t = String(texto || '').trim()
  let bytes = null
  if (/^[0-9a-fA-F]{64}$/.test(t)) bytes = Buffer.from(t, 'hex')
  else if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(t)) bytes = Buffer.from(t.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  if (!bytes || bytes.length !== 32) throw new Error('MP_TOKEN_KEY debe ser de 32 bytes (64 hex o base64)')
  return bytes
}

const b64 = (buf) => buf.toString('base64url')

function cifrar(valor, clave, contexto) {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', clave, iv)
  c.setAAD(Buffer.from(String(contexto)))
  const texto = Buffer.concat([c.update(String(valor), 'utf8'), c.final()])
  return [VERSION, b64(iv), b64(c.getAuthTag()), b64(texto)].join('.')
}

function descifrar(guardado, clave, contexto) {
  const [version, iv, etiqueta, texto] = String(guardado || '').split('.')
  if (version !== VERSION || !iv || !etiqueta || !texto) throw new Error('Secreto con formato desconocido')
  const d = crypto.createDecipheriv('aes-256-gcm', clave, Buffer.from(iv, 'base64url'))
  d.setAAD(Buffer.from(String(contexto)))
  d.setAuthTag(Buffer.from(etiqueta, 'base64url'))
  return Buffer.concat([d.update(Buffer.from(texto, 'base64url')), d.final()]).toString('utf8')
}

module.exports = { leerClave, cifrar, descifrar }
