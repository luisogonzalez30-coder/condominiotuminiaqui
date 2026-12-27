// Asambleas de copropietarios: citación, asistencia, quórum, votaciones y acta.
//
// Todo lo que decide si una asamblea se constituyó o si un acuerdo se aprobó está acá, sin
// Firebase, para probarlo con números (pruebas/asambleas.utils.test.mjs).
//
// Lo que dice la Ley 21.442 y cómo se refleja:
//   - Art. 16: cita el presidente del comité o el administrador, personalmente, por carta
//     certificada o por correo electrónico, con la tabla de materias. La citación indica la
//     primera y la segunda citación. → textoCitacion() arma ese texto; enviarlo es del usuario.
//   - Art. 15: el quórum para constituirse y para acordar depende del tipo de asamblea y de la
//     materia. La tabla del artículo viene como imagen en el texto oficial, así que acá NO se
//     fija ningún porcentaje como "el legal": cada asamblea guarda sus porcentajes y la pantalla
//     propone valores de partida que el administrador debe confirmar con el art. 15 y su
//     reglamento. Mejor un número a la vista que un número escondido y quizás equivocado.
//   - El quórum se mide en DERECHOS (la alícuota de cada unidad), no en personas. Si el edificio
//     no cargó alícuotas, cada unidad pesa lo mismo y la pantalla lo advierte.

export const TIPOS_ASAMBLEA = {
  ordinaria: 'Ordinaria',
  extraordinaria: 'Extraordinaria',
}

export const MODALIDADES = {
  presencial: 'Presencial',
  remota: 'Remota',
  mixta: 'Mixta (presencial y remota)',
}

export const QUIEN_CITA = {
  presidente_comite: 'Presidente del comité de administración',
  administrador: 'Administrador',
}

export const ESTADOS_ASAMBLEA = {
  CITADA: 'Citada',
  EN_CURSO: 'En curso',
  CERRADA: 'Cerrada',
  ANULADA: 'Anulada',
}

export const OPCIONES_VOTO = {
  si: 'A favor',
  no: 'En contra',
  abstencion: 'Abstención',
}

// Cómo se aprueba una materia:
//   mayoria_asistentes  más de la mitad de los derechos presentes
//   pct_asistentes      al menos `pct`% de los derechos presentes
//   pct_total           al menos `pct`% de TODOS los derechos del condominio
export const REGLAS_ACUERDO = {
  mayoria_asistentes: 'Mayoría absoluta de los asistentes',
  pct_asistentes: 'Porcentaje de los derechos asistentes',
  pct_total: 'Porcentaje del total de derechos',
}

// Valores de partida. NO son "los de la ley": se muestran para editarlos.
export const PROPUESTA_QUORUM = {
  ordinaria: { quorumPrimera: 33, quorumSegunda: 0, regla: 'mayoria_asistentes', pct: 50 },
  extraordinaria: { quorumPrimera: 66, quorumSegunda: 50, regla: 'pct_asistentes', pct: 66 },
}

export const MAX_MATERIAS = 20
export const MAX_TEXTO_MATERIA = 200

const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/

// ── Unidades y derechos ───────────────────────────────────────────────────

// Clave estable de una unidad para el id de su voto: asamblea__materia__clave. Así una unidad
// vota una sola vez por materia, venga el voto por la web o anotado en la sala (crear un
// documento que ya existe falla). Es cyrb53: el bot usa la MISMA función (bot/src/comunidad.js)
// y las dos pruebas fijan los mismos resultados.
export function claveUnidad(etiqueta) {
  const texto = String(etiqueta ?? '').trim()
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}

export const idVoto = (asambleaId, materiaId, etiqueta) => `${asambleaId}__${materiaId}__${claveUnidad(etiqueta)}`

const aNumero = (texto) => {
  const limpio = String(texto ?? '').trim().replace('%', '').replace(/\s/g, '')
  // "1.234,56" → 1234.56 ; "1,25" → 1.25 ; "1.25" → 1.25
  const normal = limpio.includes(',') ? limpio.replace(/\./g, '').replace(',', '.') : limpio
  const n = Number(normal)
  return Number.isFinite(n) ? n : NaN
}

// La planilla de alícuotas que pega el administrador, una unidad por línea:
//   "Torre A; 101; 1,25"   o   "Torre A · 101; 1,25"   (también con tabulador)
// Devuelve { valores: { etiqueta: porcentaje }, errores: [texto], desconocidas: [etiqueta] }.
// Una unidad que no existe en el edificio no se guarda: se avisa.
export function leerPlanillaAlicuotas(texto, etiquetasDelEdificio = []) {
  const conocidas = new Set(etiquetasDelEdificio)
  const valores = {}
  const errores = []
  const desconocidas = []
  String(texto ?? '').split(/\r?\n/).forEach((linea, i) => {
    if (!linea.trim()) return
    const partes = linea.split(/[;\t]/).map((p) => p.trim()).filter(Boolean)
    if (partes.length < 2) return errores.push(`Línea ${i + 1}: falta la alícuota`)
    const valor = aNumero(partes[partes.length - 1])
    const etiqueta = partes.length >= 3 ? `${partes[0]} · ${partes[1]}` : partes[0]
    if (!Number.isFinite(valor) || valor <= 0 || valor > 100) return errores.push(`Línea ${i + 1}: "${partes[partes.length - 1]}" no es una alícuota válida`)
    if (conocidas.size && !conocidas.has(etiqueta)) return desconocidas.push(etiqueta)
    valores[etiqueta] = valor
  })
  return { valores, errores, desconocidas }
}

// El peso de cada unidad, en porcentaje del total (suman 100). Con alícuotas cargadas se usan
// esas, escaladas a 100 por si la planilla no suma exacto; sin ellas, todas pesan lo mismo.
// Una unidad sin alícuota cuando hay planilla pesa 0 y se lista en `sinAlicuota`.
export function pesosDeUnidades(etiquetas, alicuotas = null) {
  const lista = [...new Set(etiquetas)]
  const hayPlanilla = alicuotas && Object.keys(alicuotas).length > 0
  const brutos = {}
  const sinAlicuota = []
  for (const e of lista) {
    if (!hayPlanilla) brutos[e] = 1
    else if (Number(alicuotas[e]) > 0) brutos[e] = Number(alicuotas[e])
    else { brutos[e] = 0; sinAlicuota.push(e) }
  }
  const total = Object.values(brutos).reduce((a, b) => a + b, 0)
  const pesos = {}
  for (const e of lista) pesos[e] = total > 0 ? (brutos[e] / total) * 100 : 0
  return { pesos, porAlicuota: Boolean(hayPlanilla), sinAlicuota }
}

const suma = (pesos, etiquetas) => [...new Set(etiquetas)].reduce((a, e) => a + (pesos[e] || 0), 0)
const redondear = (n) => Math.round(n * 100) / 100

// ── Asistencia y quórum de constitución ───────────────────────────────────

// Quiénes están: los anotados en la sala más las unidades que votaron por la web (votar a
// distancia es asistir a distancia). Se cuentan una vez.
export function presentesDe(asamblea, votos = []) {
  const set = new Set(asamblea?.asistentes || [])
  for (const v of votos) if (v?.unidad_etiqueta) set.add(v.unidad_etiqueta)
  return [...set]
}

// ¿Se constituyó? En la citación que corresponda: un quórum de 0 en segunda citación significa
// "con los que asistan", pero igual hace falta al menos una unidad.
export function quorumConstitucion({ pesos, presentes, citacion = 1, quorumPrimera = 0, quorumSegunda = 0 }) {
  const requerido = citacion === 2 ? quorumSegunda : quorumPrimera
  const pct = redondear(suma(pesos, presentes.filter((e) => e in pesos)))
  const hay = presentes.some((e) => (pesos[e] || 0) > 0)
  return { pct, requerido, citacion, alcanza: hay && pct + 1e-9 >= requerido }
}

// ── Resultado de una materia ──────────────────────────────────────────────

// Un voto por unidad: si por error quedaron dos (otro id), vale el primero registrado.
export function votosUnicos(votos, materiaId) {
  const porUnidad = new Map()
  const ordenados = votos
    .filter((v) => v.materia_id === materiaId && v.unidad_etiqueta)
    .sort((a, b) => (a.creado_ms ?? 0) - (b.creado_ms ?? 0))
  for (const v of ordenados) if (!porUnidad.has(v.unidad_etiqueta)) porUnidad.set(v.unidad_etiqueta, v)
  return [...porUnidad.values()]
}

export function resultadoMateria({ materia, votos, pesos, presentes }) {
  const validos = votosUnicos(votos, materia.id).filter((v) => v.unidad_etiqueta in pesos)
  const totales = { si: 0, no: 0, abstencion: 0 }
  const unidades = { si: 0, no: 0, abstencion: 0 }
  for (const v of validos) {
    if (!(v.opcion in totales)) continue
    totales[v.opcion] += pesos[v.unidad_etiqueta] || 0
    unidades[v.opcion] += 1
  }
  const presentesPct = suma(pesos, [...presentes, ...validos.map((v) => v.unidad_etiqueta)].filter((e) => e in pesos))
  const regla = materia.regla in REGLAS_ACUERDO ? materia.regla : 'mayoria_asistentes'
  const base = regla === 'pct_total' ? 100 : presentesPct
  const pctSi = base > 0 ? (totales.si / base) * 100 : 0
  const requerido = regla === 'mayoria_asistentes' ? 50 : Number(materia.pct) || 0
  // Mayoría absoluta = MÁS de la mitad; un porcentaje = AL MENOS ese porcentaje.
  const aprobada = totales.si > 0 && (regla === 'mayoria_asistentes' ? pctSi > 50 + 1e-9 : pctSi + 1e-9 >= requerido)
  return {
    materiaId: materia.id,
    texto: materia.texto,
    regla,
    requerido,
    base: redondear(base),
    si: redondear(totales.si),
    no: redondear(totales.no),
    abstencion: redondear(totales.abstencion),
    unidades,
    votantes: validos.length,
    pctSi: redondear(pctSi),
    aprobada,
  }
}

export function textoRegla(materia) {
  if (materia.regla === 'pct_total') return `${materia.pct}% del total de derechos`
  if (materia.regla === 'pct_asistentes') return `${materia.pct}% de los derechos asistentes`
  return 'Mayoría absoluta de los asistentes'
}

// ── Validación del formulario ─────────────────────────────────────────────

export function validarAsamblea(d, hoy) {
  const errores = []
  if (!(d.tipo in TIPOS_ASAMBLEA)) errores.push('Elige el tipo de asamblea')
  if (!d.titulo || d.titulo.trim().length < 3 || d.titulo.length > 120) errores.push('Escribe un título de 3 a 120 caracteres')
  if (!RE_FECHA.test(d.fecha || '')) errores.push('Elige la fecha')
  else if (hoy && d.fecha < hoy) errores.push('La fecha ya pasó')
  if (!RE_HORA.test(d.horaPrimera || '')) errores.push('Indica la hora de la primera citación')
  if (!RE_HORA.test(d.horaSegunda || '')) errores.push('Indica la hora de la segunda citación')
  else if (RE_HORA.test(d.horaPrimera || '') && d.horaSegunda <= d.horaPrimera) errores.push('La segunda citación va después de la primera')
  if (!(d.modalidad in MODALIDADES)) errores.push('Elige la modalidad')
  if (d.modalidad !== 'remota' && (!d.lugar || d.lugar.trim().length < 3)) errores.push('Indica el lugar')
  if (d.modalidad !== 'presencial' && !/^https:\/\/\S{4,190}$/.test(d.enlace || '')) errores.push('Pega el enlace de la reunión (https://…)')
  if (!(d.citadaPor in QUIEN_CITA)) errores.push('Indica quién cita')
  for (const [campo, nombre] of [['quorumPrimera', 'primera'], ['quorumSegunda', 'segunda']]) {
    const n = d[campo]
    if (!Number.isInteger(n) || n < 0 || n > 100) errores.push(`El quórum de ${nombre} citación va de 0 a 100`)
  }
  const materias = d.materias || []
  if (materias.length === 0) errores.push('Agrega al menos una materia a la tabla')
  if (materias.length > MAX_MATERIAS) errores.push(`Máximo ${MAX_MATERIAS} materias`)
  materias.forEach((m, i) => {
    if (!m.texto || m.texto.trim().length < 3 || m.texto.length > MAX_TEXTO_MATERIA) errores.push(`Materia ${i + 1}: escribe de 3 a ${MAX_TEXTO_MATERIA} caracteres`)
    if (!(m.regla in REGLAS_ACUERDO)) errores.push(`Materia ${i + 1}: elige cómo se aprueba`)
    if (m.regla !== 'mayoria_asistentes' && (!Number.isInteger(m.pct) || m.pct < 1 || m.pct > 100)) errores.push(`Materia ${i + 1}: el porcentaje va de 1 a 100`)
  })
  return errores
}

// ── Textos ────────────────────────────────────────────────────────────────

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

export function fechaLarga(iso) {
  if (!RE_FECHA.test(iso || '')) return ''
  const [a, m, d] = iso.split('-').map(Number)
  const dia = DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]
  return `${dia} ${d} de ${MESES[m - 1]} de ${a}`
}

// La citación del art. 16, lista para copiar en un correo, una carta o WhatsApp.
export function textoCitacion(a, nombreEdificio) {
  const lineas = [
    `CITACIÓN A ASAMBLEA ${(TIPOS_ASAMBLEA[a.tipo] || '').toUpperCase()} DE COPROPIETARIOS`,
    nombreEdificio,
    '',
    `Por encargo del ${(QUIEN_CITA[a.citada_por] || '').toLowerCase()}, se cita a los copropietarios a asamblea ${(TIPOS_ASAMBLEA[a.tipo] || '').toLowerCase()} el ${fechaLarga(a.fecha)}.`,
    `Primera citación: ${a.hora_primera} h. Segunda citación: ${a.hora_segunda} h.`,
  ]
  if (a.modalidad !== 'remota') lineas.push(`Lugar: ${a.lugar}.`)
  if (a.modalidad !== 'presencial') lineas.push(`Enlace para participar a distancia: ${a.enlace}`)
  lineas.push('', 'Tabla:')
  ;(a.materias || []).forEach((m, i) => lineas.push(`${i + 1}. ${m.texto}`))
  if (a.votacion_remota) {
    lineas.push('', 'Durante la asamblea podrás votar desde tu celular con el código de tu unidad, en la página del edificio (Asambleas).')
  }
  lineas.push('', 'Si no puedes asistir, puedes hacerte representar según el reglamento de copropiedad.')
  return lineas.join('\n')
}

// Lo que se guarda al cerrar: el resultado de cada materia, para el acta y para que el
// residente lo vea después sin que nadie tenga que volver a contar.
export function resumenAlCerrar({ asamblea, votos, pesos }) {
  const presentes = presentesDe(asamblea, votos)
  const constitucion = quorumConstitucion({
    pesos, presentes,
    citacion: asamblea.citacion_usada === 2 ? 2 : 1,
    quorumPrimera: asamblea.quorum_primera,
    quorumSegunda: asamblea.quorum_segunda,
  })
  const resultados = (asamblea.materias || []).map((m) => {
    const r = resultadoMateria({ materia: m, votos, pesos, presentes })
    return { materia_id: m.id, aprobada: constitucion.alcanza && r.aprobada, pct_si: r.pctSi, si: r.si, no: r.no, abstencion: r.abstencion, votantes: r.votantes }
  })
  return { presentes, constitucion, resultados }
}

export const siguienteIdMateria = (materias) => {
  const usados = new Set((materias || []).map((m) => m.id))
  for (let i = 1; i <= MAX_MATERIAS + 50; i++) if (!usados.has(`m${i}`)) return `m${i}`
  return `m${Date.now()}`
}
