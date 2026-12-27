// Gastos comunes: la parte que no depende de Firebase ni de React.
//
// Un "cobro" es lo que se le cobra a UNA unidad por UN período (un mes). Vive en
// gastos_comunes/{codigo}_{periodo}: el id lo hace único por unidad y mes —cargar
// dos veces el mismo mes no duplica nada— y el código es la llave de acceso del
// residente (ver codigoUnidad.js y firestore.rules).
//
// Archivo sin imports a propósito, para poder probarlo con Node a secas.

// Lo que se GUARDA. 'Vencido' no está: un estado guardado se queda viejo en
// cuanto pasa el día de vencimiento, y sin servidor (el proyecto no tiene Cloud
// Functions) nadie lo actualizaría. Se calcula al mostrar — ver estadoVisible().
export const ESTADO_COBRO = Object.freeze({
  PENDIENTE: 'Pendiente',
  EN_REVISION: 'Comprobante enviado',
  PAGADO: 'Pagado',
})

// Lo que se MUESTRA.
export const ESTADO_VISIBLE = Object.freeze({
  POR_PAGAR: 'por_pagar',
  VENCIDO: 'vencido',
  EN_REVISION: 'en_revision',
  PAGADO: 'pagado',
})

// Debe coincidir con firestore.rules (cobroValido): mismo tope de monto.
export const MONTO_MAXIMO = 100_000_000

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

const dos = (n) => String(n).padStart(2, '0')

// ---------- Períodos y fechas ----------
//
// Todo se maneja como texto ISO ('2026-11', '2026-11-10') y se compara como
// texto. No se pasa por Date salvo para saber "hoy": new Date('2026-11-10')
// interpreta la fecha en UTC y en Chile (UTC-3/-4) muestra el 9, que es
// exactamente el tipo de error que hace que un cobro figure vencido un día antes.

export function esPeriodoValido(periodo) {
  return typeof periodo === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)
}

export function esFechaISOValida(fecha) {
  if (typeof fecha !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(fecha)) return false
  // Descarta el 31 de abril y el 30 de febrero: pasan el patrón, no existen.
  const [anio, mes, dia] = fecha.split('-').map(Number)
  return dia <= new Date(Date.UTC(anio, mes, 0)).getUTCDate()
}

// "Hoy" en hora LOCAL, no UTC: a las 22:00 en Chile toISOString() ya devuelve
// mañana, y un cobro que vence hoy aparecería como vencido.
export function hoyISO(hoy = new Date()) {
  return `${hoy.getFullYear()}-${dos(hoy.getMonth() + 1)}-${dos(hoy.getDate())}`
}

export function periodoDe(fecha = new Date()) {
  return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}`
}

export function sumarMeses(periodo, meses) {
  const [anio, mes] = periodo.split('-').map(Number)
  const indice = anio * 12 + (mes - 1) + meses
  return `${Math.floor(indice / 12)}-${dos((indice % 12) + 1)}`
}

// Los períodos que el residente consulta: de MAÑANA hacia atrás. Incluye el mes
// que viene porque la administración suele emitir el gasto común antes de que
// empiece el mes. `desplazamiento` pide la ventana anterior ("ver anteriores").
export function periodosVentana(hoy = new Date(), cantidad = 12, desplazamiento = 0) {
  const primero = sumarMeses(periodoDe(hoy), 1 - desplazamiento * cantidad)
  return Array.from({ length: cantidad }, (_, i) => sumarMeses(primero, -i))
}

export function etiquetaPeriodo(periodo) {
  if (!esPeriodoValido(periodo)) return periodo || ''
  const [anio, mes] = periodo.split('-').map(Number)
  return `${MESES[mes - 1]} ${anio}`
}

// '2026-11-10' → '10-11-2026'
export function formatearFechaISO(fecha) {
  if (!esFechaISOValida(fecha)) return fecha || '—'
  const [anio, mes, dia] = fecha.split('-')
  return `${dia}-${mes}-${anio}`
}

// El día de vencimiento sugerido al generar un mes. Se acota a 28 para que
// exista en todos los meses.
export function vencimientoPorDefecto(periodo, dia = 10) {
  return `${periodo}-${dos(Math.min(Math.max(1, dia), 28))}`
}

// ---------- Montos ----------

// CLP no tiene decimales. Intl agrega el símbolo y el separador de miles en
// el formato chileno ($ 45.000).
const formatoCLP = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0,
})

export function formatearMonto(monto) {
  return Number.isFinite(monto) ? formatoCLP.format(monto) : '—'
}

// Lo que alguien escribe o pega: "45000", "$45.000", "45.000", "45,000".
// Punto y coma se tratan como separador de miles —en CLP nunca son decimales—.
// Devuelve un entero entre 1 y MONTO_MAXIMO, o null si no es un monto válido.
export function leerMonto(texto) {
  if (typeof texto === 'number') {
    return Number.isInteger(texto) && texto > 0 && texto <= MONTO_MAXIMO ? texto : null
  }
  const limpio = String(texto ?? '').replace(/[\s$.,]/g, '')
  if (!/^\d{1,9}$/.test(limpio)) return null
  const monto = Number(limpio)
  return monto > 0 && monto <= MONTO_MAXIMO ? monto : null
}

// ---------- Estado y resumen ----------

export function idCobro(codigo, periodo) {
  return `${codigo}_${periodo}`
}

// El enlace que la administración le manda a cada propietario. Lleva el código
// en la URL para que abrirlo sea un toque, sin tipear 12 símbolos; la página lo
// saca de la barra de direcciones apenas lo lee (ver CuentaResidentePage).
export function enlaceDeCuenta(origen, condominioSlug, codigo) {
  return `${String(origen).replace(/\/+$/, '')}/${condominioSlug}/cuenta?c=${codigo}`
}

export function estadoVisible(cobro, hoy = hoyISO()) {
  if (cobro.estado === ESTADO_COBRO.PAGADO) return ESTADO_VISIBLE.PAGADO
  if (cobro.estado === ESTADO_COBRO.EN_REVISION) return ESTADO_VISIBLE.EN_REVISION
  return cobro.vencimiento && cobro.vencimiento < hoy ? ESTADO_VISIBLE.VENCIDO : ESTADO_VISIBLE.POR_PAGAR
}

// Estado del pago en línea (Mercado Pago o Khipu) de un cobro: 'pendiente' | 'aprobado' | 'rechazado' | null.
// Lo escribe el servidor en cobro.pago_en_linea.estado. Se muestra solo si es coherente con el
// cobro: un cobro reabierto a mano conserva el dato viejo ("aprobado") y no debe leerse como pago
// vigente; y un "pendiente"/"rechazado" ya no importa cuando el cobro quedó Pagado por otro medio.
// Un pago aprobado anterior a este campo (solo proveedor y pago_id) se lee como aprobado.
export const ESTADO_PAGO_EN_LINEA = Object.freeze({
  PENDIENTE: 'pendiente',
  APROBADO: 'aprobado',
  RECHAZADO: 'rechazado',
  // Un reembolso o contracargo reabre el cobro: el pago existió, pero el dinero volvió al vecino.
  DEVUELTO: 'devuelto',
  CONTRACARGO: 'contracargo',
})

export function estadoPagoEnLinea(cobro) {
  const pago = cobro?.pago_en_linea
  if (!pago || typeof pago !== 'object') return null
  const estado = pago.estado ?? (pago.pago_id ? ESTADO_PAGO_EN_LINEA.APROBADO : null)
  if (!Object.values(ESTADO_PAGO_EN_LINEA).includes(estado)) return null
  const pagado = cobro.estado === ESTADO_COBRO.PAGADO
  if (estado === ESTADO_PAGO_EN_LINEA.APROBADO) return pagado ? estado : null
  return pagado ? null : estado
}

// Lo que ve el administrador arriba de la tabla. `porCobrar` incluye lo vencido
// y lo que está en revisión: mientras la administración no confirme el pago, la
// plata no está cobrada.
export function resumenCobros(cobros, hoy = hoyISO()) {
  const resumen = {
    cantidad: cobros.length,
    emitido: 0,
    cobrado: 0,
    porCobrar: 0,
    vencido: 0,
    enRevision: 0,
    cantidadPagados: 0,
    cantidadVencidos: 0,
    cantidadEnRevision: 0,
    porcentajeCobrado: 0,
  }

  for (const cobro of cobros) {
    const monto = Number(cobro.monto) || 0
    resumen.emitido += monto

    const estado = estadoVisible(cobro, hoy)
    if (estado === ESTADO_VISIBLE.PAGADO) {
      resumen.cobrado += monto
      resumen.cantidadPagados++
      continue
    }
    resumen.porCobrar += monto
    if (estado === ESTADO_VISIBLE.VENCIDO) {
      resumen.vencido += monto
      resumen.cantidadVencidos++
    }
    if (estado === ESTADO_VISIBLE.EN_REVISION) {
      resumen.enRevision += monto
      resumen.cantidadEnRevision++
    }
  }

  resumen.porcentajeCobrado = resumen.emitido ? Math.round((resumen.cobrado / resumen.emitido) * 100) : 0
  return resumen
}

// ---------- Carga masiva desde Excel / CSV ----------

function normalizarClave(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[·\-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// El administrador casi siempre tiene los montos por unidad en una planilla
// (cada unidad paga según su alícuota). Pegar esa planilla evita retipear 144
// montos. Formatos aceptados, uno por línea:
//
//   Torre A;101;45000       torre, unidad y monto
//   Torre A · 101;45000     etiqueta completa y monto
//   101;45000               solo la unidad, si el número no se repite entre torres
//
// El separador es `;` o tabulación (lo que entrega Excel); si no hay ninguno se
// prueba con coma. `unidades` es [{ codigo, torre, unidad, etiqueta }].
// Devuelve { montos: { [codigo]: monto }, errores: [{ linea, texto, motivo }] }.
export function parsearMontosCsv(texto, unidades) {
  const montos = {}
  const errores = []

  const porEtiqueta = new Map()
  const porNumero = new Map()
  for (const u of unidades) {
    porEtiqueta.set(normalizarClave(u.etiqueta), u)
    porEtiqueta.set(normalizarClave(`${u.torre} ${u.unidad}`), u)
    const clave = normalizarClave(u.unidad)
    porNumero.set(clave, porNumero.has(clave) ? null : u) // null = ambiguo
  }

  const lineas = String(texto ?? '').split(/\r?\n/)
  let primeraConDatos = true

  lineas.forEach((original, indice) => {
    const linea = original.trim()
    if (!linea) return

    const separador = linea.includes(';') ? ';' : linea.includes('\t') ? '\t' : ','
    const columnas = linea.split(separador).map((c) => c.trim())
    const esPrimera = primeraConDatos
    primeraConDatos = false

    const monto = leerMonto(columnas[columnas.length - 1])
    if (monto === null) {
      // Una primera línea con títulos ("Torre;Unidad;Monto") no es un error.
      if (!esPrimera) errores.push({ linea: indice + 1, texto: linea, motivo: 'El monto no es válido.' })
      return
    }

    let unidad = null
    if (columnas.length >= 3) {
      unidad = porEtiqueta.get(normalizarClave(`${columnas[0]} ${columnas[1]}`))
    } else if (columnas.length === 2) {
      const clave = normalizarClave(columnas[0])
      unidad = porEtiqueta.get(clave) ?? porNumero.get(clave)
      if (unidad === null) {
        errores.push({ linea: indice + 1, texto: linea, motivo: 'Ese número existe en más de una torre: indica la torre.' })
        return
      }
    } else {
      errores.push({ linea: indice + 1, texto: linea, motivo: 'Faltan columnas: unidad y monto.' })
      return
    }

    if (!unidad) {
      errores.push({ linea: indice + 1, texto: linea, motivo: 'No encontré esa unidad en el condominio.' })
      return
    }
    if (montos[unidad.codigo] !== undefined) {
      errores.push({ linea: indice + 1, texto: linea, motivo: `${unidad.etiqueta} aparece repetida.` })
      return
    }
    montos[unidad.codigo] = monto
  })

  return { montos, errores }
}

// ---------- Exportar a planilla ----------

// Excel en configuración chilena separa las columnas con `;` (la coma es el
// separador decimal), así que un CSV con comas se abre todo en una sola columna.
//
// Una celda que empieza con = + - @ se interpreta como FÓRMULA al abrirla en
// Excel. Los textos que acá salen los escribe la administración, pero igual se
// neutraliza: es una línea, y un nombre pegado desde un correo ajeno no debería
// poder ejecutar nada en el computador de quien abre el archivo.
function celdaCsv(valor) {
  let texto = String(valor ?? '')
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`
  return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto
}

export function armarCsv(encabezados, filas) {
  const lineas = [encabezados, ...filas].map((fila) => fila.map(celdaCsv).join(';'))
  // BOM para que Excel en Windows no rompa las tildes y la ñ.
  return '\uFEFF' + lineas.join('\r\n')
}
