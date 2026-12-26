// Conciliación bancaria: cruzar los abonos de la cartola del banco con los cobros
// de gastos comunes que siguen sin pagarse.
//
// Archivo sin imports de Firebase ni de React: se prueba con Node a secas.
//
// Qué hace y qué NO hace:
//   · Lee una cartola exportada como CSV (columnas distintas según el banco).
//   · Propone, para cada abono, el cobro que lo explica. NUNCA marca nada solo:
//     lo que sale de acá es una propuesta que la administración confirma.
//   · No inventa coincidencias: sin el monto exacto no hay propuesta.
//
// Cómo decide (de más a menos seguro):
//   alta            el monto calza Y la glosa nombra la unidad (o su código).
//   media           el monto calza y solo hay un cobro con ese monto; la glosa no
//                   dice de quién es. Viene sin marcar: lo decide una persona.
//   ambigua         varios cobros calzan: la persona elige cuál.
//   monto_distinto  la glosa nombra una unidad, pero el monto no es el de su cobro
//                   (pago parcial o doble). Solo se informa: no se marca pagado un
//                   cobro por un monto que no es el suyo.
//   ya_registrado   ese abono ya se aplicó antes (ver "Repetir la cartola").
//   sin_coincidencia  nada que ver.
//
// Repetir la cartola: al marcar pagado se guarda como fecha de pago la fecha del
// abono. Si se sube otra vez la misma cartola, el abono encuentra un cobro ya
// pagado con la misma fecha y monto, y se informa "ya registrado" en vez de
// pagar el cobro del mes siguiente (que tiene el mismo monto). No hay campo
// nuevo en Firestore: no hizo falta tocar las reglas.

import { esFechaISOValida, ESTADO_COBRO } from './gastosComunes.js'

export const CONFIANZA = Object.freeze({
  ALTA: 'alta',
  MEDIA: 'media',
  AMBIGUA: 'ambigua',
  MONTO_DISTINTO: 'monto_distinto',
  YA_REGISTRADO: 'ya_registrado',
  SIN_COINCIDENCIA: 'sin_coincidencia',
})

const TOPE_OPCIONES = 8

// ---------- Texto ----------

function sinTildes(texto) {
  return String(texto ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

// "Dpto1204 Torre-A" → ['dpto', '1204', 'torre', 'a']. Se separa también el borde
// entre letras y números: en las glosas de transferencia el depto viene pegado.
export function tokens(texto) {
  return sinTildes(texto)
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
}

function contieneSecuencia(lista, secuencia) {
  if (secuencia.length === 0) return false
  for (let i = 0; i + secuencia.length <= lista.length; i++) {
    if (secuencia.every((t, j) => lista[i + j] === t)) return true
  }
  return false
}

// ---------- Leer la cartola ----------

function dividirLinea(linea, separador) {
  const celdas = []
  let actual = ''
  let entreComillas = false
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i]
    if (c === '"') {
      if (entreComillas && linea[i + 1] === '"') {
        actual += '"'
        i++
      } else {
        entreComillas = !entreComillas
      }
    } else if (c === separador && !entreComillas) {
      celdas.push(actual.trim())
      actual = ''
    } else {
      actual += c
    }
  }
  celdas.push(actual.trim())
  return celdas
}

function elegirSeparador(lineas) {
  const muestra = lineas.filter((l) => l.trim()).slice(0, 15)
  for (const sep of [';', '\t', '|']) {
    if (muestra.some((l) => l.includes(sep))) return sep
  }
  return ','
}

// '05/11/2026', '5-11-26', '2026-11-05', '05.11.2026 10:32' → '2026-11-05' (o null).
export function leerFechaCartola(texto) {
  const t = String(texto ?? '').trim().split(/[\sT]/)[0]
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  let anio, mes, dia
  if (m) {
    ;[, anio, mes, dia] = m
  } else {
    m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/)
    if (!m) return null
    ;[, dia, mes, anio] = m
    if (anio.length === 2) anio = `20${anio}`
  }
  const iso = `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
  return esFechaISOValida(iso) ? iso : null
}

// Montos tal como los entregan los bancos: "45000", "$45.000", "45.000,00",
// "-45.000", "(45.000)", "45000.00". CLP no tiene decimales: una cola de dos
// decimales se descarta. Devuelve un entero (con signo) o null.
export function leerMontoCartola(texto) {
  let t = String(texto ?? '').replace(/[\s$]/g, '')
  if (!t) return null
  let negativo = false
  if (/^\(.*\)$/.test(t)) {
    negativo = true
    t = t.slice(1, -1)
  }
  if (t.startsWith('-')) {
    negativo = !negativo
    t = t.slice(1)
  } else if (t.startsWith('+')) {
    t = t.slice(1)
  }
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) {
    t = t.replace(/[.,]/g, '') // 45.000 · 1.045.000 → miles
  } else if (/^\d{1,3}([.,]\d{3})+[.,]\d{1,2}$/.test(t)) {
    t = t.replace(/[.,]\d{1,2}$/, '').replace(/[.,]/g, '') // 45.000,00 → sin decimales
  } else if (/^\d+[.,]\d{1,2}$/.test(t)) {
    t = t.replace(/[.,]\d{1,2}$/, '') // 45000.00
  } else if (!/^\d+$/.test(t)) {
    return null
  }
  const monto = Number(t)
  if (!Number.isSafeInteger(monto)) return null
  return negativo ? -monto : monto
}

const ROLES = [
  ['fecha', (c) => c === 'fecha' || c.startsWith('fecha ')],
  ['tipo', (c) => c.includes('cargo') && c.includes('abono')],
  ['abono', (c) => /abono|deposito|ingreso|credito/.test(c)],
  ['cargo', (c) => /cargo|giro|egreso|debito|retiro/.test(c)],
  ['monto', (c) => c === 'monto' || c === 'importe' || c === 'valor' || c.startsWith('monto ')],
  ['descripcion', (c) => /descripcion|glosa|detalle|movimiento|concepto|observacion/.test(c)],
]

function detectarColumnas(celdas) {
  const columnas = {}
  celdas.forEach((celda, indice) => {
    const c = sinTildes(celda).trim()
    for (const [rol, prueba] of ROLES) {
      if (columnas[rol] === undefined && prueba(c)) {
        columnas[rol] = indice
        break
      }
    }
  })
  const hayMonto = columnas.abono !== undefined || columnas.monto !== undefined
  return columnas.fecha !== undefined && hayMonto ? columnas : null
}

// Devuelve { movimientos, cargosIgnorados, filasIgnoradas, error }.
// `movimientos` son SOLO los abonos: [{ linea, fecha, descripcion, monto, clave }].
// `clave` identifica el abono dentro de la cartola (dos transferencias idénticas el
// mismo día llevan claves distintas).
export function parsearCartola(texto) {
  const lineas = String(texto ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)
  const separador = elegirSeparador(lineas)

  let columnas = null
  let inicio = 0
  for (let i = 0; i < Math.min(lineas.length, 40); i++) {
    const encontrado = detectarColumnas(dividirLinea(lineas[i], separador))
    if (encontrado) {
      columnas = encontrado
      inicio = i + 1
      break
    }
  }
  if (!columnas) {
    return {
      movimientos: [],
      cargosIgnorados: 0,
      filasIgnoradas: 0,
      error:
        'No reconocí las columnas. La primera fila debe tener títulos como "Fecha", "Descripción" y "Abono" (o "Monto"). ' +
        'Si descargaste un Excel, ábrelo y guárdalo como CSV.',
    }
  }

  const movimientos = []
  const repetidos = new Map()
  let cargosIgnorados = 0
  let filasIgnoradas = 0

  for (let i = inicio; i < lineas.length; i++) {
    if (!lineas[i].trim()) continue
    const celdas = dividirLinea(lineas[i], separador)
    const fecha = leerFechaCartola(celdas[columnas.fecha])
    if (!fecha) {
      filasIgnoradas++
      continue
    }

    let monto = null
    if (columnas.tipo !== undefined && columnas.monto !== undefined) {
      const valor = leerMontoCartola(celdas[columnas.monto])
      const tipo = sinTildes(celdas[columnas.tipo]).trim()
      if (valor !== null && /^a/.test(tipo)) monto = Math.abs(valor)
      else if (valor !== null && /^c/.test(tipo)) {
        cargosIgnorados++
        continue
      }
    } else if (columnas.abono !== undefined) {
      const abono = leerMontoCartola(celdas[columnas.abono])
      if (abono !== null && abono > 0) monto = abono
      else {
        const cargo = columnas.cargo !== undefined ? leerMontoCartola(celdas[columnas.cargo]) : null
        if (cargo !== null && cargo !== 0) cargosIgnorados++
        else filasIgnoradas++
        continue
      }
    } else {
      const valor = leerMontoCartola(celdas[columnas.monto])
      if (valor === null || valor === 0) {
        filasIgnoradas++
        continue
      }
      if (valor < 0) {
        cargosIgnorados++
        continue
      }
      monto = valor
    }
    if (monto === null || monto <= 0) {
      filasIgnoradas++
      continue
    }

    const descripcion = columnas.descripcion !== undefined ? celdas[columnas.descripcion] || '' : ''
    const base = `${fecha}|${monto}|${sinTildes(descripcion).replace(/\s+/g, ' ').trim()}`
    const n = (repetidos.get(base) || 0) + 1
    repetidos.set(base, n)
    movimientos.push({ linea: i + 1, fecha, descripcion, monto, clave: `${base}#${n}` })
  }

  return { movimientos, cargosIgnorados, filasIgnoradas, error: null }
}

// ---------- Cruzar con los cobros ----------

// "Torre A · 101" (así lo fija firestore.rules) → { torre: ['torre','a'], unidad: ['101'] }
function pistasDeUnidad(cobro) {
  const [torre, ...resto] = String(cobro.unidad_etiqueta ?? '').split('·')
  const unidad = resto.join('·')
  return { torre: tokens(torre), unidad: tokens(unidad || torre) }
}

// 2 = la glosa nombra la unidad con su torre, o trae su código.
// 1 = nombra el número de la unidad (sin torre).
// 0 = no la nombra.
export function puntajeDeTexto(descripcion, cobro) {
  const texto = sinTildes(descripcion)
  if (cobro.codigo_unidad && texto.includes(String(cobro.codigo_unidad).toLowerCase())) return 2
  const palabras = tokens(descripcion)
  const { torre, unidad } = pistasDeUnidad(cobro)
  if (!contieneSecuencia(palabras, unidad)) return 0
  const torreEnTexto = torre.length > 0 && unidad !== torre && torre.every((t) => palabras.includes(t))
  return torreEnTexto ? 2 : 1
}

const porAntiguedad = (a, b) => String(a.periodo).localeCompare(String(b.periodo))

function resumir(resultados) {
  const resumen = Object.fromEntries(Object.values(CONFIANZA).map((c) => [c, 0]))
  for (const r of resultados) resumen[r.confianza]++
  return resumen
}

// `cobros` mezcla pendientes y pagados (los pagados sirven para reconocer una
// cartola ya aplicada). Devuelve { resultados, resumen }; cada resultado:
//   { movimiento, confianza, cobro?, opciones?, diferencia? }
// Un cobro se propone a lo más una vez: dos abonos iguales de la misma unidad
// pagan dos meses, no el mismo dos veces. Entre meses empatados gana el más viejo.
export function conciliar(movimientos, cobros, { hoy } = {}) {
  const pendientes = cobros.filter((c) => c.estado !== ESTADO_COBRO.PAGADO)
  const pagadosPorClave = new Map()
  for (const c of cobros) {
    if (c.estado !== ESTADO_COBRO.PAGADO || !c.pagado_el) continue
    const clave = `${c.pagado_el}|${c.monto}`
    pagadosPorClave.set(clave, [...(pagadosPorClave.get(clave) || []), c])
  }

  const usados = new Set()
  const ordenados = [...movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.linea - b.linea)
  const resultados = []

  for (const movimiento of ordenados) {
    const libres = pendientes.filter((c) => !usados.has(c.id))
    const iguales = libres
      .filter((c) => c.monto === movimiento.monto)
      .map((cobro) => ({ cobro, puntaje: puntajeDeTexto(movimiento.descripcion, cobro) }))
    const mejor = iguales.reduce((m, x) => Math.max(m, x.puntaje), 0)

    // 1) El monto calza y la glosa nombra la unidad.
    if (mejor >= 1) {
      const finalistas = iguales.filter((x) => x.puntaje === mejor).map((x) => x.cobro)
      const unidades = new Set(finalistas.map((c) => c.codigo_unidad))
      if (unidades.size === 1) {
        const cobro = [...finalistas].sort(porAntiguedad)[0]
        usados.add(cobro.id)
        resultados.push({ movimiento, confianza: CONFIANZA.ALTA, cobro })
      } else {
        const opciones = [...unidades].map((u) => finalistas.filter((c) => c.codigo_unidad === u).sort(porAntiguedad)[0])
        resultados.push({ movimiento, confianza: CONFIANZA.AMBIGUA, opciones: opciones.slice(0, TOPE_OPCIONES) })
      }
      continue
    }

    // 2) Un abono que ya se aplicó antes (misma fecha de pago y monto).
    const aplicados = pagadosPorClave.get(`${movimiento.fecha}|${movimiento.monto}`)
    if (aplicados?.length) {
      const cobro = aplicados.shift()
      resultados.push({ movimiento, confianza: CONFIANZA.YA_REGISTRADO, cobro })
      continue
    }

    // 3) Solo el monto: un único cobro lo explica, o hay que elegir.
    if (iguales.length === 1) {
      usados.add(iguales[0].cobro.id)
      resultados.push({ movimiento, confianza: CONFIANZA.MEDIA, cobro: iguales[0].cobro })
      continue
    }
    if (iguales.length > 1) {
      const opciones = [...iguales.map((x) => x.cobro)].sort(porAntiguedad).slice(0, TOPE_OPCIONES)
      resultados.push({ movimiento, confianza: CONFIANZA.AMBIGUA, opciones, truncadas: iguales.length > TOPE_OPCIONES })
      continue
    }

    // 4) La glosa nombra una unidad pero el monto no es el de su cobro.
    const nombrados = libres
      .map((cobro) => ({ cobro, puntaje: puntajeDeTexto(movimiento.descripcion, cobro) }))
      .filter((x) => x.puntaje >= 1)
    if (nombrados.length > 0) {
      const tope = Math.max(...nombrados.map((x) => x.puntaje))
      const cobro = nombrados.filter((x) => x.puntaje === tope).map((x) => x.cobro).sort(porAntiguedad)[0]
      resultados.push({ movimiento, confianza: CONFIANZA.MONTO_DISTINTO, cobro, diferencia: movimiento.monto - cobro.monto })
      continue
    }

    resultados.push({ movimiento, confianza: CONFIANZA.SIN_COINCIDENCIA })
  }

  return { resultados, resumen: resumir(resultados), hoy: hoy ?? null }
}

// La fecha que se guarda como "pagado el": la del abono, sin pasarse de hoy (una
// cartola con fecha futura sería un error del archivo, y las reglas aceptan
// cualquier fecha válida).
export function fechaDePago(movimiento, hoy) {
  return hoy && movimiento.fecha > hoy ? hoy : movimiento.fecha
}

// Los meses que hay que traer para reconocer abonos ya aplicados: los de cada
// abono y el anterior y el siguiente (un cobro se emite antes de que empiece el mes).
export function periodosAConsultar(movimientos) {
  const periodos = new Set()
  for (const { fecha } of movimientos) {
    const [anio, mes] = fecha.split('-').map(Number)
    for (const delta of [-1, 0, 1]) {
      const indice = anio * 12 + (mes - 1) + delta
      periodos.add(`${Math.floor(indice / 12)}-${String((indice % 12) + 1).padStart(2, '0')}`)
    }
  }
  return [...periodos].sort()
}
