// Carga masiva de teléfonos de las unidades (CSV pegado o subido desde Excel).
//
// Lógica pura (sin React ni Firebase), probada en pruebas/carga-residentes.utils.test.mjs.
//
// Qué se carga y qué no: SOLO el teléfono de WhatsApp de cada unidad (`contacto_whatsapp`), que es
// lo que necesitan los avisos de cobranza. No se cargan nombres ni RUT: Edificia no guarda datos
// personales que no necesite (ver utils/telefono.js).
//
// Cómo se encuentra la unidad: el archivo trae torre + unidad (como "Torre A" y "101") o una
// "etiqueta" ("Torre A · 101"). Se compara sin tildes ni mayúsculas, y tolera "A" por "Torre A" y
// "Depto 101" por "101". Una fila que no calza con UNA sola unidad con código activo es un error
// de esa fila: nunca se adivina.

import { esWhatsappValido, formatearWhatsapp, normalizarWhatsapp } from './telefono.js'

// Igual a normalizarTexto de busqueda.js (sin tildes, minúscula, espacios únicos). Se repite acá
// a propósito: busqueda.js importa módulos sin extensión y no corre bajo las pruebas de Node.
function normalizarTexto(texto) {
  return (texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export const MAX_FILAS = 3000
// Un mismo teléfono en más de esta cantidad de unidades casi siempre es una columna desfasada.
export const MAX_UNIDADES_POR_TELEFONO = 5

// ───────────────────────── Lectura de la tabla ─────────────────────────

// Excel en español guarda CSV con ";" (porque la coma es el decimal); pegado desde una celda sale
// con tabulaciones; y los CSV "de programador" usan ",". Se elige el separador que más aparece,
// fuera de comillas, en las primeras líneas.
export function detectarSeparador(texto) {
  const candidatos = ['\t', ';', ',']
  const cuenta = Object.fromEntries(candidatos.map((c) => [c, 0]))
  let enComillas = false
  let lineas = 0
  for (const c of String(texto)) {
    if (c === '"') enComillas = !enComillas
    else if (!enComillas && c in cuenta) cuenta[c] += 1
    else if (!enComillas && c === '\n' && ++lineas >= 5) break
  }
  return candidatos.reduce((mejor, c) => (cuenta[c] > cuenta[mejor] ? c : mejor), candidatos[0])
}

const limpiarCelda = (c) => String(c ?? '').trim().replace(/^'(?=[+\d])/, '') // el "'" lo agrega armarCsv ante "+"

// → [{ celdas: string[], linea: number }]  (linea = número de línea en el archivo, desde 1)
function leerFilas(texto) {
  const t = String(texto ?? '').replace(/^\uFEFF/, '')
  const sep = detectarSeparador(t)
  const filas = []
  let fila = []
  let celda = ''
  let enComillas = false
  let linea = 1
  let lineaInicio = 1

  const cerrarFila = () => {
    fila.push(celda)
    const celdas = fila.map(limpiarCelda)
    if (celdas.some((c) => c !== '')) filas.push({ celdas, linea: lineaInicio })
    fila = []
    celda = ''
  }

  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (enComillas) {
      if (c === '"') {
        if (t[i + 1] === '"') { celda += '"'; i++ } else enComillas = false
      } else {
        if (c === '\n') linea++
        celda += c
      }
    } else if (c === '"' && celda === '') {
      enComillas = true
    } else if (c === sep) {
      fila.push(celda)
      celda = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      cerrarFila()
      linea++
      lineaInicio = linea
    } else {
      celda += c
    }
  }
  if (celda !== '' || fila.length > 0) cerrarFila()
  return filas
}

export function parsearTabla(texto) {
  return leerFilas(texto).map((f) => f.celdas)
}

// ───────────────────────── Columnas y unidades ─────────────────────────

const clave = (c) => normalizarTexto(c).replace(/[^a-z0-9ñ]/g, '')
const esColTelefono = (h) => /(telefono|fono|celular|movil|whatsapp|contacto)/.test(h) || h === 'cel'
const esColEtiqueta = (h) => h === 'etiqueta'
const esColTorre = (h) => ['torre', 'edificio', 'bloque', 'block', 'sector', 'conjunto'].includes(h)
const esColUnidad = (h) => ['unidad', 'depto', 'dpto', 'departamento', 'casa', 'numero', 'nro', 'n', 'no', 'nunidad', 'ndepto'].includes(h)

function detectarColumnas(primeraFila, anchoMaximo) {
  const h = primeraFila.map(clave)
  const tel = h.findIndex(esColTelefono)
  const etiqueta = h.findIndex(esColEtiqueta)
  const unidad = h.findIndex(esColUnidad)
  const torre = h.findIndex(esColTorre)
  if (tel >= 0 && (unidad >= 0 || etiqueta >= 0)) return { columnas: { tel, unidad, torre, etiqueta }, conEncabezado: true }
  // Sin encabezado reconocible: por posición (torre, unidad, teléfono) o (unidad, teléfono).
  if (anchoMaximo >= 3) return { columnas: { torre: 0, unidad: 1, tel: 2, etiqueta: -1 }, conEncabezado: false }
  if (anchoMaximo === 2) return { columnas: { unidad: 0, tel: 1, torre: -1, etiqueta: -1 }, conEncabezado: false }
  return null
}

const normTexto = (s) => normalizarTexto(s).replace(/[·\-_/,.]+/g, ' ').replace(/\s+/g, ' ').trim()
const quitarTorre = (s) => normTexto(s).replace(/^(torre|edificio|bloque|block|sector)\s+/, '')
// Solo se quita el prefijo si lo sigue un número: "Depto 101" → "101", pero "Casa A" se queda igual.
const quitarUnidad = (s) => normTexto(s).replace(/^(departamento|depto|dpto|dep|unidad|casa|numero|nro|no|n)[\s.º°#]*(?=\d)/, '')

function indexar(unidades) {
  const activas = unidades.filter((u) => u.activa)
  const porTorreUnidad = new Map()
  const porEtiqueta = new Map()
  const porUnidad = new Map()
  for (const u of activas) {
    porTorreUnidad.set(`${quitarTorre(u.torre)}|${quitarUnidad(u.unidad)}`, u)
    porEtiqueta.set(normTexto(u.etiqueta), u)
    const k = quitarUnidad(u.unidad)
    porUnidad.set(k, [...(porUnidad.get(k) || []), u])
  }
  const inactivas = new Set(
    unidades.filter((u) => !u.activa).map((u) => `${quitarTorre(u.torre)}|${quitarUnidad(u.unidad)}`),
  )
  return { porTorreUnidad, porEtiqueta, porUnidad, inactivas }
}

function resolverUnidad(idx, { torre, unidad, etiqueta }) {
  if (etiqueta) {
    const u = idx.porEtiqueta.get(normTexto(etiqueta))
    return u ? { unidad: u } : { error: `No existe la unidad "${etiqueta}" en este edificio.` }
  }
  if (!unidad) return { error: 'Falta el número de unidad.' }
  if (torre) {
    const k = `${quitarTorre(torre)}|${quitarUnidad(unidad)}`
    const u = idx.porTorreUnidad.get(k)
    if (u) return { unidad: u }
    return {
      error: idx.inactivas.has(k)
        ? `${torre} · ${unidad} no tiene un código activo. Créalo o reactívalo en "Unidades y códigos" primero.`
        : `No existe "${torre} · ${unidad}" en este edificio (revisa la torre y el número).`,
    }
  }
  const candidatas = idx.porUnidad.get(quitarUnidad(unidad)) || []
  if (candidatas.length === 1) return { unidad: candidatas[0] }
  if (candidatas.length > 1) return { error: `La unidad "${unidad}" existe en varias torres (${candidatas.map((c) => c.torre).join(', ')}). Agrega la torre.` }
  return { error: `No existe la unidad "${unidad}" en este edificio.` }
}

// ───────────────────────── Teléfonos ─────────────────────────

const ORDENES_BORRAR = new Set(['borrar', 'eliminar', 'quitar'])

// → { telefono } | { borrar: true } | { vacio: true } | { error }
export function interpretarTelefono(celda) {
  const texto = String(celda ?? '').trim()
  if (texto === '') return { vacio: true }
  if (ORDENES_BORRAR.has(normalizarTexto(texto))) return { borrar: true }
  // Varios números en una celda ("912345678 / 987654321"): una unidad tiene UN contacto, no se elige por el usuario.
  if (/[/;,]|\sy\s|\so\s/.test(texto) && texto.replace(/\D/g, '').length > 11) {
    return { error: 'Hay más de un teléfono en la celda. Deja solo el principal.' }
  }
  if (!esWhatsappValido(texto)) {
    return { error: 'Teléfono no válido: un celular chileno tiene 9 dígitos y empieza con 9 (ej. 9 1234 5678).' }
  }
  return { telefono: normalizarWhatsapp(texto) }
}

// ───────────────────────── Interpretación de la carga ─────────────────────────

// `unidades`: los documentos de cuentas_unidad ({ codigo, torre, unidad, etiqueta, activa, contacto_whatsapp }).
// → { error } | { filas, cambios, resumen, avisos }
//   filas:   una por línea del archivo con su estado (para mostrar la revisión)
//   cambios: lo que se escribiría: [{ codigo, etiqueta, contacto_whatsapp, anterior }]
export function interpretarCarga(texto, unidades) {
  const leidas = leerFilas(texto)
  if (leidas.length === 0) return { error: 'No hay nada que cargar: el archivo está vacío.' }
  if (leidas.length > MAX_FILAS + 1) return { error: `El archivo tiene demasiadas filas (máximo ${MAX_FILAS}).` }

  const ancho = Math.max(...leidas.map((f) => f.celdas.length))
  const detectado = detectarColumnas(leidas[0].celdas, ancho)
  if (!detectado) return { error: 'No se reconocen las columnas. Usa la planilla que descargas aquí: Torre, Unidad, Teléfono.' }
  const { columnas: c, conEncabezado } = detectado
  const datos = conEncabezado ? leidas.slice(1) : leidas
  if (datos.length === 0) return { error: 'El archivo solo tiene el encabezado, sin filas.' }

  const idx = indexar(unidades)
  const celda = (f, i) => (i >= 0 ? f.celdas[i] ?? '' : '')

  // 1) Cada fila → unidad + teléfono, o error propio.
  const filas = datos.map((f) => {
    const origen = { linea: f.linea, texto: [celda(f, c.torre), celda(f, c.unidad), celda(f, c.etiqueta)].filter(Boolean).join(' · ') }
    const tel = interpretarTelefono(celda(f, c.tel))
    const r = resolverUnidad(idx, { torre: celda(f, c.torre), unidad: celda(f, c.unidad), etiqueta: celda(f, c.etiqueta) })
    if (r.error) return { ...origen, estado: 'error', motivo: r.error }
    if (tel.error) return { ...origen, unidad: r.unidad, estado: 'error', motivo: tel.error }
    if (tel.vacio) return { ...origen, unidad: r.unidad, estado: 'sin_telefono' }
    return { ...origen, unidad: r.unidad, telefono: tel.borrar ? '' : tel.telefono, borrar: Boolean(tel.borrar) }
  })

  // 2) La misma unidad en dos filas con teléfonos distintos: no se adivina, ambas quedan en error.
  const porUnidad = new Map()
  for (const f of filas) {
    if (f.telefono === undefined) continue
    porUnidad.set(f.unidad.codigo, [...(porUnidad.get(f.unidad.codigo) || []), f])
  }
  for (const grupo of porUnidad.values()) {
    if (new Set(grupo.map((g) => g.telefono)).size > 1) {
      const lineas = grupo.map((g) => g.linea).join(', ')
      for (const g of grupo) Object.assign(g, { estado: 'error', motivo: `La unidad aparece en las líneas ${lineas} con teléfonos distintos.`, telefono: undefined })
    }
  }

  // 3) Estado frente a lo que ya está guardado.
  const vistas = new Set()
  const cambios = []
  for (const f of filas) {
    if (f.estado) continue
    if (vistas.has(f.unidad.codigo)) { f.estado = 'igual'; continue } // línea repetida con el mismo teléfono
    vistas.add(f.unidad.codigo)
    const actual = f.unidad.contacto_whatsapp || ''
    if (f.telefono === actual) {
      f.estado = 'igual'
    } else {
      f.estado = f.borrar ? 'borra' : actual ? 'cambia' : 'nuevo'
      if (f.borrar && !actual) { f.estado = 'igual'; continue }
      cambios.push({ codigo: f.unidad.codigo, etiqueta: f.unidad.etiqueta, contacto_whatsapp: f.telefono, anterior: actual })
    }
  }

  const cuenta = (e) => filas.filter((f) => f.estado === e).length
  const resumen = {
    total: filas.length,
    nuevos: cuenta('nuevo'),
    cambian: cuenta('cambia'),
    borran: cuenta('borra'),
    iguales: cuenta('igual'),
    sinTelefono: cuenta('sin_telefono'),
    errores: cuenta('error'),
  }

  // 4) Avisos (no bloquean): un teléfono repetido en muchas unidades suele ser una columna corrida.
  const porTelefono = new Map()
  for (const cm of cambios) if (cm.contacto_whatsapp) porTelefono.set(cm.contacto_whatsapp, (porTelefono.get(cm.contacto_whatsapp) || 0) + 1)
  const avisos = [...porTelefono].filter(([, n]) => n > MAX_UNIDADES_POR_TELEFONO)
    .map(([tel, n]) => `El teléfono ${formatearWhatsapp(tel)} está en ${n} unidades. ¿Es correcto?`)

  return { filas, cambios, resumen, avisos }
}

// ───────────────────────── Planilla para descargar ─────────────────────────

const porEtiqueta = (a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es', { numeric: true })

// Todas las unidades con código activo y su teléfono actual, listas para completar en Excel.
// El teléfono va en formato nacional ("9 1234 5678"): con "+" delante, armarCsv lo protegería
// con un apóstrofe (contra fórmulas) y Excel lo mostraría.
export function armarPlantilla(unidades) {
  const filas = unidades
    .filter((u) => u.activa)
    .sort(porEtiqueta)
    .map((u) => [u.torre, u.unidad, u.contacto_whatsapp ? formatearWhatsapp(u.contacto_whatsapp).replace(/^\+56\s/, '') : ''])
  return { encabezados: ['Torre', 'Unidad', 'Teléfono'], filas }
}
