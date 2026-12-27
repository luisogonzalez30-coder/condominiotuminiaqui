// Presupuesto anual del condominio contra el gasto real (Ley 21.442 art. 22, texto en
// public/ley-21442.json).
//
// Lo que dice la ley y cómo se refleja:
//   - El administrador confecciona un presupuesto estimativo de doce meses, considerando el
//     promedio mensual de los gastos comunes ordinarios del mismo período anterior y la
//     proyección de mantenciones y reparaciones programadas. → partidasDesdeHistoria() propone
//     cada partida desde los egresos reales de los doce meses previos.
//   - Informa el monto disponible en el fondo común de reserva y si se proyecta usarlo; la
//     proyección de ingresos, y si hace falta un recargo en el cobro para cubrirlo. → campos
//     fondo_disponible, uso_fondo_proyectado, ingresos_proyectados y recargo.
//   - Se remite al comité y a cada copropietario con al menos treinta días de antelación al
//     inicio del período. → diasParaInicio() y la advertencia de plazo.
//   - Lo aprueba el comité (salvo materias que pidan acuerdo de asamblea). → mismo flujo de
//     aprobación que la cuenta del mes.
//
// El gasto real sale de los egresos de movimientos_caja (la cuenta del mes), por categoría.
// Sin imports a Firebase ni React (pruebas/presupuesto.utils.test.mjs).

import { esPeriodoValido, leerMonto, sumarMeses } from './gastosComunes.js'
import { CATEGORIAS_EGRESO, TIPO_MOVIMIENTO } from './finanzas.js'

export const ESTADO_PRESUPUESTO = Object.freeze({
  BORRADOR: 'Borrador',
  ENVIADO: 'Enviado',
  OBSERVADO: 'Observado',
  APROBADO: 'Aprobado',
})

export const DIAS_ANTICIPACION_LEGAL = 30
export const NOTA_PRESUPUESTO_MAXIMA = 1000

export function idPresupuesto(condominioId, desde) {
  return `${condominioId}__${desde}`
}

export function mesesDelPresupuesto(desde) {
  return Array.from({ length: 12 }, (_, i) => sumarMeses(desde, i))
}

export function etiquetaRango(desde, etiquetaPeriodo) {
  return `${etiquetaPeriodo(desde)} a ${etiquetaPeriodo(sumarMeses(desde, 11))}`
}

export function presupuestoEditable(p) {
  return !p || p.estado === ESTADO_PRESUPUESTO.BORRADOR || p.estado === ESTADO_PRESUPUESTO.OBSERVADO
}

// Meses ya corridos del período a la fecha de `periodoActual` (0 si no empieza, 12 si terminó).
export function mesesTranscurridos(desde, periodoActual) {
  if (periodoActual < desde) return 0
  const [a1, m1] = desde.split('-').map(Number)
  const [a2, m2] = periodoActual.split('-').map(Number)
  return Math.min(12, (a2 - a1) * 12 + (m2 - m1) + 1)
}

// Días entre hoy (AAAA-MM-DD) y el primer día del período. Negativo si ya empezó.
export function diasParaInicio(desde, hoy) {
  const inicio = Date.UTC(...desde.split('-').map(Number).map((n, i) => (i === 1 ? n - 1 : n)), 1)
  const [a, m, d] = hoy.split('-').map(Number)
  return Math.round((inicio - Date.UTC(a, m - 1, d)) / 86_400_000)
}

export function totalPartidas(partidas) {
  return Object.values(partidas || {}).reduce((s, v) => s + (Number(v) || 0), 0)
}

// Propone cada partida anual desde los egresos reales de los doce meses anteriores al inicio.
// Es el promedio mensual por doce, es decir, lo mismo que se gastó: la administración suma
// encima lo programado (mantenciones, reparaciones) y lo extraordinario que pueda estimar.
export function partidasDesdeHistoria(movimientos, desde) {
  const meses = new Set(mesesDelPresupuesto(sumarMeses(desde, -12)))
  const partidas = {}
  for (const m of movimientos || []) {
    if (m.tipo !== TIPO_MOVIMIENTO.EGRESO || !meses.has(m.periodo) || !CATEGORIAS_EGRESO[m.categoria]) continue
    partidas[m.categoria] = (partidas[m.categoria] || 0) + (Number(m.monto) || 0)
  }
  return partidas
}

// Presupuesto contra lo real, por partida, a la fecha.
//   aLaFecha  lo presupuestado para los meses ya corridos (prorrata en doces)
//   real      lo gastado en esos meses según la cuenta del mes
export function ejecucion({ partidas, movimientos, desde, periodoActual }) {
  const meses = new Set(mesesDelPresupuesto(desde))
  const transcurridos = mesesTranscurridos(desde, periodoActual)
  const real = {}
  const realPorMes = Object.fromEntries([...meses].map((p) => [p, 0]))
  for (const m of movimientos || []) {
    if (m.tipo !== TIPO_MOVIMIENTO.EGRESO || !meses.has(m.periodo)) continue
    const monto = Number(m.monto) || 0
    real[m.categoria] = (real[m.categoria] || 0) + monto
    realPorMes[m.periodo] += monto
  }
  const categorias = Object.keys(CATEGORIAS_EGRESO).filter((c) => (partidas?.[c] || 0) > 0 || (real[c] || 0) > 0)
  const filas = categorias.map((categoria) => {
    const anual = Number(partidas?.[categoria]) || 0
    const aLaFecha = Math.round((anual * transcurridos) / 12)
    const gastado = real[categoria] || 0
    return {
      categoria,
      anual,
      aLaFecha,
      real: gastado,
      diferencia: gastado - aLaFecha,
      porcentaje: aLaFecha > 0 ? Math.round((gastado / aLaFecha) * 100) : null,
      sinPresupuesto: anual === 0 && gastado > 0,
    }
  })
  const anual = totalPartidas(partidas)
  const aLaFecha = Math.round((anual * transcurridos) / 12)
  const gastado = filas.reduce((s, f) => s + f.real, 0)
  return {
    transcurridos,
    filas,
    total: { anual, aLaFecha, real: gastado, diferencia: gastado - aLaFecha, porcentaje: aLaFecha > 0 ? Math.round((gastado / aLaFecha) * 100) : null },
    porMes: mesesDelPresupuesto(desde).map((p) => ({ periodo: p, real: realPorMes[p], presupuesto: Math.round(anual / 12) })),
  }
}

// Partida pasada de lo presupuestado a la fecha por más de este margen: se marca.
export const MARGEN_DESVIACION = 0.1

export function estaDesviada(fila) {
  return fila.sinPresupuesto || (fila.aLaFecha > 0 && fila.real > fila.aLaFecha * (1 + MARGEN_DESVIACION))
}

// Lo que el presupuesto deja a la vista para decidir si hace falta recargo: gastos proyectados
// menos uso del fondo, contra ingresos proyectados.
export function balanceProyectado({ partidas, ingresosProyectados = 0, usoFondo = 0 }) {
  const gastos = totalPartidas(partidas)
  const aCubrir = gastos - usoFondo
  return { gastos, aCubrir, ingresos: ingresosProyectados, deficit: Math.max(0, aCubrir - ingresosProyectados) }
}

// Valida el formulario. `form.partidas` trae textos por categoría.
export function validarPresupuesto(form) {
  if (!esPeriodoValido(form.desde)) return { error: 'Elige el mes en que empieza el período de doce meses.' }
  const partidas = {}
  for (const [categoria, texto] of Object.entries(form.partidas || {})) {
    if (!CATEGORIAS_EGRESO[categoria]) continue
    if (String(texto ?? '').trim() === '' || String(texto).trim() === '0') continue
    const monto = leerMonto(texto)
    if (monto === null) return { error: `El monto de «${CATEGORIAS_EGRESO[categoria]}» no es válido.` }
    partidas[categoria] = monto
  }
  if (Object.keys(partidas).length === 0) return { error: 'Escribe al menos una partida.' }
  const opcional = (texto, nombre) => {
    if (String(texto ?? '').trim() === '' || String(texto).trim() === '0') return 0
    const n = leerMonto(texto)
    if (n === null) throw new Error(`${nombre} no es válido.`)
    return n
  }
  try {
    const ingresos = opcional(form.ingresos_proyectados, 'El ingreso proyectado')
    const usoFondo = opcional(form.uso_fondo_proyectado, 'El uso del fondo')
    const recargo = String(form.recargo_pct ?? '').trim().replace(',', '.')
    const recargoPct = recargo === '' ? 0 : Number(recargo)
    if (!Number.isFinite(recargoPct) || recargoPct < 0 || recargoPct > 100) return { error: 'El recargo es un porcentaje entre 0 y 100.' }
    const nota = String(form.nota ?? '').trim()
    if (nota.length > NOTA_PRESUPUESTO_MAXIMA) return { error: `La nota no puede pasar de ${NOTA_PRESUPUESTO_MAXIMA} caracteres.` }
    return {
      datos: {
        desde: form.desde,
        partidas,
        ingresos_proyectados: ingresos,
        uso_fondo_proyectado: usoFondo,
        recargo_pct: recargoPct,
        nota,
      },
    }
  } catch (e) {
    return { error: e.message }
  }
}
