// Da de alta un condominio REAL con su primer Administrador.
//
// Es la única forma de incorporar un cliente: las reglas de Firestore impiden
// que un cliente cree `condominios/*`, y el primer ADMINISTRADOR no puede
// crearlo nadie desde la app (un Administrador solo crea Comité y Conserjería).
//
// Uso (simulación por defecto: NO escribe nada):
//   npm run alta -- --id los-alerces --nombre "Condominio Los Alerces" \
//     --torres "Torre A:12x4,Torre B:12x4" \
//     --admin-correo admin@losalerces.cl --admin-nombre "Pamela Soto"
//   ... --aplicar              escribe en el proyecto real (serviceAccountKey.json)
//   ... --emulador             escribe en los emuladores locales, sin credenciales
//
// Opcionales:
//   --espacios "Hall de acceso,Piscina,Quincho"   (por defecto, una lista genérica)
//   --instalaciones ascensores,gas,piscina,electrogeno
//   --equipos "Conserjería turno día,Maestro de mantención"
//   --color "#0f766e"
//   --direccion "Av. Providencia 1234" --comuna Providencia   (se muestran en el panel; la comuna da el clima)
//
// Contraseña: el script NO fija ninguna. Crea la cuenta con una clave aleatoria
// que nadie conoce y entrega un ENLACE para que el administrador elija la suya.
// Así no hay contraseñas iniciales circulando por correo o WhatsApp.
// Si el correo ya tiene cuenta en Auth, se reutiliza (y se avisa).

import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import admin from 'firebase-admin'

const EMULADOR = process.argv.includes('--emulador')
const APLICAR = process.argv.includes('--aplicar') || EMULADOR

function arg(nombre) {
  const i = process.argv.indexOf(`--${nombre}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
function lista(texto) {
  return (texto || '').split(',').map((t) => t.trim()).filter(Boolean)
}
function salir(mensaje) {
  console.error(`\n✖ ${mensaje}\n`)
  process.exit(1)
}

// Rutas de la app que un id de condominio taparía: /login, /panel, etc.
const RESERVADOS = ['login', 'panel', 'conserjeria', 'estado', 'demo', 'admin', 'api', 'assets']

const id = arg('id')
const nombre = arg('nombre')
const correoAdmin = arg('admin-correo')?.toLowerCase()
const nombreAdmin = arg('admin-nombre')

if (!id || !nombre || !correoAdmin || !nombreAdmin) {
  salir('Faltan datos. Obligatorios: --id, --nombre, --admin-correo, --admin-nombre (ver el encabezado del script).')
}
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || id.length < 3 || id.length > 40) {
  salir('--id debe ser un slug en minúsculas, números y guiones (3–40), p. ej. "los-alerces".')
}
if (RESERVADOS.includes(id)) salir(`--id "${id}" está reservado por la app. Elige otro.`)
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correoAdmin)) salir('--admin-correo no parece un correo válido.')

// "Torre A:12x4" → { nombre, pisos, unidades_por_piso }
const torres = lista(arg('torres')).map((t) => {
  const m = t.match(/^(.+):(\d{1,2})x(\d{1,2})$/)
  if (!m) salir(`Torre mal escrita: "${t}". Formato: "Torre A:12x4" (pisos x unidades por piso).`)
  return { nombre: m[1].trim(), pisos: Number(m[2]), unidades_por_piso: Number(m[3]) }
})
if (torres.length === 0) salir('Falta --torres. Ejemplo: --torres "Torre A:12x4,Torre B:12x4"')

const espacios = lista(arg('espacios'))
const instalaciones = lista(arg('instalaciones'))
const direccion = (arg('direccion') || '').trim()
const comuna = (arg('comuna') || '').trim()
const color = arg('color') || '#0f766e'
if (!/^#[0-9a-fA-F]{6}$/.test(color)) salir('--color debe ser hex de 6 dígitos, p. ej. "#0f766e".')

const CONFIGURACION = {
  nombre,
  ...(direccion ? { direccion } : {}),
  ...(comuna ? { comuna } : {}),
  color_primario: color,
  color_primario_oscuro: color,
  torres,
  espacios_comunes: espacios.length
    ? espacios
    : ['Hall de acceso', 'Estacionamientos', 'Sala de basura', 'Sala multiuso', 'Jardines', 'Conserjería'],
  instalaciones: {
    tiene_ascensores: instalaciones.includes('ascensores'),
    tiene_gas_comun: instalaciones.includes('gas'),
    tiene_piscina: instalaciones.includes('piscina'),
    tiene_grupo_electrogeno: instalaciones.includes('electrogeno'),
  },
  equipos: lista(arg('equipos')).length
    ? lista(arg('equipos'))
    : ['Conserjería turno día', 'Conserjería turno noche', 'Maestro de mantención'],
}

console.log(APLICAR ? '=== APLICANDO ===' : '=== SIMULACIÓN (usa --aplicar para escribir) ===')
console.log(`Condominio : ${nombre}  (id: ${id})`)
console.log(`Link       : /${id}`)
if (direccion || comuna) console.log(`Ubicación  : ${[direccion, comuna].filter(Boolean).join(', ')}`)
console.log(`Torres     : ${torres.map((t) => `${t.nombre} ${t.pisos}x${t.unidades_por_piso}`).join(', ')}`)
console.log(`Espacios   : ${CONFIGURACION.espacios_comunes.length}`)
console.log(`Instalac.  : ${instalaciones.join(', ') || '(ninguna)'}`)
console.log(`Admin      : ${nombreAdmin} <${correoAdmin}>`)

if (!APLICAR) {
  console.log('\nNada escrito. Repite con --aplicar.')
  process.exit(0)
}

if (EMULADOR) {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080'
  process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099'
  admin.initializeApp({ projectId: 'demo-condominio' })
} else {
  let credencial
  try {
    credencial = JSON.parse(readFileSync('./serviceAccountKey.json', 'utf-8'))
  } catch {
    salir('No se pudo leer ./serviceAccountKey.json (Firebase > Configuración > Cuentas de servicio). No lo subas al repositorio.')
  }
  admin.initializeApp({ credential: admin.credential.cert(credencial) })
  console.log(`Proyecto   : ${credencial.project_id}`)
  if (credencial.project_id !== 'condominioaqui-7be45') {
    salir(`La credencial es del proyecto "${credencial.project_id}", no de condominioaqui-7be45. No se escribió nada.`)
  }
}

const db = admin.firestore()
const refCondominio = db.collection('condominios').doc(id)

// Nunca pisar un condominio existente: sobrescribir sus torres o instalaciones
// cambiaría las obligaciones de la Ley 21.442 que ya tiene registradas.
if ((await refCondominio.get()).exists) salir(`Ya existe un condominio con id "${id}". No se tocó nada.`)

let cuenta
let cuentaNueva = false
try {
  cuenta = await admin.auth().getUserByEmail(correoAdmin)
  console.log(`! El correo ya tenía cuenta (${cuenta.uid}); se reutiliza.`)
} catch (e) {
  if (e.code !== 'auth/user-not-found') throw e
  cuenta = await admin.auth().createUser({
    email: correoAdmin,
    password: randomBytes(24).toString('base64url'),
    displayName: nombreAdmin,
  })
  cuentaNueva = true
}

// Si el correo ya es administrador de otro edificio, este se SUMA a su lista (un administrador puede
// tener varios; ver `condominios_ids` en firestore.rules). Cualquier otro rol no se toca: no se
// convierte a un Comité o Conserje en administrador por correo.
const refPerfil = db.collection('usuarios_condominio').doc(cuenta.uid)
const perfilPrevio = await refPerfil.get()
if (perfilPrevio.exists && perfilPrevio.data().rol !== 'ADMINISTRADOR') {
  salir(`Ese correo ya existe con el rol ${perfilPrevio.data().rol} en "${perfilPrevio.data().condominio_id}". Usa otro correo.`)
}

const lote = db.batch()
lote.set(refCondominio, { ...CONFIGURACION, fecha_creacion: admin.firestore.FieldValue.serverTimestamp() })
if (perfilPrevio.exists) {
  const previo = perfilPrevio.data()
  const lista = [...new Set([previo.condominio_id, ...(Array.isArray(previo.condominios_ids) ? previo.condominios_ids : []), id])]
  lote.update(refPerfil, { condominios_ids: lista })
  console.log(`! ${correoAdmin} ya administraba ${lista.length - 1} edificio(s); este se suma a su lista.`)
} else {
  lote.set(refPerfil, {
    nombre: nombreAdmin,
    correo: correoAdmin,
    rol: 'ADMINISTRADOR',
    area: 'todos',
    telefono: '',
    condominio_id: id,
    fecha_creacion: admin.firestore.FieldValue.serverTimestamp(),
  })
}
await lote.commit()
console.log('✓ condominio y Administrador creados')

const enlace = await admin.auth().generatePasswordResetLink(correoAdmin)
console.log(`\nEnvía este enlace a ${correoAdmin} para que elija su contraseña (vence en 1 hora):\n\n${enlace}\n`)
console.log(`Después entra por /login. Link de los residentes: /${id}`)
if (!cuentaNueva) console.log('(La cuenta ya existía: el enlace sirve igual para cambiar la clave.)')
