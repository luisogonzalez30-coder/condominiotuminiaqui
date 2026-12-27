// Cobranza: interés por mora y etapas de seguimiento a los morosos. Sin Firebase ni React,
// probado con Node.
//
// La base legal, leída del texto de la Ley 21.442 que viaja en public/ley-21442.json:
//
//   Art. 7°   La deuda morosa devenga el interés del reglamento de copropiedad (o del reglamento
//             tipo), que "no podrá ser superior al 50% del interés corriente bancario".
//   Art. 6°   El administrador puede celebrar convenios de pago con los morosos.
//   Art. 20   n°4: el administrador informa al comité las gestiones de cobro a los morosos.
//             n°9: con acuerdo del comité, suspender luz, telecomunicaciones o calefacción a
//             las unidades morosas en TRES o más cuotas, continuas o discontinuas.
//   Art. 36   Lo mismo, a requerimiento escrito del administrador y con autorización del
//             comité; nunca la luz de una unidad donde viva una persona electrodependiente.
//
// La tasa la fija el reglamento de cada edificio y la escribe la administración: Edificia no la
// inventa, solo la aplica y avisa si parece pasar el tope. El interés corriente bancario lo
// publica la CMF cada mes y no se consulta desde acá (las sesiones no la alcanzan); por eso el
// tope se muestra como advertencia y no se calcula solo.

const DIA_MS = 86_400_000

// Tasa mensual (%) que se acepta guardar. 5% mensual ya es más del doble de lo que hoy
// permite el tope legal: sirve para atajar un error de tipeo ("15" en vez de "1,5").
export const TASA_MORA_MAXIMA = 5
export const DIAS_GRACIA_MAXIMO = 30

// Las etapas del seguimiento. El número de cuotas vencidas es lo que manda (es lo que mira la
// ley para la suspensión); los días de atraso solo adelantan la etapa 2.
export const ETAPAS_COBRANZA = Object.freeze([
  {
    id: 0, clave: 'al_dia', titulo: 'Al día',
    accion: '',
  },
  {
    id: 1, clave: 'recordatorio', titulo: 'Recordatorio',
    accion: 'Recordarle el pago por WhatsApp o correo. Muchas veces es un olvido.',
  },
  {
    id: 2, clave: 'aviso', titulo: 'Aviso de cobranza',
    accion: 'Enviar un aviso formal con el detalle de la deuda y ofrecer un convenio de pago (art. 6°).',
  },
  {
    id: 3, clave: 'comite', titulo: 'Escalado al comité',
    accion: 'Informar al comité (art. 20 n°4). Con 3 o más cuotas, el comité puede acordar la suspensión de servicios (art. 20 n°9 y art. 36), nunca la luz si vive una persona electrodependiente.',
  },
  {
    id: 4, clave: 'presidente', titulo: 'Escalado al presidente',
    accion: 'Deuda de 6 o más cuotas o de más de 6 meses: llevarlo al presidente del comité para decidir la cobranza judicial.',
  },
])

const dos = (n) => String(n).padStart(2, '0')

function aDias(fechaISO) {
  const [a, m, d] = String(fechaISO).split('-').map(Number)
  return Date.UTC(a, m - 1, d) / DIA_MS
}

function deDias(dias) {
  const f = new Date(dias * DIA_MS)
  return `${f.getUTCFullYear()}-${dos(f.getUTCMonth() + 1)}-${dos(f.getUTCDate())}`
}

export function sumarDias(fechaISO, dias) {
  return deDias(aDias(fechaISO) + dias)
}

export function diasEntre(desdeISO, hastaISO) {
  return aDias(hastaISO) - aDias(desdeISO)
}

const esFecha = (v) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v)

// La configuración guardada en condominios/{id}/documentos/cobranza, ya validada. null = el
// edificio no cobra interés.
export function leerConfigMora(doc) {
  const tasa = Number(doc?.tasa_mora_mensual)
  if (!Number.isFinite(tasa) || tasa <= 0 || tasa > TASA_MORA_MAXIMA) return null
  const gracia = Number.isInteger(doc?.dias_gracia) && doc.dias_gracia >= 0 && doc.dias_gracia <= DIAS_GRACIA_MAXIMO ? doc.dias_gracia : 0
  // Desde cuándo se cobra. Encender el interés no cobra hacia atrás la mora que el edificio
  // nunca aplicó: esa decisión, si se toma, es de la asamblea y no de un botón.
  return { tasaMensual: tasa, diasGracia: gracia, vigenteDesde: esFecha(doc?.vigente_desde) ? doc.vigente_desde : null }
}

// "1,5" / "1.5" / "1,5%" → 1.5. null si no es una tasa aceptable.
export function leerTasa(texto) {
  const limpio = String(texto ?? '').replace('%', '').replace(',', '.').trim()
  if (!/^\d{1,2}(\.\d{1,3})?$/.test(limpio)) return null
  const n = Number(limpio)
  return n > 0 && n <= TASA_MORA_MAXIMA ? n : null
}

// El capital de un cobro: su monto sin el interés que ya traía. El interés no genera interés
// (no hay anatocismo): por eso se descuenta antes de calcular.
export function capitalDe(cobro) {
  const monto = Number(cobro?.monto) || 0
  const interes = Number.isInteger(cobro?.interes_mora) ? cobro.interes_mora : 0
  return Math.max(0, monto - interes)
}

// Interés simple de UN cobro entre dos fechas (ISO, `desde` excluido, `hasta` incluido). Corre
// desde el día siguiente al vencimiento más los días de gracia, y se corta el día del pago.
// Un cobro con comprobante en revisión no corre: el vecino dice que pagó, y si la
// administración lo rechaza, el interés de esos días no se cobra (se pierde a favor del vecino).
export function interesDeCobro(cobro, { desde, hasta, config }) {
  if (!config || !esFecha(cobro?.vencimiento) || !esFecha(hasta)) return { dias: 0, interes: 0 }
  if (cobro.estado === 'Comprobante enviado') return { dias: 0, interes: 0 }
  let inicio = sumarDias(cobro.vencimiento, config.diasGracia)
  if (esFecha(desde) && desde > inicio) inicio = desde
  let fin = hasta
  if (cobro.estado === 'Pagado') {
    if (!esFecha(cobro.pagado_el)) return { dias: 0, interes: 0 }
    if (cobro.pagado_el < fin) fin = cobro.pagado_el
  }
  const dias = Math.max(0, diasEntre(inicio, fin))
  const interes = Math.round((capitalDe(cobro) * config.tasaMensual * dias) / 100 / 30)
  return { dias, interes }
}

// El interés por mora que se suma al cobro de `periodo` de UNA unidad. `cobros` son los cobros
// anteriores de esa unidad (de cualquier estado). Se cobra lo que corrió hasta `hoy` desde el
// último corte: cada cobro generado con interés guarda en `mora_hasta` hasta dónde se cobró, así
// que generar dos meses seguidos nunca cobra dos veces los mismos días.
export function interesMoraParaPeriodo(cobros, { periodo, hoy, config }) {
  if (!config) return { total: 0, detalle: [], corte: null }
  const anteriores = cobros.filter((c) => c.periodo < periodo)
  const cortes = [config.vigenteDesde, ...anteriores.map((c) => c.mora_hasta)].filter(esFecha).sort()
  const desde = cortes.length ? cortes[cortes.length - 1] : null
  const detalle = []
  let total = 0
  for (const c of anteriores) {
    const { dias, interes } = interesDeCobro(c, { desde, hasta: hoy, config })
    if (interes > 0) {
      detalle.push({ periodo: c.periodo, dias, interes })
      total += interes
    }
  }
  detalle.sort((a, b) => a.periodo.localeCompare(b.periodo))
  return { total, detalle, corte: hoy }
}

// ---------- Morosidad por unidad ----------

// Un cobro es una cuota vencida si sigue pendiente (no pagado ni en revisión) y ya pasó su
// vencimiento.
export function esCuotaVencida(cobro, hoy) {
  return cobro.estado === 'Pendiente' && esFecha(cobro.vencimiento) && cobro.vencimiento < hoy
}

export function etapaDe({ cuotasVencidas, diasAtraso }) {
  if (cuotasVencidas <= 0) return 0
  if (cuotasVencidas >= 6 || diasAtraso > 180) return 4
  if (cuotasVencidas >= 3) return 3
  if (cuotasVencidas === 2 || diasAtraso > 30) return 2
  return 1
}

// Agrupa los cobros pendientes del edificio por unidad y calcula su etapa. Solo devuelve las
// unidades con al menos una cuota vencida, de la más grave a la menos.
//   cobros    pendientes de cualquier mes (suscribirCobrosPendientes)
//   gestiones bitácora de gestiones_cobranza del edificio
export function morososDelEdificio(cobros, { hoy, gestiones = [] } = {}) {
  const porUnidad = new Map()
  for (const c of cobros) {
    if (!esCuotaVencida(c, hoy)) continue
    const clave = c.unidad_etiqueta
    if (!porUnidad.has(clave)) porUnidad.set(clave, { unidad_etiqueta: clave, codigo_unidad: c.codigo_unidad, cobros: [] })
    porUnidad.get(clave).cobros.push(c)
  }
  const ultimas = new Map()
  for (const g of gestiones) {
    const previa = ultimas.get(g.unidad_etiqueta)
    if (!previa || milisDe(g.creado_en) > milisDe(previa.creado_en)) ultimas.set(g.unidad_etiqueta, g)
  }
  const lista = [...porUnidad.values()].map((u) => {
    const vencimientos = u.cobros.map((c) => c.vencimiento).sort()
    const diasAtraso = diasEntre(vencimientos[0], hoy)
    const cuotasVencidas = u.cobros.length
    return {
      ...u,
      cobros: u.cobros.sort((a, b) => a.periodo.localeCompare(b.periodo)),
      cuotasVencidas,
      deuda: u.cobros.reduce((s, c) => s + (Number(c.monto) || 0), 0),
      diasAtraso,
      etapa: etapaDe({ cuotasVencidas, diasAtraso }),
      ultimaGestion: ultimas.get(u.unidad_etiqueta) || null,
      escaladaAlComite: gestiones.some((g) => g.unidad_etiqueta === u.unidad_etiqueta && ['escalado_comite', 'escalado_presidente'].includes(g.tipo)),
    }
  })
  return lista.sort((a, b) => b.etapa - a.etapa || b.deuda - a.deuda || a.unidad_etiqueta.localeCompare(b.unidad_etiqueta, 'es', { numeric: true }))
}

function milisDe(t) {
  if (!t) return 0
  if (typeof t.toMillis === 'function') return t.toMillis()
  if (t instanceof Date) return t.getTime()
  if (typeof t.seconds === 'number') return t.seconds * 1000
  return Number(t) || 0
}

export function resumenMorosidad(morosos) {
  const porEtapa = [0, 0, 0, 0, 0]
  let deuda = 0
  for (const m of morosos) {
    porEtapa[m.etapa]++
    deuda += m.deuda
  }
  return { unidades: morosos.length, deuda, porEtapa, conSuspensionPosible: morosos.filter((m) => m.cuotasVencidas >= 3).length }
}

// ---------- Bitácora de gestiones ----------

// Lo que cada rol puede anotar. El comité no gestiona la cobranza (eso es de la
// administración, que responde por ella), pero sí deja constancia de lo que acuerda: la
// suspensión de servicios necesita su autorización (art. 36). Debe coincidir con firestore.rules.
export const TIPOS_GESTION = Object.freeze({
  llamada: { texto: 'Llamada o mensaje', roles: ['ADMINISTRADOR'] },
  aviso: { texto: 'Aviso de cobranza enviado', roles: ['ADMINISTRADOR'] },
  convenio: { texto: 'Convenio de pago (art. 6°)', roles: ['ADMINISTRADOR'] },
  escalado_comite: { texto: 'Informado al comité (art. 20 n°4)', roles: ['ADMINISTRADOR'] },
  escalado_presidente: { texto: 'Escalado al presidente del comité', roles: ['ADMINISTRADOR'] },
  solicitud_suspension: { texto: 'Pide al comité autorizar la suspensión (art. 36)', roles: ['ADMINISTRADOR'] },
  acuerdo_comite: { texto: 'Acuerdo del comité', roles: ['COMITE'] },
  observacion_comite: { texto: 'Observación del comité', roles: ['COMITE'] },
  otro: { texto: 'Otra gestión', roles: ['ADMINISTRADOR'] },
})

export const NOTA_GESTION_MAXIMA = 500

export function tiposGestionPara(rol) {
  return Object.entries(TIPOS_GESTION).filter(([, t]) => t.roles.includes(rol)).map(([id, t]) => ({ id, texto: t.texto }))
}

// El texto del recordatorio que la administración copia o abre en su WhatsApp. No lleva el
// código de la unidad salvo que se pase el enlace de la cuenta (que lo lleva a propósito: es el
// que la administración ya le manda a cada propietario).
export function textoAvisoMoroso({ edificio, moroso, enlaceCuenta, formatearMonto, etiquetaPeriodo }) {
  const meses = moroso.cobros.map((c) => etiquetaPeriodo(c.periodo)).join(', ')
  const lineas = [
    `Hola, le escribimos de la administración de ${edificio}.`,
    `La unidad ${moroso.unidad_etiqueta} registra ${moroso.cuotasVencidas === 1 ? 'una cuota vencida' : `${moroso.cuotasVencidas} cuotas vencidas`} de gasto común (${meses}), por un total de ${formatearMonto(moroso.deuda)}.`,
  ]
  if (moroso.etapa >= 2) lineas.push('Si necesita pagar en cuotas, podemos acordar un convenio de pago.')
  if (enlaceCuenta) lineas.push(`Puede ver el detalle y pagar aquí: ${enlaceCuenta}`)
  lineas.push('Si ya pagó, por favor ignore este mensaje o envíenos el comprobante. Gracias.')
  return lineas.join('\n')
}
