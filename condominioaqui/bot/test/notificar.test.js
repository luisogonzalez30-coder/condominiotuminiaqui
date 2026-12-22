const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { crearManejadores } = require('../src/avisos')
const { crearNotificador, revisionPrevia, LLAMADAS_POR_MINUTO_POR_IP, MAX_COBROS_POR_LLAMADA } = require('../src/notificar')
const { origenesPermitidos } = require('../src/rutas-ia')
const { PLANTILLAS } = require('../src/plantillas')
const { iniciarDb, limpiar, waFalso, errorTransitorio, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('notificar')

const AHORA = Date.parse('2026-12-11T15:00:00Z')
const config = { urlBase: 'https://condominioaqui-7be45.web.app', topeHorasAvisoCreacion: 24 }
const TOKENS = { 'tok-admin': 'admin', 'tok-comite': 'comite', 'tok-conserje': 'conserje', 'tok-otro': 'adminOtro', 'tok-sinperfil': 'fantasma', 'tok-varios': 'adminVarios' }
const auth = { verifyIdToken: async (t) => { if (!TOKENS[t]) throw new Error('token inválido'); return { uid: TOKENS[t] } } }
const leer = {
  condominio: async (id) => (await db.collection('condominios').doc(id).get()).data(),
  unidad: async (c) => (await db.collection('cuentas_unidad').doc(c).get()).data(),
}

const ID_SOL = 'AbCdEfGhIjKlMnOpQrSt' // 20 caracteres, como un ID automático de Firestore
const ID_SOL_2 = 'ZyXwVuTsRqPoNmLkJiHg'
const COBRO_A = 'K7M2XQ9P4R3T_2026-12' // unidad con teléfono
const COBRO_B = 'H4N8WZ3C6D2F_2026-12' // unidad sin teléfono
const COBRO_X = 'M3K6N9Q2S5U8_2026-12' // de otro condominio

function montar({ wa = waFalso(), ahora = AHORA } = {}) {
  const avisos = crearManejadores({ db, wa, config, leer, ahora: () => ahora, registro: silencio })
  const manejar = crearNotificador({ db, auth, avisos, permitidos: origenesPermitidos(config.urlBase), registro: silencio, ahora: () => ahora })
  return { wa, manejar }
}

function peticion({ cuerpo, token, ip = '1.1.1.1', metodo = 'POST', origen }) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (origen) headers.origin = origen
  return { method: metodo, path: '/api/notificar', query: {}, body: cuerpo, ip, headers, get: (h) => headers[h.toLowerCase()] }
}

const solicitud = (extra = {}) => ({
  condominio_id: 'parque-demo', categoria: 'Ascensor_detenido', numero_ticket: '482173', estado: 'Pendiente',
  contacto_residente: '+56912345678', fecha_creacion: new Date(AHORA - 60_000), ...extra,
})
const cobro = (extra = {}) => ({
  condominio_id: 'parque-demo', codigo_unidad: 'K7M2XQ9P4R3T', periodo: '2026-12', unidad_etiqueta: 'Torre A · 101',
  monto: 41500, vencimiento: '2026-12-18', estado: 'Pendiente', ...extra,
})

beforeEach(async () => {
  await limpiar(projectId)
  const set = (ruta, d) => db.doc(ruta).set(d)
  await set('condominios/parque-demo', { nombre: 'Parque Demo' })
  await set('condominios/otro', { nombre: 'Otro' })
  await set('usuarios_condominio/admin', { rol: 'ADMINISTRADOR', condominio_id: 'parque-demo' })
  await set('usuarios_condominio/comite', { rol: 'COMITE', condominio_id: 'parque-demo' })
  await set('usuarios_condominio/conserje', { rol: 'CONSERJERIA', condominio_id: 'parque-demo' })
  await set('usuarios_condominio/adminOtro', { rol: 'ADMINISTRADOR', condominio_id: 'otro' })
  // Administrador de dos edificios: el de origen y 'otro' (que aquí es de OTRO cliente solo para adminOtro).
  await set('usuarios_condominio/adminVarios', { rol: 'ADMINISTRADOR', condominio_id: 'edificio-1', condominios_ids: ['edificio-1', 'parque-demo'] })
  await set('cuentas_unidad/K7M2XQ9P4R3T', { condominio_id: 'parque-demo', activa: true, contacto_whatsapp: '+56911112222' })
  await set('cuentas_unidad/H4N8WZ3C6D2F', { condominio_id: 'parque-demo', activa: true })
  await set('cuentas_unidad/M3K6N9Q2S5U8', { condominio_id: 'otro', activa: true, contacto_whatsapp: '+56933334444' })
})

describe('administrador con varios edificios', () => {
  it('avisa la resolución de un reporte de CUALQUIERA de sus edificios', async () => {
    await db.doc(`solicitudes/${ID_SOL}`).set(solicitud({ estado: 'Resuelto', fecha_cierre: new Date(AHORA) }))
    const { wa, manejar } = montar()
    const r = await manejar(peticion({ cuerpo: { tipo: 'reporte_resuelto', id: ID_SOL }, token: 'tok-varios' }))
    assert.equal(r.codigo, 200)
    assert.equal(wa.templates.length, 1)
  })

  it('no avisa un reporte de un edificio que NO está en su lista', async () => {
    await db.doc(`solicitudes/${ID_SOL}`).set(solicitud({ condominio_id: 'otro', estado: 'Resuelto', fecha_cierre: new Date(AHORA) }))
    const { wa, manejar } = montar()
    const r = await manejar(peticion({ cuerpo: { tipo: 'reporte_resuelto', id: ID_SOL }, token: 'tok-varios' }))
    assert.equal(r.codigo, 403)
    assert.equal(wa.templates.length, 0)
  })

  it('cobros: ignora los de edificios fuera de su lista, avisa los de los suyos', async () => {
    await db.doc(`gastos_comunes/${COBRO_A}`).set(cobro())
    await db.doc(`gastos_comunes/${COBRO_X}`).set(cobro({ condominio_id: 'otro', codigo_unidad: 'M3K6N9Q2S5U8' }))
    const { wa, manejar } = montar()
    const r = await manejar(peticion({ cuerpo: { tipo: 'cobros_emitidos', ids: [COBRO_A, COBRO_X] }, token: 'tok-varios' }))
    assert.equal(r.codigo, 200)
    assert.deepEqual(r.cuerpo.resultado, { enviado: 1, ignorado: 1 })
    assert.equal(wa.templates.length, 1)
  })

  it('un perfil sin lista sigue limitado a su único edificio', async () => {
    await db.doc(`solicitudes/${ID_SOL}`).set(solicitud({ condominio_id: 'edificio-1', estado: 'Resuelto', fecha_cierre: new Date(AHORA) }))
    const { manejar } = montar()
    assert.equal((await manejar(peticion({ cuerpo: { tipo: 'reporte_resuelto', id: ID_SOL }, token: 'tok-admin' }))).codigo, 403)
  })
})

describe('reporte_creado: el único aviso que puede pedir un residente sin cuenta', () => {
  it('envía el aviso con el teléfono GUARDADO en el reporte, ignorando cualquier teléfono que mande el navegador', async () => {
    await db.doc(`solicitudes/${ID_SOL}`).set(solicitud())
    const { wa, manejar } = montar()
    const r = await manejar(peticion({ cuerpo: { tipo: 'reporte_creado', id: ID_SOL, contacto_residente: '+56900000000', para: '56900000000', texto: 'hola' } }))
    assert.equal(r.codigo, 200)
    assert.deepEqual(r.cuerpo, { resultado: 'enviado' })
    assert.equal(wa.templates.length, 1)
    assert.equal(wa.templates[0].para, '56912345678', 'va al teléfono del reporte, no al que mandó el cliente')
    assert.equal(wa.templates[0].template, PLANTILLAS.reporteRecibido.nombre)
  })

  it('es idempotente: repetir la llamada no envía de más', async () => {
    await db.doc(`solicitudes/${ID_SOL}`).set(solicitud())
    const { wa, manejar } = montar()
    const p = () => peticion({ cuerpo: { tipo: 'reporte_creado', id: ID_SOL } })
    await Promise.all([manejar(p()), manejar(p())])
    const otra = await manejar(p())
    assert.equal(otra.cuerpo.resultado, 'saltado')
    assert.equal(wa.templates.length, 1)
  })

  it('un reporte que no existe o con un ID mal formado no hace nada', async () => {
    const { wa, manejar } = montar()
    assert.equal((await manejar(peticion({ cuerpo: { tipo: 'reporte_creado', id: ID_SOL } }))).codigo, 404)
    for (const id of ['corto', 'x'.repeat(21), '../../etc', undefined, 12345678901234567890, { $ne: 1 }]) {
      assert.equal((await manejar(peticion({ cuerpo: { tipo: 'reporte_creado', id } }))).codigo, 400, JSON.stringify(id))
    }
    assert.equal(wa.templates.length, 0)
  })

  it('un reporte de hace más de 24 h no genera aviso (aunque alguien lo pida ahora)', async () => {
    await db.doc(`solicitudes/${ID_SOL}`).set(solicitud({ fecha_creacion: new Date(AHORA - 3 * 86_400_000) }))
    const { wa, manejar } = montar()
    const r = await manejar(peticion({ cuerpo: { tipo: 'reporte_creado', id: ID_SOL } }))
    assert.equal(r.cuerpo.resultado, 'omitido')
    assert.equal(wa.templates.length, 0)
  })

  it('tope por IP: pasadas 30 llamadas por minuto responde 429; otra IP no se afecta', async () => {
    const { manejar } = montar()
    const codigos = []
    for (let i = 0; i < LLAMADAS_POR_MINUTO_POR_IP + 2; i += 1) codigos.push((await manejar(peticion({ cuerpo: { tipo: 'reporte_creado', id: 'x' }, ip: '9.9.9.9' }))).codigo)
    assert.equal(codigos.filter((c) => c === 429).length, 2)
    assert.notEqual((await manejar(peticion({ cuerpo: { tipo: 'reporte_creado', id: 'x' }, ip: '8.8.8.8' }))).codigo, 429)
  })

  it('un fallo pasajero de Meta responde 202 "reintentar" y deja el aviso para el barrido', async () => {
    await db.doc(`solicitudes/${ID_SOL}`).set(solicitud())
    const { manejar } = montar({ wa: waFalso({ falla: errorTransitorio }) })
    const r = await manejar(peticion({ cuerpo: { tipo: 'reporte_creado', id: ID_SOL } }))
    assert.equal(r.codigo, 202)
    assert.equal((await db.doc(`avisos_whatsapp/reporte_creado_${ID_SOL}`).get()).data().estado, 'fallido_transitorio')
  })
})

describe('el personal: exige sesión de Firebase y pertenecer al condominio', () => {
  const resuelta = () => db.doc(`solicitudes/${ID_SOL}`).set(solicitud({ estado: 'Resuelto', fecha_cierre: new Date(AHORA) }))

  it('sin token, con token inválido o de alguien sin perfil: 401 / 401 / 403, y no se envía nada', async () => {
    await resuelta()
    const { wa, manejar } = montar()
    const c = { tipo: 'reporte_resuelto', id: ID_SOL }
    assert.equal((await manejar(peticion({ cuerpo: c }))).codigo, 401)
    assert.equal((await manejar(peticion({ cuerpo: c, token: 'basura' }))).codigo, 401)
    assert.equal((await manejar(peticion({ cuerpo: c, token: 'tok-sinperfil' }))).codigo, 403)
    assert.equal(wa.templates.length, 0)
  })

  it('reporte_resuelto: cualquier rol del condominio puede avisar una resolución verdadera', async () => {
    await resuelta()
    const { wa, manejar } = montar()
    const r = await manejar(peticion({ cuerpo: { tipo: 'reporte_resuelto', id: ID_SOL }, token: 'tok-conserje' }))
    assert.deepEqual(r.cuerpo, { resultado: 'enviado' })
    assert.equal(wa.templates[0].template, PLANTILLAS.reporteResuelto.nombre)
    assert.equal((await manejar(peticion({ cuerpo: { tipo: 'reporte_resuelto', id: ID_SOL }, token: 'tok-admin' }))).cuerpo.resultado, 'saltado')
  })

  it('reporte_resuelto: NO se fía de lo que diga el cliente: si el reporte no está resuelto, 409 y nada se envía', async () => {
    await db.doc(`solicitudes/${ID_SOL_2}`).set(solicitud({ estado: 'En Proceso' }))
    const { wa, manejar } = montar()
    const r = await manejar(peticion({ cuerpo: { tipo: 'reporte_resuelto', id: ID_SOL_2, estado: 'Resuelto' }, token: 'tok-admin' }))
    assert.equal(r.codigo, 409)
    assert.equal(wa.templates.length, 0)
  })

  it('reporte_resuelto: el personal de OTRO condominio no puede disparar avisos de este', async () => {
    await resuelta()
    const { wa, manejar } = montar()
    assert.equal((await manejar(peticion({ cuerpo: { tipo: 'reporte_resuelto', id: ID_SOL }, token: 'tok-otro' }))).codigo, 403)
    assert.equal(wa.templates.length, 0)
  })

  it('un tipo desconocido se rechaza antes de mirar nada', async () => {
    const { manejar } = montar()
    assert.equal((await manejar(peticion({ cuerpo: { tipo: 'borrar_todo' }, token: 'tok-admin' }))).codigo, 400)
    assert.equal((await manejar(peticion({ cuerpo: undefined, token: 'tok-admin' }))).codigo, 400)
  })
})

describe('cobranza: solo la administración', () => {
  beforeEach(async () => {
    await db.doc(`gastos_comunes/${COBRO_A}`).set(cobro())
    await db.doc(`gastos_comunes/${COBRO_B}`).set(cobro({ codigo_unidad: 'H4N8WZ3C6D2F', unidad_etiqueta: 'Torre A · 102' }))
    await db.doc(`gastos_comunes/${COBRO_X}`).set(cobro({ condominio_id: 'otro', codigo_unidad: 'M3K6N9Q2S5U8' }))
  })

  it('cobros_emitidos: avisa a la unidad con teléfono, omite la que no tiene, ignora los de otro condominio', async () => {
    const { wa, manejar } = montar()
    const r = await manejar(peticion({ cuerpo: { tipo: 'cobros_emitidos', ids: [COBRO_A, COBRO_B, COBRO_X, 'K7M2XQ9P4R3T_2099-01'] }, token: 'tok-admin' }))
    assert.equal(r.codigo, 200)
    assert.deepEqual(r.cuerpo.resultado, { enviado: 1, omitido: 1, ignorado: 2 })
    assert.equal(wa.templates.length, 1)
    assert.equal(wa.templates[0].para, '56911112222')
    assert.ok(!(await db.doc(`avisos_whatsapp/cobro_emitido_${COBRO_X}`).get()).exists, 'lo de otro condominio ni se toca')
  })

  it('el Comité y la conserjería no pueden', async () => {
    const { wa, manejar } = montar()
    for (const token of ['tok-comite', 'tok-conserje']) {
      assert.equal((await manejar(peticion({ cuerpo: { tipo: 'cobros_emitidos', ids: [COBRO_A] }, token }))).codigo, 403)
    }
    assert.equal(wa.templates.length, 0)
  })

  it('valida la lista: vacía, demasiado larga o con formatos raros', async () => {
    const { manejar } = montar()
    const mala = [[], Array(MAX_COBROS_POR_LLAMADA + 1).fill(COBRO_A), ['../x'], [123], 'no-es-lista', [COBRO_A, 'otra cosa']]
    for (const ids of mala) assert.equal((await manejar(peticion({ cuerpo: { tipo: 'cobros_emitidos', ids }, token: 'tok-admin' }))).codigo, 400, JSON.stringify(ids).slice(0, 40))
  })

  it('comprobante_revisado: un cobro aprobado avisa "pago confirmado"; uno rechazado avisa con el motivo', async () => {
    const { wa, manejar } = montar()
    await db.doc(`gastos_comunes/${COBRO_A}`).update({ estado: 'Pagado', comprobante_url: 'https://res.cloudinary.com/x/c.jpg', actualizado_en: new Date(AHORA) })
    const ok = await manejar(peticion({ cuerpo: { tipo: 'comprobante_revisado', id: COBRO_A }, token: 'tok-admin' }))
    assert.deepEqual(ok.cuerpo, { resultado: 'enviado' })
    assert.equal(wa.templates[0].template, PLANTILLAS.comprobanteAprobado.nombre)

    await db.doc(`gastos_comunes/${COBRO_B}`).update({ estado: 'Pendiente', motivo_rechazo: 'El monto no coincide', actualizado_en: new Date(AHORA) })
    await db.doc(`cuentas_unidad/H4N8WZ3C6D2F`).update({ contacto_whatsapp: '+56955556666' })
    const rech = await manejar(peticion({ cuerpo: { tipo: 'comprobante_revisado', id: COBRO_B }, token: 'tok-admin' }))
    assert.deepEqual(rech.cuerpo, { resultado: 'enviado' })
    assert.equal(wa.templates[1].template, PLANTILLAS.comprobanteRechazado.nombre)
    assert.equal(wa.templates[1].parametrosBody[3], 'El monto no coincide')
  })

  it('comprobante_revisado: un pago registrado a mano (sin comprobante) NO es una revisión: 409', async () => {
    await db.doc(`gastos_comunes/${COBRO_A}`).update({ estado: 'Pagado', pagado_el: '2026-12-11' })
    const { wa, manejar } = montar()
    assert.equal((await manejar(peticion({ cuerpo: { tipo: 'comprobante_revisado', id: COBRO_A }, token: 'tok-admin' }))).codigo, 409)
    assert.equal(wa.templates.length, 0)
  })

  it('revisionPrevia distingue aprobado, rechazado y lo demás', () => {
    assert.ok(revisionPrevia({ estado: 'Pagado', comprobante_url: 'u' }))
    assert.ok(revisionPrevia({ estado: 'Pendiente', motivo_rechazo: 'x' }))
    assert.equal(revisionPrevia({ estado: 'Pagado' }), null)
    assert.equal(revisionPrevia({ estado: 'Pendiente' }), null)
    assert.equal(revisionPrevia({ estado: 'Pendiente', motivo_rechazo: 'x', comprobante_url: 'u' }), null, 'ya subió otro: está en revisión de nuevo')
  })
})

describe('CORS del endpoint', () => {
  it('el preflight permite Authorization solo a los orígenes de la app', async () => {
    const { manejar } = montar()
    const ok = await manejar(peticion({ metodo: 'OPTIONS', origen: 'https://condominioaqui-7be45.web.app' }))
    assert.equal(ok.codigo, 204)
    assert.match(ok.cabeceras['Access-Control-Allow-Headers'], /Authorization/)
    const mal = await manejar(peticion({ metodo: 'OPTIONS', origen: 'https://sitio-malicioso.cl' }))
    assert.equal(mal.cabeceras['Access-Control-Allow-Origin'], undefined)
  })

  it('un GET no está permitido', async () => {
    assert.equal((await montar().manejar(peticion({ metodo: 'GET' }))).codigo, 405)
  })
})
