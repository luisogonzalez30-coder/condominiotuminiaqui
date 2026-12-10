// Crea el condominio de demostración: uno ficticio con
// torres, espacios comunes, reportes sembrados y el calendario de mantenciones
// de la Ley 21.442 a medio cumplir.
//
// Para qué sirve: es lo que se le muestra a un administrador o a un comité en
// la reunión de venta. El panel vacío no vende nada — el argumento del producto
// es "mira lo que tu comunidad va a ver el primer mes", y eso necesita volumen.
//
// NO se inventan datos sobre ningún condominio real: el nombre en pantalla dice
// "(demostración)" y las unidades son numeración genérica. Si mañana se firma un
// condominio real, se crea EL SUYO; este nunca se reutiliza.
//
// Uso:
//   npm run demo                      (solo informa, NO escribe)
//   npm run demo -- --aplicar         (escribe de verdad, en el proyecto real)
//   npm run demo -- --emulador        (escribe en los emuladores locales; ver abajo)
//
// `--aplicar` requiere serviceAccountKey.json en la raíz del proyecto.
//
// `--emulador` NO necesita credenciales ni toca ningún proyecto real: escribe en
// los emuladores de Firestore (127.0.0.1:8080) y Auth (127.0.0.1:9099), y además
// crea tres usuarios de prueba para poder entrar a los paneles. Se levantan con:
//   npx firebase emulators:start --only auth,firestore --project demo-condominio
// Los usuarios solo se crean en este modo, a propósito: sembrar contraseñas
// conocidas en un proyecto real sería abrir una puerta con la llave puesta.

import { readFileSync } from 'fs'
import admin from 'firebase-admin'

const EMULADOR = process.argv.includes('--emulador')
const APLICAR = process.argv.includes('--aplicar') || EMULADOR

// La credencial se carga SOLO al escribir de verdad. Así la simulación corre en
// cualquier máquina (y en CI) sin tener serviceAccountKey.json, que es
// justamente lo que uno quiere revisar antes de tocar la base.
let db = null
function conectar() {
  if (EMULADOR) {
    // Estas variables son las que firebase-admin mira para NO ir a producción.
    process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080'
    process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099'
    admin.initializeApp({ projectId: 'demo-condominio' })
  } else {
    const credencial = JSON.parse(readFileSync('./serviceAccountKey.json', 'utf-8'))
    admin.initializeApp({ credential: admin.credential.cert(credencial) })
  }
  db = admin.firestore()
}

// Solo en modo emulador. Un usuario por rol, todos con la misma contraseña de
// prueba. El comité va SIN área, como es un comité de verdad: así el demo
// también sirve para ver qué le pasa a ese rol (ver docs/ARQUITECTURA.md).
const USUARIOS_DE_PRUEBA = [
  { correo: 'admin@demo.cl', nombre: 'Administrador Demo', rol: 'ADMINISTRADOR', area: 'todos' },
  { correo: 'comite@demo.cl', nombre: 'Comité Demo', rol: 'COMITE', area: undefined },
  { correo: 'conserje@demo.cl', nombre: 'Conserje Demo', rol: 'CONSERJERIA', area: 'todos' },
]
const CONTRASENA_DE_PRUEBA = 'demo1234'

async function crearUsuariosDePrueba() {
  for (const u of USUARIOS_DE_PRUEBA) {
    const cuenta = await admin.auth().createUser({ email: u.correo, password: CONTRASENA_DE_PRUEBA })
    await db.collection('usuarios_condominio').doc(cuenta.uid).set({
      nombre: u.nombre,
      correo: u.correo,
      rol: u.rol,
      ...(u.area ? { area: u.area } : {}),
      telefono: '',
      condominio_id: ID,
      fecha_creacion: admin.firestore.FieldValue.serverTimestamp(),
    })
    console.log(`  ✓ ${u.rol.padEnd(12)} ${u.correo} / ${CONTRASENA_DE_PRUEBA}`)
  }
}

const ID = 'demo'

// Parque Los Almendros: 3 torres de 12 pisos × 4 areas = 144 unidades.
// Es el tamaño que mejor representa al cliente objetivo (ver el estudio de
// mercado): grande como para necesitar software, chico como para que hoy lo
// lleven en WhatsApp y Excel.
const CONFIGURACION = {
  nombre: 'Condominio Parque Los Almendros (demostración)',
  color_primario: '#0f766e',
  color_primario_oscuro: '#115e59',
  torres: [
    { nombre: 'Torre A', pisos: 12, unidades_por_piso: 4 },
    { nombre: 'Torre B', pisos: 12, unidades_por_piso: 4 },
    { nombre: 'Torre C', pisos: 12, unidades_por_piso: 4 },
  ],
  espacios_comunes: [
    'Hall de acceso',
    'Ascensor Torre A',
    'Ascensor Torre B',
    'Ascensor Torre C',
    'Estacionamientos subterráneo',
    'Sala de basura',
    'Piscina',
    'Quincho',
    'Sala multiuso',
    'Gimnasio',
    'Juegos infantiles',
    'Jardines',
    'Sala de bombas',
    'Conserjería',
  ],
  // Qué instalaciones tiene: decide qué obligaciones de la Ley 21.442 aplican
  // (ver src/utils/mantenciones.js).
  instalaciones: {
    tiene_ascensores: true,
    tiene_gas_comun: true,
    tiene_piscina: true,
    tiene_grupo_electrogeno: false,
  },
  // Los equipos que atienden: turnos de conserjería y el maestro de mantención.
  equipos: ['Conserjería turno día', 'Conserjería turno noche', 'Maestro de mantención'],
}

// Registros de mantención: a propósito con tres vencidas y varias sin cargar.
// Un demo donde todo está al día no muestra para qué sirve el módulo — el
// panel tiene que abrir en rojo, porque así abre la realidad de casi cualquier
// condominio el día que instala el sistema.
function mesesAtras(meses) {
  const f = new Date()
  f.setMonth(f.getMonth() - meses)
  return f.toISOString().slice(0, 10)
}

const MANTENCIONES = {
  certificacion_ascensores: { ultima_fecha: mesesAtras(14), proveedor: 'Ascensores Andes Ltda.' },
  mantencion_ascensores: { ultima_fecha: mesesAtras(1), proveedor: 'Ascensores Andes Ltda.' },
  extintores: { ultima_fecha: mesesAtras(13), proveedor: 'Extintores del Sur' },
  red_humeda: { ultima_fecha: mesesAtras(4), proveedor: 'Extintores del Sur' },
  instalacion_gas: { ultima_fecha: mesesAtras(26), proveedor: 'Gasfitería Certificada SpA' },
  estanques_agua: { ultima_fecha: mesesAtras(5), proveedor: 'Sanitiza Chile' },
  rendicion_cuentas: { ultima_fecha: mesesAtras(1), proveedor: 'Administración' },
}

// Reportes sembrados. Cada uno declara su categoría, dónde ocurre y hace
// cuántos días entró — así el panel abre con casos en los tres estados y con
// SLA vencidos de verdad, no simulados.
const REPORTES = [
  ['Ascensor_detenido', 'comun', 'Ascensor Torre B', 0, 'Pendiente', 12],
  ['Filtracion_desde_residente', 'unidad', ['Torre A', '802'], 1, 'En Proceso', 1],
  ['Luminaria_comun', 'comun', 'Estacionamientos subterráneo', 2, 'Pendiente', 3],
  ['Sala_basura', 'comun', 'Sala de basura', 2, 'En Proceso', 5],
  ['Ruidos_molestos', 'unidad', ['Torre C', '1104'], 3, 'Pendiente', 1],
  ['Porton_vehicular', 'comun', 'Estacionamientos subterráneo', 4, 'Resuelto', 8],
  ['Plaga', 'comun', 'Jardines', 5, 'Pendiente', 6],
  ['Extintor', 'comun', 'Hall de acceso', 6, 'Pendiente', 1],
  ['Piscina', 'comun', 'Piscina', 7, 'En Proceso', 9],
  ['Estacionamiento_ocupado', 'unidad', ['Torre B', '305'], 8, 'Resuelto', 1],
  ['Citofono', 'unidad', ['Torre A', '1201'], 9, 'Resuelto', 1],
  ['Juegos_infantiles', 'comun', 'Juegos infantiles', 11, 'En Proceso', 4],
  ['Mascota_suelta', 'comun', 'Jardines', 12, 'Resuelto', 2],
  ['Grieta_estructural', 'comun', 'Estacionamientos subterráneo', 14, 'En Proceso', 3],
  ['Consulta_gasto_comun', 'unidad', ['Torre C', '204'], 15, 'Resuelto', 1],
  ['Corte_luz_comun', 'comun', 'Hall de acceso', 18, 'Resuelto', 22],
  ['Bomba_agua', 'comun', 'Sala de bombas', 21, 'Resuelto', 15],
  ['Vandalismo', 'comun', 'Quincho', 24, 'Resuelto', 2],
]

// El triage y la derivación se replican acá en vez de importarse desde
// src/utils/categorias.js: ese módulo es del frontend (Vite) y este script corre
// con Node crudo contra el Admin SDK. Si cambias el catálogo allá, vuelve a
// correr este script — si una categoría ya no existe, avisa y se cae en vez de
// sembrar datos que la app no sabe mostrar.
const { CATEGORIAS, AREA_POR_CATEGORIA, GRAVEDAD_POR_CATEGORIA } =
  await import('../src/utils/categorias.js')

const COLOR_POR_GRAVEDAD = { Alta: '#d03b3b', Media: '#fab219', Baja: '#0ca30c' }

// Gastos comunes. Lógica pura sin imports, así que Node la carga directo (a
// diferencia de unidades.js, que importa sin extensión y por eso no se puede
// traer acá: la numeración de las unidades se replica en unidadesDelDemo()).
const { generarCodigo } = await import('../src/utils/codigoUnidad.js')
const { periodoDe, sumarMeses, vencimientoPorDefecto, idCobro } = await import('../src/utils/gastosComunes.js')

// Las unidades de cada torre, con la misma numeración que utils/unidades.js:
// piso 1 → 101, 102, 103, 104.
function unidadesDelDemo() {
  const lista = []
  for (const torre of CONFIGURACION.torres) {
    for (let piso = 1; piso <= torre.pisos; piso++) {
      for (let n = 1; n <= torre.unidades_por_piso; n++) {
        lista.push({ torre: torre.nombre, unidad: `${piso}${String(n).padStart(2, '0')}`, piso, n })
      }
    }
  }
  return lista
}

// Aleatorio con semilla: cada corrida del demo da la MISMA morosidad. Un demo
// que cambia de números entre reuniones no se puede ensayar.
function aleatorioConSemilla(semilla) {
  let a = semilla >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const BASE_POR_TORRE = { 'Torre A': 42000, 'Torre B': 46500, 'Torre C': 51000 }

function numeroTicket(fecha, indice) {
  const y = fecha.getFullYear()
  const m = String(fecha.getMonth() + 1).padStart(2, '0')
  const d = String(fecha.getDate()).padStart(2, '0')
  return `INC-${y}${m}${d}-D${String(indice).padStart(3, '0')}`
}

// Códigos de acceso para las 144 unidades y tres meses de cobros: dos ya cerrados
// y el actual a medio cobrar. A propósito con morosidad, comprobantes por revisar
// y vencidos de verdad: un demo donde todo está pagado no muestra para qué sirve.
async function sembrarGastosComunes() {
  const existentes = await db.collection('cuentas_unidad').where('condominio_id', '==', ID).limit(1).get()
  if (!existentes.empty) {
    console.log('= gastos comunes: el demo ya tiene unidades con código, no se vuelven a crear')
    return null
  }

  const aleatorio = aleatorioConSemilla(20261)
  const ahora = admin.firestore.Timestamp.now()
  const periodoActual = periodoDe()
  const periodos = [sumarMeses(periodoActual, -2), sumarMeses(periodoActual, -1), periodoActual]
  const unidades = unidadesDelDemo().map((u) => ({
    ...u,
    codigo: generarCodigo(),
    etiqueta: `${u.torre} · ${u.unidad}`,
    // Cada unidad paga según su alícuota: la base de su torre más un ajuste por ubicación.
    monto: BASE_POR_TORRE[u.torre] + (u.n - 1) * 2500 + Math.floor(u.piso / 4) * 500,
  }))

  for (let i = 0; i < unidades.length; i += 400) {
    const lote = db.batch()
    for (const u of unidades.slice(i, i + 400)) {
      lote.set(db.collection('cuentas_unidad').doc(u.codigo), {
        condominio_id: ID,
        torre: u.torre,
        unidad: u.unidad,
        etiqueta: u.etiqueta,
        activa: true,
        creada_en: ahora,
        creada_por: 'seed-demo',
      })
    }
    await lote.commit()
  }
  console.log(`✓ ${unidades.length} unidades con código de acceso`)

  const cobros = []
  for (const u of unidades) {
    // Unos pocos hogares morosos de verdad (no pagan nunca) y otros que se atrasan.
    const moroso = aleatorio() < 0.07
    for (const periodo of periodos) {
      const actual = periodo === periodoActual
      const vencimiento = vencimientoPorDefecto(periodo)
      const sorteo = aleatorio()
      const base = {
        condominio_id: ID,
        codigo_unidad: u.codigo,
        periodo,
        unidad_etiqueta: u.etiqueta,
        concepto: 'Gasto común',
        monto: u.monto,
        vencimiento,
        link_pago: 'https://example.com/pagar',
        instrucciones_pago:
          'Transferencia a Condominio Parque Los Almendros (demostración)\nCuenta de ejemplo 0000-0000-00\nIndica tu unidad en el comentario.',
        fecha_creacion: ahora,
        creado_por: 'seed-demo',
      }

      let estado
      if (moroso) estado = actual && sorteo < 0.3 ? 'Comprobante enviado' : 'Pendiente'
      else if (!actual) estado = sorteo < 0.9 ? 'Pagado' : 'Pendiente'
      else estado = sorteo < 0.5 ? 'Pagado' : sorteo < 0.62 ? 'Comprobante enviado' : 'Pendiente'

      const cobro = { ...base, estado }
      if (estado === 'Pagado') cobro.pagado_el = `${periodo}-${String(3 + Math.floor(aleatorio() * 7)).padStart(2, '0')}`
      if (estado === 'Comprobante enviado') {
        // sample.jpg es la imagen pública de la cuenta "demo" de Cloudinary: es una
        // foto real que carga, así que el panel muestra algo en el comprobante.
        cobro.comprobante_url = 'https://res.cloudinary.com/demo/image/upload/sample.jpg'
        cobro.comprobante_fecha = ahora
      }
      cobros.push({ id: idCobro(u.codigo, periodo), datos: cobro })
    }
  }

  for (let i = 0; i < cobros.length; i += 400) {
    const lote = db.batch()
    for (const c of cobros.slice(i, i + 400)) lote.set(db.collection('gastos_comunes').doc(c.id), c.datos)
    await lote.commit()
  }

  const por = (estado) => cobros.filter((c) => c.datos.estado === estado && c.datos.periodo === periodoActual).length
  console.log(`✓ ${cobros.length} cobros (${periodos.join(', ')}); este mes: ${por('Pagado')} pagados, ${por('Comprobante enviado')} en revisión, ${por('Pendiente')} pendientes`)

  // Tres códigos de muestra para abrir la cuenta del residente. Se imprimen una
  // vez: después solo están en la pantalla de Unidades del administrador.
  return { ejemplos: [unidades[0], unidades[60], unidades[143]] }
}

async function main() {
  console.log(APLICAR ? '=== APLICANDO ===' : '=== SIMULACIÓN (usa --aplicar para escribir) ===')
  console.log(`Condominio: ${ID} — ${CONFIGURACION.nombre}`)

  const totalUnidades = CONFIGURACION.torres.reduce((n, t) => n + t.pisos * t.unidades_por_piso, 0)
  console.log(`${CONFIGURACION.torres.length} torres, ${totalUnidades} unidades, ${CONFIGURACION.espacios_comunes.length} espacios comunes`)

  const desconocidas = REPORTES.filter(([cat]) => !CATEGORIAS.some((c) => c.valor === cat))
  if (desconocidas.length) {
    console.error('Categorías que ya no existen en el catálogo:', desconocidas.map((r) => r[0]))
    process.exit(1)
  }

  console.log(`${REPORTES.length} reportes a sembrar, ${Object.keys(MANTENCIONES).length} mantenciones con registro`)
  console.log(`${totalUnidades} unidades con código de acceso y ${totalUnidades * 3} cobros de gastos comunes (3 meses)`)

  if (!APLICAR) {
    console.log('\nNada escrito. Repite con --aplicar.')
    return
  }

  conectar()

  await db.collection('condominios').doc(ID).set(CONFIGURACION, { merge: true })
  console.log('✓ condominio creado')

  const loteMantenciones = db.batch()
  for (const [id, registro] of Object.entries(MANTENCIONES)) {
    loteMantenciones.set(db.collection('condominios').doc(ID).collection('mantenciones').doc(id), registro)
  }
  await loteMantenciones.commit()
  console.log('✓ mantenciones cargadas')

  let n = 0
  for (const [categoria, tipo, lugar, diasAtras, estado, upvotes] of REPORTES) {
    n++
    const fecha = new Date()
    fecha.setDate(fecha.getDate() - diasAtras)

    const gravedad = GRAVEDAD_POR_CATEGORIA[categoria] || 'Media'
    const ubicacion =
      tipo === 'comun'
        ? { tipo: 'espacio_comun', espacio_comun: lugar, etiqueta: lugar }
        : { tipo: 'unidad', torre: lugar[0], unidad: lugar[1], etiqueta: `${lugar[0]} · ${lugar[1]}` }

    const ticket = numeroTicket(fecha, n)
    const solicitudRef = db.collection('solicitudes').doc()

    const lote = db.batch()
    lote.set(solicitudRef, {
      categoria,
      ubicacion,
      direccion_texto: '',
      detalles_adicionales: 'Reporte de demostración.',
      numero_ticket: ticket,
      condominio_id: ID,
      nivel_gravedad: gravedad,
      color_pin: COLOR_POR_GRAVEDAD[gravedad],
      area: AREA_POR_CATEGORIA[categoria] || 'Administración',
      // Sin nombre, sin teléfono y sin RUT: el demo nunca lleva datos de
      // personas, ni inventados (se confunden con reales al mostrarlo).
      nombre_residente: '',
      contacto_residente: '',
      es_anonimo: true,
      fotos_antes_urls: [],
      foto_despues_url: '',
      estado,
      equipo_asignado: estado === 'Pendiente' ? '' : CONFIGURACION.equipos[n % CONFIGURACION.equipos.length],
      upvotes,
      usuarios_afectados: [],
      presupuesto_estimado: null,
      gasto_real: null,
      calificacion_residente: estado === 'Resuelto' ? 4 + (n % 2) : null,
      notificado_whatsapp_creacion: true,
      notificado_whatsapp_asignacion: false,
      notificado_whatsapp: estado === 'Resuelto',
      alertado_administracion: false,
      dispositivo_id: `demo-condominio-${n}`,
      fecha_creacion: admin.firestore.Timestamp.fromDate(fecha),
      fecha_asignacion: estado === 'Pendiente' ? null : admin.firestore.Timestamp.fromDate(fecha),
      fecha_cierre: estado === 'Resuelto' ? admin.firestore.Timestamp.fromDate(new Date()) : null,
    })

    lote.set(db.collection('tickets_condominio').doc(ticket), {
      solicitud_id: solicitudRef.id,
      condominio_id: ID,
      categoria,
      nivel_gravedad: gravedad,
      direccion_texto: '',
      // Solo el espacio común es público; la unidad nunca sale de la solicitud.
      ...(tipo === 'comun' ? { ubicacion_publica: lugar } : {}),
      upvotes,
      estado,
      foto_url: '',
      calificacion_residente: estado === 'Resuelto' ? 4 + (n % 2) : null,
      fecha_creacion: admin.firestore.Timestamp.fromDate(fecha),
    })

    await lote.commit()
  }

  console.log(`✓ ${REPORTES.length} reportes sembrados`)

  const gastos = await sembrarGastosComunes()
  if (gastos) {
    const origen = EMULADOR ? 'http://localhost:5173' : 'https://condominioaqui-7be45.web.app'
    console.log('\nCuentas de muestra (el código solo se muestra ahora; después, en Gastos comunes → Unidades):')
    for (const u of gastos.ejemplos) console.log(`  ${u.etiqueta.padEnd(16)} ${origen}/${ID}/cuenta?c=${u.codigo}`)
  }
  if (EMULADOR) {
    console.log('\nUsuarios de prueba (solo existen en el emulador):')
    await crearUsuariosDePrueba()
  }

  console.log(`\nListo. Abre: ${EMULADOR ? "http://localhost:5173" : "https://condominioaqui-7be45.web.app"}/${ID}`)
  if (!EMULADOR) console.log('Falta el ADMINISTRADOR del demo: créalo con `npm run alta` o a mano en la consola de Firebase.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
