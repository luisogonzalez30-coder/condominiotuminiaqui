// Fondo común de reserva (Ley 21.442 art. 39, texto en public/ley-21442.json).
//
// Lo que dice la ley y cómo se refleja:
//   - Es para gastos comunes extraordinarios, urgentes o imprevistos. Su uso lo AUTORIZA EL
//     COMITÉ. → un uso nace "Por autorizar" y solo el comité lo autoriza o rechaza
//     (firestore.rules); solo los usos autorizados restan del saldo.
//   - Excepción: la ASAMBLEA, por mayoría absoluta de los derechos, puede destinar parte del fondo
//     a gastos ORDINARIOS de mantención o reparación, sin tocar la parte reservada al personal.
//     → ese uso exige el acuerdo de una asamblea cerrada y la pantalla no deja pasar de lo
//     disponible fuera de la reserva del personal.
//   - Siempre hay un porcentaje del fondo para los pagos por término de contrato del personal,
//     que fija la asamblea extraordinaria a propuesta de la administración. → porcentaje_personal.
//   - Se forma con el recargo sobre los gastos comunes (el del reglamento o el de la asamblea,
//     nunca menos de 5% del gasto común mensual), con las multas e intereses que pagan los
//     copropietarios y con los aportes por uso y goce exclusivo de bienes comunes (art. 28).
//     → tipos de ingreso; la pantalla propone el aporte del mes y los intereses cobrados.
//   - En condominios de vivienda social (art. 75) el fondo se rige por el reglamento de la ley,
//     así que el mínimo de 5% se advierte, no se impone.
//
// Sin imports a Firebase ni React (pruebas/fondo-reserva.utils.test.mjs).

import { esFechaISOValida, leerMonto } from './gastosComunes.js'

export const RECARGO_MINIMO_LEGAL = 5

// Deben coincidir con firestore.rules (movimientoFondoValido).
export const TIPOS_INGRESO_FONDO = Object.freeze({
  recargo: 'Recargo sobre los gastos comunes',
  multas_intereses: 'Multas e intereses pagados',
  uso_exclusivo: 'Uso y goce exclusivo de bienes comunes (art. 28)',
  rendimientos: 'Intereses o rendimientos de la cuenta',
  otro_ingreso: 'Otro ingreso',
})

export const CLASES_USO = Object.freeze({
  extraordinario: { texto: 'Gasto extraordinario, urgente o imprevisto', autoriza: 'comite' },
  termino_contrato: { texto: 'Término de contrato del personal', autoriza: 'comite' },
  mantencion_ordinaria: { texto: 'Mantención o reparación ordinaria', autoriza: 'asamblea' },
})

export const ESTADO_USO = Object.freeze({
  POR_AUTORIZAR: 'Por autorizar',
  AUTORIZADO: 'Autorizado',
  RECHAZADO: 'Rechazado',
})

export const CONCEPTO_FONDO_MAXIMO = 140

// "5", "5,5", "12.5" → número entre 0 y 100, o null.
export function leerPorcentaje(texto) {
  const limpio = String(texto ?? '').trim().replace('%', '').replace(',', '.')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(limpio)) return null
  const n = Number(limpio)
  return n >= 0 && n <= 100 ? n : null
}

export function leerConfigFondo(doc) {
  if (!doc) return null
  return {
    porcentajeRecargo: Number(doc.porcentaje_recargo) || 0,
    porcentajePersonal: Number(doc.porcentaje_personal) || 0,
    saldoInicial: Number.isInteger(doc.saldo_inicial) ? doc.saldo_inicial : 0,
    saldoInicialFecha: doc.saldo_inicial_fecha || null,
  }
}

const esIngreso = (m) => m.tipo !== 'uso'

// Saldo del fondo: el saldo con que se empezó a llevar acá, más los ingresos, menos los usos
// AUTORIZADOS. Lo "por autorizar" se informa aparte: todavía no salió.
export function saldoFondo(config, movimientos) {
  const c = config || { porcentajePersonal: 0, saldoInicial: 0 }
  let ingresos = 0
  let usos = 0
  let porAutorizar = 0
  for (const m of movimientos || []) {
    const monto = Number(m.monto) || 0
    if (esIngreso(m)) ingresos += monto
    else if (m.estado === ESTADO_USO.AUTORIZADO) usos += monto
    else if (m.estado === ESTADO_USO.POR_AUTORIZAR) porAutorizar += monto
  }
  const saldo = c.saldoInicial + ingresos - usos
  const reservadoPersonal = Math.max(0, Math.round((saldo * c.porcentajePersonal) / 100))
  return {
    saldo,
    ingresos,
    usos,
    porAutorizar,
    reservadoPersonal,
    // Lo que puede usarse sin tocar la reserva del personal, descontado lo ya pedido.
    disponible: Math.max(0, saldo - reservadoPersonal - porAutorizar),
  }
}

// Lo que entró y salió en un mes (para la tarjeta "este mes").
export function movimientoDelMes(movimientos, periodo) {
  const delMes = (movimientos || []).filter((m) => m.periodo === periodo)
  return {
    aportes: delMes.filter(esIngreso).reduce((s, m) => s + (Number(m.monto) || 0), 0),
    usos: delMes.filter((m) => !esIngreso(m) && m.estado === ESTADO_USO.AUTORIZADO).reduce((s, m) => s + (Number(m.monto) || 0), 0),
  }
}

// El gasto común emitido en un período (sin el interés por mora que va dentro del monto).
export function gastoComunEmitido(cobros, periodo) {
  return (cobros || [])
    .filter((c) => c.periodo === periodo)
    .reduce((s, c) => s + Math.max(0, (Number(c.monto) || 0) - (Number(c.interes_mora) || 0)), 0)
}

// Aporte propuesto del mes: el porcentaje sobre el gasto común emitido. Es una propuesta: si el
// edificio ya incluye el recargo dentro del monto, la administración lo ajusta antes de guardar.
export function aporteSugerido({ cobros, periodo, porcentaje }) {
  const base = gastoComunEmitido(cobros, periodo)
  return { base, monto: Math.round((base * (Number(porcentaje) || 0)) / 100) }
}

// ¿Ya hay un ingreso de ese tipo anotado para el mes? Evita registrar dos veces el mismo aporte.
export function yaRegistrado(movimientos, tipo, periodo) {
  return (movimientos || []).some((m) => m.tipo === tipo && m.periodo === periodo)
}

export function alertasFondo(config) {
  const alertas = []
  if (!config) {
    alertas.push('Configura el porcentaje de recargo y el saldo con que parte el fondo.')
    return alertas
  }
  if (config.porcentajeRecargo < RECARGO_MINIMO_LEGAL) {
    alertas.push(`El recargo está bajo el ${RECARGO_MINIMO_LEGAL}% del gasto común mensual que pide el art. 39 (salvo condominios de vivienda social, art. 75).`)
  }
  if (!config.porcentajePersonal) {
    alertas.push('Falta la parte del fondo reservada al término de contratos del personal: la fija la asamblea extraordinaria (art. 39).')
  }
  return alertas
}

// Valida el formulario de un ingreso o un uso. Devuelve { datos } o { error }.
export function validarMovimientoFondo(form, { saldo = null, asambleaAprobada = null } = {}) {
  const tipo = form.tipo
  const esUso = tipo === 'uso'
  if (!esUso && !TIPOS_INGRESO_FONDO[tipo]) return { error: 'Elige qué tipo de movimiento es.' }
  const concepto = String(form.concepto ?? '').trim()
  if (!concepto) return { error: 'Escribe el concepto.' }
  if (concepto.length > CONCEPTO_FONDO_MAXIMO) return { error: `El concepto no puede pasar de ${CONCEPTO_FONDO_MAXIMO} caracteres.` }
  const monto = leerMonto(form.monto)
  if (monto === null) return { error: 'El monto no es válido.' }
  if (!esFechaISOValida(form.fecha)) return { error: 'La fecha no es válida.' }
  const datos = { tipo, concepto, monto, fecha: form.fecha, periodo: form.fecha.slice(0, 7) }
  if (!esUso) return { datos: { ...datos, estado: 'Registrado' } }

  const clase = CLASES_USO[form.clase] ? form.clase : null
  if (!clase) return { error: 'Elige para qué se usa el fondo.' }
  if (clase === 'mantencion_ordinaria') {
    if (!asambleaAprobada?.asambleaId || !asambleaAprobada?.materiaId) {
      return { error: 'Para mantención o reparación ordinaria hace falta el acuerdo de la asamblea (art. 39). Elige la asamblea y la materia aprobada.' }
    }
    if (saldo && monto > saldo.disponible) {
      return { error: 'Ese monto tocaría la parte del fondo reservada al personal, y la ley no lo permite para gastos ordinarios.' }
    }
    return { datos: { ...datos, clase, estado: ESTADO_USO.AUTORIZADO, asamblea_id: asambleaAprobada.asambleaId, materia_id: asambleaAprobada.materiaId } }
  }
  if (saldo && monto > saldo.saldo - saldo.porAutorizar) {
    return { error: 'El fondo no alcanza para ese monto, contando lo que ya está por autorizar.' }
  }
  return { datos: { ...datos, clase, estado: ESTADO_USO.POR_AUTORIZAR } }
}

// Las materias aprobadas en asambleas cerradas, para elegir el acuerdo que autoriza un uso.
export function acuerdosAprobados(asambleas) {
  const lista = []
  for (const a of asambleas || []) {
    if (a.estado !== 'Cerrada') continue
    const aprobadas = new Set((a.resultados || []).filter((r) => r.aprobada).map((r) => r.materia_id))
    for (const m of a.materias || []) {
      if (aprobadas.has(m.id)) lista.push({ asambleaId: a.id, materiaId: m.id, texto: `${a.fecha} · ${a.titulo || "Asamblea"}: ${m.texto || m.id}` })
    }
  }
  return lista
}
