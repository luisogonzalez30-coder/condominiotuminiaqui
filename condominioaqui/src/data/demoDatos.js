import { hoyISO, idCobro, periodoDe, sumarMeses, vencimientoPorDefecto } from '../utils/gastosComunes.js'

// Datos FICTICIOS del recorrido "Ver por dentro". Se generan en memoria cada vez
// que se abre (o se reinicia) la demo; no se leen ni se escriben en ninguna base.
// Son deterministas: dos personas que abren la demo el mismo día ven lo mismo.

// `instalaciones` decide qué obligaciones de la Ley 21.442 aplican (ver utils/mantenciones.js):
// con ascensores, para que la demo muestre el caso más común en un edificio.
export const CONDOMINIO_DEMO = { id: 'parque-demo', nombre: 'Condominio Parque Demo', instalaciones: { tiene_ascensores: true } }
export const UNIDAD_RESIDENTE_DEMO = 'Torre A · 101'

const TORRES = ['Torre A', 'Torre B']
const POR_TORRE = 12
const MONTOS = [38000, 41500, 45000, 52000, 58500]

// Congruencial lineal: lo justo para variar montos y estados sin depender de Math.random.
function generador(semilla) {
  let s = semilla
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

export function crearDatosDemo(hoy = new Date()) {
  const azar = generador(20260901)
  const actual = periodoDe(hoy)
  const periodos = [sumarMeses(actual, -2), sumarMeses(actual, -1), actual]
  const unidades = []
  const cobros = []

  for (const torre of TORRES) {
    for (let n = 1; n <= POR_TORRE; n += 1) {
      const numero = `${Math.ceil(n / 4)}0${((n - 1) % 4) + 1}`
      const etiqueta = `${torre} · ${numero}`
      const codigo = `DEMO${torre.slice(-1)}${numero.padStart(3, '0')}`.padEnd(12, 'X').slice(0, 12)
      unidades.push({ codigo, etiqueta })
      const monto = MONTOS[Math.floor(azar() * MONTOS.length)]

      for (const periodo of periodos) {
        const reciente = periodo === actual
        const r = azar()
        // Meses pasados: casi todo pagado, algo de morosidad. Mes actual: mezcla
        // de todos los estados, para que el panel tenga qué mostrar.
        let estado = 'Pendiente'
        if (!reciente && etiqueta === UNIDAD_RESIDENTE_DEMO) estado = 'Pagado' // el residente de la demo no arrastra deuda
        else if (!reciente) estado = r < 0.88 ? 'Pagado' : 'Pendiente'
        else if (r < 0.45) estado = 'Pagado'
        else if (r < 0.58) estado = 'Comprobante enviado'

        // En la demo nada del mes en curso aparece "Vencido": con vencimiento el día 10, entrar
        // a mostrarla el 11 abría con rojo y daba mala primera impresión. El cobro del mes vence
        // siempre una semana después de hoy.
        const vencimiento = reciente ? hoyISO(new Date(hoy.getTime() + 7 * 86400000)) : vencimientoPorDefecto(periodo)
        const c = {
          id: idCobro(codigo, periodo),
          condominio_id: CONDOMINIO_DEMO.id,
          codigo_unidad: codigo,
          periodo,
          unidad_etiqueta: etiqueta,
          concepto: 'Gasto común',
          monto,
          vencimiento,
          estado,
          link_pago: 'https://pago.ejemplo.cl/demo',
          instrucciones_pago: 'Transferencia a la cuenta del condominio (datos ficticios de la demo).\nIndica tu torre y número de departamento.',
        }
        if (estado === 'Pagado') c.pagado_el = vencimiento
        if (estado === 'Comprobante enviado') c.comprobante_url = 'demo://comprobante'
        cobros.push(c)
      }
    }
  }

  // Garantiza comprobantes por revisar desde el inicio: con el azar solo, a veces no sale
  // ninguno y el panel de administración se ve vacío antes de que el visitante suba el suyo.
  cobros
    .filter((c) => c.periodo === actual && c.estado === 'Pendiente' && c.unidad_etiqueta !== UNIDAD_RESIDENTE_DEMO)
    .filter((_, i) => i % 4 === 1)
    .slice(0, 4)
    .forEach((c) => {
      c.estado = 'Comprobante enviado'
      c.comprobante_url = 'demo://comprobante'
    })

  // La unidad que "es" el residente de la demo siempre parte con el mes actual
  // por pagar: es el cobro sobre el que se hace el recorrido.
  const propio = cobros.find((c) => c.unidad_etiqueta === UNIDAD_RESIDENTE_DEMO && c.periodo === actual)
  propio.estado = 'Pendiente'
  delete propio.pagado_el
  delete propio.comprobante_url
  return { unidades, cobros, periodoActual: actual }
}

// ---------- Reportes de la demo ----------

// Lugares y categorías entre los que elige el residente en la demo. Son pocos a propósito:
// el formulario real tiene 84 categorías; acá basta con mostrar que reportar toma segundos.
export const LUGARES_DEMO = [UNIDAD_RESIDENTE_DEMO, 'Ascensor · Torre A', 'Hall de acceso', 'Estacionamientos', 'Quincho']
export const CATEGORIAS_DEMO = ['Filtracion_desde_residente', 'Luminaria_comun', 'Ascensor_detenido', 'Ruidos_molestos']

// Folio de 6 dígitos con el mismo formato que el real ("482 173").
export function folioDemo(n) {
  const numero = String(100000 + ((n * 7919 + 271828) % 900000))
  return `${numero.slice(0, 3)} ${numero.slice(3)}`
}

function haceDias(hoy, dias) {
  return new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - dias, 12)
}

// Reportes ya existentes al abrir la demo: una mezcla de estados para que el panel tenga
// trabajo, y uno resuelto del propio residente para que su vista no parta vacía.
export function crearReportesDemo(hoy = new Date()) {
  const base = [
    { categoria: 'Ascensor_detenido', lugar: 'Ascensor · Torre B', estado: 'En Proceso', gravedad: 'Alta', dias: 1, equipo: 'Proveedor Externo' },
    { categoria: 'Filtracion_subterraneo', lugar: 'Estacionamientos', estado: 'Pendiente', gravedad: 'Media', dias: 2 },
    { categoria: 'Luminaria_comun', lugar: 'Hall de acceso', estado: 'Pendiente', gravedad: 'Media', dias: 3 },
    { categoria: 'Ruidos_molestos', lugar: 'Quincho', estado: 'Resuelto', gravedad: 'Media', dias: 6, equipo: 'Conserjería' },
    { categoria: 'Luminaria_comun', lugar: 'Estacionamientos', estado: 'Resuelto', gravedad: 'Media', dias: 12, equipo: 'Mantención y Obras', propio: true },
  ]
  return base.map((r, i) => ({
    id: `demo-reporte-${i + 1}`,
    folio: folioDemo(i + 1),
    categoria: r.categoria,
    lugar: r.lugar,
    estado: r.estado,
    gravedad: r.gravedad,
    equipo: r.equipo || null,
    fecha: hoyISO(haceDias(hoy, r.dias)),
    propio: Boolean(r.propio),
  }))
}

// ---------- Ley 21.442 en la demo ----------

// Registros de mantención relativos a HOY, para que la demo muestre siempre los cuatro
// estados del semáforo sin importar la fecha en que se abra: una vencida, varias por vencer,
// la mayoría al día y una sin registro (el plan de emergencia, que no se carga a propósito).
export function crearRegistrosMantencionDemo(hoy = new Date()) {
  const fecha = (meses, dias = 0) =>
    hoyISO(new Date(hoy.getFullYear(), hoy.getMonth() - meses, hoy.getDate() - dias, 12))
  const conProveedor = (ultima_fecha, proveedor) => ({ ultima_fecha, proveedor, documento_url: 'demo://respaldo' })
  return {
    certificacion_ascensores: conProveedor(fecha(12, 20), 'Certificadora Andes (ficticia)'),
    mantencion_ascensores: conProveedor(fecha(0, 12), 'Ascensores del Sur (ficticia)'),
    extintores: conProveedor(fecha(11), 'Extintores Maule (ficticia)'),
    red_humeda: conProveedor(fecha(3), 'Hidráulica Central (ficticia)'),
    deteccion_incendio: conProveedor(fecha(4), 'Seguridad Integral (ficticia)'),
    instalacion_electrica: conProveedor(fecha(5), 'Electro Norte (ficticia)'),
    estanques_agua: conProveedor(fecha(2), 'Aguas Limpias (ficticia)'),
    bombas_agua: conProveedor(fecha(1), 'Bombas y Presión (ficticia)'),
    fumigacion: conProveedor(fecha(2), 'Control de Plagas Sur (ficticia)'),
    rendicion_cuentas: { ultima_fecha: fecha(0, 5), proveedor: 'Administración', documento_url: 'demo://respaldo' },
  }
}
