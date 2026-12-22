const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { crearAltaCondominio, validarAlta, MAX_EDIFICIOS_POR_ADMIN } = require('../src/condominios')
const { edificiosDe, tieneAcceso } = require('../src/acceso')
const { origenesPermitidos } = require('../src/rutas-ia')
const { iniciarDb, limpiar, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('condominios')
const AHORA = Date.parse('2026-12-22T15:00:00Z')
const URL_BASE = 'https://condominioaqui-7be45.web.app'
const TOKENS = { 'tok-admin': 'admin', 'tok-comite': 'comite', 'tok-otro': 'adminOtro', 'tok-fantasma': 'fantasma' }
const auth = { verifyIdToken: async (t) => { if (!TOKENS[t]) throw new Error('token inválido'); return { uid: TOKENS[t] } } }
const manejar = crearAltaCondominio({ db, auth, permitidos: origenesPermitidos(URL_BASE), registro: silencio, ahora: () => AHORA })

const valido = (extra = {}) => ({
  id: 'los-alerces', nombre: 'Condominio Los Alerces',
  torres: [{ nombre: 'Torre A', pisos: 12, unidades_por_piso: 4 }], ...extra,
})
function peticion({ cuerpo, token = 'tok-admin', ip = '9.9.9.9', metodo = 'POST', origen } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (origen) headers.origin = origen
  return { method: metodo, path: '/api/condominios', query: {}, body: cuerpo, ip, headers, get: (h) => headers[h.toLowerCase()] }
}
const perfil = async (uid) => (await db.collection('usuarios_condominio').doc(uid).get()).data()

beforeEach(async () => {
  await limpiar(projectId)
  await db.doc('condominios/primero').set({ nombre: 'Primero' })
  await db.doc('usuarios_condominio/admin').set({ rol: 'ADMINISTRADOR', condominio_id: 'primero', nombre: 'Admin' })
  await db.doc('usuarios_condominio/adminOtro').set({ rol: 'ADMINISTRADOR', condominio_id: 'ajeno', condominios_ids: ['ajeno'], nombre: 'Otro' })
  await db.doc('usuarios_condominio/comite').set({ rol: 'COMITE', condominio_id: 'primero', nombre: 'Comité' })
})

describe('acceso (puro)', () => {
  it('un perfil sin lista tiene su edificio; con lista, la lista más el suyo', () => {
    assert.deepEqual(edificiosDe({ condominio_id: 'a' }), ['a'])
    assert.deepEqual(edificiosDe({ condominio_id: 'a', condominios_ids: ['b', 'c'] }).sort(), ['a', 'b', 'c'])
    assert.deepEqual(edificiosDe({ condominio_id: 'a', condominios_ids: ['a', 'b'] }).sort(), ['a', 'b'])
  })
  it('ignora basura en la lista y perfiles vacíos', () => {
    assert.deepEqual(edificiosDe({ condominio_id: 'a', condominios_ids: ['b', 5, null, ''] }).sort(), ['a', 'b'])
    assert.deepEqual(edificiosDe({ condominios_ids: 'x' }), [])
    assert.deepEqual(edificiosDe(null), [])
  })
  it('tieneAcceso exige texto y pertenencia', () => {
    const p = { condominio_id: 'a', condominios_ids: ['b'] }
    assert.equal(tieneAcceso(p, 'b'), true)
    assert.equal(tieneAcceso(p, 'c'), false)
    assert.equal(tieneAcceso(p, undefined), false)
    assert.equal(tieneAcceso(p, ['a']), false)
  })
})

describe('validarAlta (puro)', () => {
  it('acepta lo mínimo y rellena el resto con valores por defecto', () => {
    const { datos, error } = validarAlta(valido())
    assert.equal(error, undefined)
    assert.equal(datos.id, 'los-alerces')
    assert.equal(datos.doc.color_primario, '#0f766e')
    assert.ok(datos.doc.espacios_comunes.length > 0 && datos.doc.equipos.length > 0)
    assert.equal(datos.doc.instalaciones.tiene_piscina, false)
  })
  it('instalaciones solo cuentan si valen true', () => {
    const { datos } = validarAlta(valido({ instalaciones: { ascensores: true, piscina: 'si', gas: 1 } }))
    assert.deepEqual(datos.doc.instalaciones, { tiene_ascensores: true, tiene_gas_comun: false, tiene_piscina: false, tiene_grupo_electrogeno: false })
  })
  it('rechaza identificadores inválidos o reservados', () => {
    for (const id of ['', 'ab', 'Los-Alerces', 'los alerces', 'los_alerces', '-x-', 'a'.repeat(41), 'demo', 'login', 'api', 5, null]) {
      assert.ok(validarAlta(valido({ id })).error, `debía rechazar ${JSON.stringify(id)}`)
    }
  })
  it('rechaza nombres vacíos, largos o con caracteres de control', () => {
    for (const nombre of ['', 'ab', 'x'.repeat(81), 'Hola\nmundo', 7]) assert.ok(validarAlta(valido({ nombre })).error)
  })
  it('rechaza torres mal formadas, repetidas o demasiadas unidades', () => {
    for (const torres of [[], 'x', [{ nombre: 'A', pisos: 0, unidades_por_piso: 4 }], [{ nombre: 'A', pisos: 100, unidades_por_piso: 4 }],
      [{ nombre: 'A', pisos: 2.5, unidades_por_piso: 4 }], [{ nombre: '', pisos: 2, unidades_por_piso: 4 }], [null],
      [{ nombre: 'A', pisos: 2, unidades_por_piso: 4 }, { nombre: 'a', pisos: 2, unidades_por_piso: 4 }],
      Array.from({ length: 21 }, (_, i) => ({ nombre: `T${i}`, pisos: 2, unidades_por_piso: 2 })),
      Array.from({ length: 4 }, (_, i) => ({ nombre: `T${i}`, pisos: 99, unidades_por_piso: 99 }))]) {
      assert.ok(validarAlta(valido({ torres })).error, `debía rechazar ${JSON.stringify(torres).slice(0, 60)}`)
    }
  })
  it('rechaza color inválido y listas absurdas', () => {
    assert.ok(validarAlta(valido({ color: 'rojo' })).error)
    assert.ok(validarAlta(valido({ espacios_comunes: Array(31).fill('x') })).error)
    assert.ok(validarAlta(valido({ equipos: [] })).error)
  })
  it('no copia campos que no conoce (ni condominios_ids, ni creado_por)', () => {
    const { datos } = validarAlta({ ...valido(), creado_por: 'otro', condominios_ids: ['ajeno'], logo_url: 'http://x', rol: 'ADMINISTRADOR' })
    assert.deepEqual(Object.keys(datos.doc).sort(), ['color_primario', 'color_primario_oscuro', 'equipos', 'espacios_comunes', 'instalaciones', 'nombre', 'torres'])
  })
})

describe('POST /api/condominios', () => {
  it('crea el edificio y se lo agrega al administrador (primera vez: pasa de 1 a 2)', async () => {
    const r = await manejar(peticion({ cuerpo: valido() }))
    assert.equal(r.codigo, 201)
    assert.deepEqual(r.cuerpo.condominios_ids, ['primero', 'los-alerces'])
    const c = (await db.doc('condominios/los-alerces').get()).data()
    assert.equal(c.nombre, 'Condominio Los Alerces')
    assert.equal(c.creado_por, 'admin')
    assert.ok(c.fecha_creacion)
    assert.deepEqual((await perfil('admin')).condominios_ids, ['primero', 'los-alerces'])
  })

  it('un segundo edificio se agrega a la lista, sin duplicar ni perder el anterior', async () => {
    await manejar(peticion({ cuerpo: valido() }))
    const r = await manejar(peticion({ cuerpo: valido({ id: 'los-robles', nombre: 'Los Robles' }) }))
    assert.equal(r.codigo, 201)
    assert.deepEqual((await perfil('admin')).condominios_ids, ['primero', 'los-alerces', 'los-robles'])
  })

  it('no pisa un edificio que ya existe (409) y no toca la lista', async () => {
    await db.doc('condominios/los-alerces').set({ nombre: 'De otro cliente', torres: [] })
    const r = await manejar(peticion({ cuerpo: valido() }))
    assert.equal(r.codigo, 409)
    assert.equal((await db.doc('condominios/los-alerces').get()).data().nombre, 'De otro cliente')
    assert.equal((await perfil('admin')).condominios_ids, undefined)
  })

  it('dos altas simultáneas con el mismo id: gana una, la otra recibe 409', async () => {
    const [a, b] = await Promise.all([manejar(peticion({ cuerpo: valido() })), manejar(peticion({ cuerpo: valido(), ip: '8.8.8.8' }))])
    assert.deepEqual([a.codigo, b.codigo].sort(), [201, 409])
    assert.deepEqual((await perfil('admin')).condominios_ids, ['primero', 'los-alerces'])
  })

  it('sin sesión: 401; token inválido: 401; sin perfil: 403', async () => {
    assert.equal((await manejar(peticion({ cuerpo: valido(), token: null }))).codigo, 401)
    assert.equal((await manejar(peticion({ cuerpo: valido(), token: 'falso' }))).codigo, 401)
    assert.equal((await manejar(peticion({ cuerpo: valido(), token: 'tok-fantasma' }))).codigo, 403)
    assert.equal((await db.doc('condominios/los-alerces').get()).exists, false)
  })

  it('un Comité no puede dar de alta edificios', async () => {
    const r = await manejar(peticion({ cuerpo: valido(), token: 'tok-comite' }))
    assert.equal(r.codigo, 403)
    assert.equal((await db.doc('condominios/los-alerces').get()).exists, false)
  })

  it('el administrador sale del token: el cuerpo no puede nombrar a otro', async () => {
    const r = await manejar(peticion({ cuerpo: { ...valido(), uid: 'adminOtro', creado_por: 'adminOtro', condominios_ids: ['ajeno'] } }))
    assert.equal(r.codigo, 201)
    assert.equal((await db.doc('condominios/los-alerces').get()).data().creado_por, 'admin')
    assert.deepEqual((await perfil('adminOtro')).condominios_ids, ['ajeno'])
  })

  it('datos inválidos: 400 y no escribe nada', async () => {
    const r = await manejar(peticion({ cuerpo: valido({ id: 'demo' }) }))
    assert.equal(r.codigo, 400)
    assert.equal((await perfil('admin')).condominios_ids, undefined)
  })

  it(`tope de ${MAX_EDIFICIOS_POR_ADMIN} edificios por administrador`, async () => {
    const lista = Array.from({ length: MAX_EDIFICIOS_POR_ADMIN }, (_, i) => `e-${i}`)
    await db.doc('usuarios_condominio/admin').update({ condominios_ids: lista, condominio_id: 'e-0' })
    const r = await manejar(peticion({ cuerpo: valido() }))
    assert.equal(r.codigo, 422)
  })

  it('tope de altas por hora por administrador', async () => {
    let ultimo
    for (let i = 0; i < 11; i++) ultimo = await manejar(peticion({ cuerpo: valido({ id: `edificio-${i}`, nombre: `Edificio ${i}` }), ip: `7.7.7.${i}` }))
    assert.equal(ultimo.codigo, 429)
  })

  it('tope por IP', async () => {
    let ultimo
    for (let i = 0; i < 31; i++) ultimo = await manejar(peticion({ token: 'tok-comite', cuerpo: valido() }))
    assert.equal(ultimo.codigo, 429)
  })

  it('CORS: responde el preflight a la app y no a un sitio ajeno; solo acepta POST', async () => {
    const ok = await manejar(peticion({ metodo: 'OPTIONS', origen: URL_BASE, token: null }))
    assert.equal(ok.codigo, 204)
    assert.equal(ok.cabeceras['Access-Control-Allow-Origin'], URL_BASE)
    const ajeno = await manejar(peticion({ metodo: 'OPTIONS', origen: 'https://malo.example', token: null }))
    assert.notEqual(ajeno.cabeceras['Access-Control-Allow-Origin'], 'https://malo.example')
    assert.equal((await manejar(peticion({ metodo: 'GET', token: null }))).codigo, 405)
  })
})
