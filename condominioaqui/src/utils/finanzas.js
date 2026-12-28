// Finanzas del comité: la cuenta mensual que rinde la administración y el comité aprueba.
//
// Lo que dice la Ley 21.442 (texto en public/ley-21442.json) y cómo se refleja acá:
//   - Art. 21: el administrador rinde cuenta documentada y pormenorizada ANTE EL COMITÉ EN FORMA
//     MENSUAL, con el detalle de ingresos y gastos (incluidas las remuneraciones y los pagos de
//     seguridad social del personal) y el saldo de caja. → armarRendicion() suma eso por mes;
//     cada egreso guarda el documento que lo respalda (boleta, factura, liquidación).
//   - Art. 14: en la asamblea ordinaria se entrega el balance de ingresos y egresos y los
//     verificadores de cada gasto. → las cuentas aprobadas del año son ese balance.
//
// Modelo:
//   movimientos_caja/{auto}         un ingreso o egreso de un mes (lo anota la administración)
//   rendiciones/{condominio}__{mes} la cuenta del mes enviada al comité, con la foto de los
//                                   totales y la decisión del comité (aprobada u observada)
//
// Los ingresos por gastos comunes NO se anotan a mano: salen de los cobros marcados Pagado con
// fecha de pago dentro del mes (caja, no devengado). El interés por mora que venía en esos
// cobros se separa: por el art. 39 va al fondo común de reserva.
//
// Archivo sin imports a Firebase ni React, para probarlo con Node (pruebas/finanzas.utils.test.mjs).

import { esFechaISOValida, esPeriodoValido, leerMonto, sumarMeses } from './gastosComunes.js'

export const TIPO_MOVIMIENTO = Object.freeze({ INGRESO: 'ingreso', EGRESO: 'egreso' })

// Deben coincidir con firestore.rules (movimientoCajaValido). El orden es el de la cuenta.
export const CATEGORIAS_EGRESO = Object.freeze({
  remuneraciones: 'Remuneraciones del personal',
  seguridad_social: 'Leyes sociales e imposiciones',
  consumos: 'Consumos básicos (luz, agua, gas)',
  mantencion: 'Mantención programada',
  reparaciones: 'Reparaciones',
  aseo_jardines: 'Aseo y jardines',
  seguridad: 'Seguridad y vigilancia',
  seguros: 'Seguros',
  administracion: 'Honorarios de administración',
  gastos_bancarios: 'Gastos bancarios',
  otros_egresos: 'Otros egresos',
})

export const CATEGORIAS_INGRESO = Object.freeze({
  uso_espacios: 'Uso o arriendo de espacios comunes',
  multas: 'Multas',
  otros_ingresos: 'Otros ingresos',
})

export const TIPOS_DOCUMENTO = Object.freeze({
  boleta: 'Boleta',
  factura: 'Factura',
  boleta_honorarios: 'Boleta de honorarios',
  liquidacion: 'Liquidación de sueldo',
  comprobante: 'Comprobante de pago',
  sin_documento: 'Sin documento',
})

export const ESTADO_RENDICION = Object.freeze({
  ENVIADA: 'Enviada',
  OBSERVADA: 'Observada',
  APROBADA: 'Aprobada',
})

export const CONCEPTO_MAXIMO = 140
export const PROVEEDOR_MAXIMO = 80
export const NUMERO_DOCUMENTO_MAXIMO = 40
export const NOTA_RENDICION_MAXIMA = 1000
// Saldo de caja posible: puede ser negativo (sobregiro), con el mismo tope que un cobro.
export const SALDO_MAXIMO = 1_000_000_000

export function idRendicion(condominioId, periodo) {
  return `${condominioId}__${periodo}`
}

export function etiquetaCategoria(tipo, categoria) {
  const tabla = tipo === TIPO_MOVIMIENTO.INGRESO ? CATEGORIAS_INGRESO : CATEGORIAS_EGRESO
  return tabla[categoria] || categoria || '—'
}

// ¿Se pueden anotar, corregir o borrar movimientos de ese mes? Mientras el comité no tenga la
// cuenta en sus manos (no enviada, u observada para corregir). Lo mismo exige firestore.rules.
export function periodoEditable(rendicion) {
  return !rendicion || rendicion.estado === ESTADO_RENDICION.OBSERVADA
}

// El saldo de caja puede ser negativo: "-150.000" o "-$150.000".
export function leerSaldo(texto) {
  const crudo = String(texto ?? '').trim()
  if (crudo === '' || /^-?\$?\s*0+$/.test(crudo)) return 0
  const negativo = crudo.startsWith('-')
  const monto = leerMonto(negativo ? crudo.slice(1) : crudo)
  if (monto === null) return null
  return negativo ? -monto : monto
}

// Valida lo que escribió la administración en el formulario. Devuelve { datos } listo para
// guardar (sin firma ni condominio) o { error } con un texto para mostrar.
export function validarMovimiento(form, periodo) {
  const tipo = form.tipo
  if (!Object.values(TIPO_MOVIMIENTO).includes(tipo)) return { error: 'Elige si es ingreso o egreso.' }
  const categorias = tipo === TIPO_MOVIMIENTO.INGRESO ? CATEGORIAS_INGRESO : CATEGORIAS_EGRESO
  if (!categorias[form.categoria]) return { error: 'Elige la categoría.' }
  const concepto = String(form.concepto ?? '').trim()
  if (!concepto) return { error: 'Escribe el concepto: qué se pagó o qué se recibió.' }
  if (concepto.length > CONCEPTO_MAXIMO) return { error: `El concepto no puede pasar de ${CONCEPTO_MAXIMO} caracteres.` }
  const monto = leerMonto(form.monto)
  if (monto === null) return { error: 'El monto no es válido.' }
  if (!esFechaISOValida(form.fecha)) return { error: 'La fecha no es válida.' }
  if (!esPeriodoValido(periodo) || !form.fecha.startsWith(periodo)) return { error: 'La fecha tiene que caer dentro del mes de la cuenta.' }
  const proveedor = String(form.proveedor ?? '').trim()
  if (proveedor.length > PROVEEDOR_MAXIMO) return { error: `El proveedor no puede pasar de ${PROVEEDOR_MAXIMO} caracteres.` }
  const documentoTipo = TIPOS_DOCUMENTO[form.documento_tipo] ? form.documento_tipo : 'sin_documento'
  const documentoNumero = documentoTipo === 'sin_documento' ? '' : String(form.documento_numero ?? '').trim()
  if (documentoNumero.length > NUMERO_DOCUMENTO_MAXIMO) return { error: 'El número de documento es demasiado largo.' }
  return {
    datos: {
      tipo,
      categoria: form.categoria,
      concepto,
      proveedor,
      monto,
      fecha: form.fecha,
      periodo,
      documento_tipo: documentoTipo,
      documento_numero: documentoNumero,
    },
  }
}

// Lo que entró por gastos comunes en el mes: cobros Pagado con pagado_el dentro del mes. El
// interés por mora se informa aparte (art. 39: va al fondo común de reserva).
export function ingresosPorGastosComunes(cobros, periodo) {
  let capital = 0
  let intereses = 0
  let cantidad = 0
  for (const c of cobros || []) {
    if (c.estado !== 'Pagado' || typeof c.pagado_el !== 'string' || !c.pagado_el.startsWith(`${periodo}-`)) continue
    const monto = Number(c.monto) || 0
    const interes = Math.min(Number(c.interes_mora) || 0, monto)
    capital += monto - interes
    intereses += interes
    cantidad++
  }
  return { capital, intereses, cantidad }
}

// Los períodos de cobros que se leen para saber qué se pagó en `periodo`: un pago de este mes
// puede ser de una cuota vieja. Un año hacia atrás y el mes siguiente (el gasto común se emite
// antes de que empiece el mes). Una deuda de más de un año pagada este mes no aparece: es raro,
// y leer más años cuesta lecturas en cada cambio de mes. La pantalla lo dice.
export function periodosParaIngresos(periodo, mesesAtras = 12) {
  return Array.from({ length: mesesAtras + 2 }, (_, i) => sumarMeses(periodo, 1 - i))
}

export function resumenMovimientos(movimientos) {
  const egresosPorCategoria = {}
  const ingresosPorCategoria = {}
  let egresos = 0
  let ingresos = 0
  for (const m of movimientos || []) {
    const monto = Number(m.monto) || 0
    if (m.tipo === TIPO_MOVIMIENTO.EGRESO) {
      egresos += monto
      egresosPorCategoria[m.categoria] = (egresosPorCategoria[m.categoria] || 0) + monto
    } else if (m.tipo === TIPO_MOVIMIENTO.INGRESO) {
      ingresos += monto
      ingresosPorCategoria[m.categoria] = (ingresosPorCategoria[m.categoria] || 0) + monto
    }
  }
  return {
    egresos,
    ingresos,
    egresosPorCategoria,
    ingresosPorCategoria,
    sinDocumento: (movimientos || []).filter((m) => m.tipo === TIPO_MOVIMIENTO.EGRESO && m.documento_tipo === 'sin_documento').length,
  }
}

// La cuenta del mes. saldoInicial es el saldo final de la cuenta aprobada del mes anterior, o
// el que escribe la administración la primera vez.
export function armarRendicion({ periodo, saldoInicial = 0, cobros = [], movimientos = [] }) {
  const gc = ingresosPorGastosComunes(cobros, periodo)
  const mov = resumenMovimientos(movimientos)
  const ingresosTotal = gc.capital + gc.intereses + mov.ingresos
  return {
    periodo,
    saldo_inicial: saldoInicial,
    ingresos: {
      gastos_comunes: gc.capital,
      intereses_mora: gc.intereses,
      otros: mov.ingresos,
      total: ingresosTotal,
      pagos_recibidos: gc.cantidad,
    },
    ingresos_por_categoria: mov.ingresosPorCategoria,
    egresos_total: mov.egresos,
    egresos_por_categoria: mov.egresosPorCategoria,
    cantidad_movimientos: (movimientos || []).length,
    egresos_sin_documento: mov.sinDocumento,
    saldo_final: saldoInicial + ingresosTotal - mov.egresos,
  }
}

// Desde que la cuenta se envió pueden entrar pagos fechados en ese mes (un comprobante revisado
// tarde). Los movimientos no cambian (quedan bloqueados), pero los cobros sí. Devuelve la
// diferencia de ingresos entre lo que vio el comité y lo que hay hoy (0 = calza).
export function diferenciaDesdeEnvio(rendicion, calculoActual) {
  if (!rendicion?.ingresos || !calculoActual) return 0
  return (calculoActual.ingresos.total || 0) - (rendicion.ingresos.total || 0)
}

// Los gastos de los reportes cerrados en el mes (gasto_real.costo_final), para no tipearlos
// dos veces. Cada uno se importa una sola vez: el id del movimiento lleva el de la solicitud.
export function egresosDesdeSolicitudes(solicitudes, periodo, fechaDe = (t) => t?.toDate?.()) {
  const lista = []
  for (const s of solicitudes || []) {
    const costo = Number(s?.gasto_real?.costo_final) || 0
    if (s.estado !== 'Resuelto' || costo <= 0) continue
    const cierre = fechaDe(s.fecha_cierre)
    if (!(cierre instanceof Date) || Number.isNaN(cierre.getTime())) continue
    const fecha = `${cierre.getFullYear()}-${String(cierre.getMonth() + 1).padStart(2, '0')}-${String(cierre.getDate()).padStart(2, '0')}`
    if (!fecha.startsWith(`${periodo}-`)) continue
    const lugar = s.lugar || s.direccion_texto || ''
    lista.push({
      id: idMovimientoDeSolicitud(s.id),
      solicitud_id: s.id,
      tipo: TIPO_MOVIMIENTO.EGRESO,
      categoria: 'reparaciones',
      concepto: `Reporte ${s.numero_ticket || s.id}${lugar ? ` · ${lugar}` : ''}`.slice(0, CONCEPTO_MAXIMO),
      proveedor: '',
      monto: Math.round(costo),
      fecha,
      periodo,
      documento_tipo: 'sin_documento',
      documento_numero: '',
    })
  }
  return lista
}

export function idMovimientoDeSolicitud(solicitudId) {
  return `sol__${solicitudId}`
}

// El saldo con que parte un mes: el final de la cuenta APROBADA del mes anterior. Sin ella,
// null (la administración lo escribe).
export function saldoInicialSugerido(rendicionAnterior) {
  return rendicionAnterior?.estado === ESTADO_RENDICION.APROBADA && Number.isInteger(rendicionAnterior.saldo_final)
    ? rendicionAnterior.saldo_final
    : null
}

// Texto corto del estado para la lista de meses.
export function textoEstadoRendicion(rendicion) {
  if (!rendicion) return 'Sin enviar al comité'
  if (rendicion.estado === ESTADO_RENDICION.APROBADA) return 'Aprobada por el comité'
  if (rendicion.estado === ESTADO_RENDICION.OBSERVADA) return 'Observada: corregir y reenviar'
  return 'Enviada, esperando al comité'
}
