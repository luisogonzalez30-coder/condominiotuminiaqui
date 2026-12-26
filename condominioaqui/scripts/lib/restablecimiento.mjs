// Envía el correo de Firebase para que un Administrador elija su contraseña, SIN imprimir
// ningún enlace: el enlace va solo al buzón del administrador, no a un log.
//
// Usa la API pública de Firebase Auth (accounts:sendOobCode). La clave web no es un secreto:
// Firebase Hosting la publica en /__/firebase/init.json, y de ahí se lee, así que no hace falta
// guardar nada en GitHub. Se manda el Referer del sitio porque la clave está limitada por dominio.

const SITIO = 'https://edificia.web.app'

export async function leerClaveWeb(fetchFn = fetch) {
  const r = await fetchFn(`${SITIO}/__/firebase/init.json`)
  if (!r.ok) throw new Error(`No se pudo leer la configuración web (HTTP ${r.status}).`)
  const { apiKey } = await r.json()
  if (!apiKey) throw new Error('La configuración web no trae apiKey.')
  return apiKey
}

export async function enviarCorreoRestablecimiento(correo, fetchFn = fetch) {
  const clave = await leerClaveWeb(fetchFn)
  const r = await fetchFn(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(clave)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: `${SITIO}/` },
    body: JSON.stringify({ requestType: 'PASSWORD_RESET', email: correo }),
  })
  if (!r.ok) {
    const detalle = (await r.json().catch(() => ({})))?.error?.message || `HTTP ${r.status}`
    throw new Error(`Firebase no envió el correo: ${detalle}`)
  }
}
