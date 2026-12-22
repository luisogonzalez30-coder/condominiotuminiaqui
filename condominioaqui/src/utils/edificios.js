// Varios edificios por administrador: lógica pura (sin React ni Firebase), probada en
// pruebas/edificios.utils.test.mjs.
//
// Un perfil normal tiene UN edificio (`condominio_id`). Un administrador de varias comunidades
// además trae `condominios_ids`. Esto espeja `condominiosDelUsuario()` de firestore.rules y
// `edificiosDe()` del bot: si una cambia, cambian las tres.

export const MAX_EDIFICIOS = 30
export const MAX_UNIDADES = 3000

// Rutas de la app que un id de edificio taparía. Igual a RESERVADOS de bot/src/condominios.js.
export const IDS_RESERVADOS = [
  'login', 'panel', 'conserjeria', 'estado', 'demo', 'admin', 'api', 'assets', 'icons',
  'privacidad', 'terminos', 'ver-por-dentro', 'robots', 'sitemap', 'manifest',
]

export function edificiosDe(perfil) {
  const lista = Array.isArray(perfil?.condominios_ids) ? perfil.condominios_ids.filter((x) => typeof x === 'string' && x) : []
  const propio = typeof perfil?.condominio_id === 'string' && perfil.condominio_id ? [perfil.condominio_id] : []
  return [...new Set([...propio, ...lista])]
}

// Qué edificio queda activo al entrar: el último que usó (si todavía es suyo), si no el de
// origen de su perfil, si no el primero. Nunca uno que no esté en su lista: lo guardado en el
// navegador es solo una preferencia, no una autorización (las reglas de Firestore deciden).
export function elegirEdificioActivo(ids, guardado, propio) {
  if (guardado && ids.includes(guardado)) return guardado
  if (propio && ids.includes(propio)) return propio
  return ids[0] ?? null
}

// "Condominio Los Álamos 2" → "condominio-los-alamos-2" (máx. 40, sin guiones en los bordes).
export function slugDesdeNombre(nombre) {
  return String(nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
}

const RE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const entero = (texto) => (/^\d{1,2}$/.test(String(texto).trim()) ? Number(texto) : NaN)

export const INSTALACIONES = [
  { clave: 'ascensores', etiqueta: 'Ascensores' },
  { clave: 'gas', etiqueta: 'Gas común' },
  { clave: 'piscina', etiqueta: 'Piscina' },
  { clave: 'electrogeno', etiqueta: 'Grupo electrógeno' },
]

// Del formulario (todo texto) al cuerpo que espera POST /api/condominios.
// → { cuerpo } o { error }. El servidor vuelve a validar todo: esto es solo para avisar rápido.
export function armarAlta({ nombre, id, torres, instalaciones = {} }) {
  const nombreOk = String(nombre || '').trim()
  if (nombreOk.length < 3 || nombreOk.length > 80) return { error: 'El nombre debe tener entre 3 y 80 caracteres.' }

  const idOk = String(id || '').trim()
  if (idOk.length < 3 || idOk.length > 40 || !RE_ID.test(idOk)) {
    return { error: 'El link debe tener 3 a 40 letras minúsculas, números o guiones (ej. los-alerces).' }
  }
  if (IDS_RESERVADOS.includes(idOk)) return { error: `El link "${idOk}" está reservado por la app. Elige otro.` }

  if (!Array.isArray(torres) || torres.length === 0) return { error: 'Agrega al menos una torre.' }
  const torresOk = []
  let unidades = 0
  for (const t of torres) {
    const nombreTorre = String(t?.nombre || '').trim()
    const pisos = entero(t?.pisos)
    const porPiso = entero(t?.unidades_por_piso)
    if (!nombreTorre || !(pisos >= 1) || !(porPiso >= 1)) {
      return { error: 'Cada torre necesita nombre, pisos y unidades por piso (números de 1 a 99).' }
    }
    unidades += pisos * porPiso
    torresOk.push({ nombre: nombreTorre, pisos, unidades_por_piso: porPiso })
  }
  if (new Set(torresOk.map((t) => t.nombre.toLowerCase())).size !== torresOk.length) return { error: 'Hay dos torres con el mismo nombre.' }
  if (unidades > MAX_UNIDADES) return { error: `Son demasiadas unidades (máximo ${MAX_UNIDADES}).` }

  return {
    cuerpo: {
      id: idOk,
      nombre: nombreOk,
      torres: torresOk,
      instalaciones: Object.fromEntries(INSTALACIONES.map(({ clave }) => [clave, instalaciones[clave] === true])),
    },
    unidades,
  }
}

export const totalUnidades = (torres) =>
  (torres || []).reduce((n, t) => n + (entero(t?.pisos) || 0) * (entero(t?.unidades_por_piso) || 0), 0)
