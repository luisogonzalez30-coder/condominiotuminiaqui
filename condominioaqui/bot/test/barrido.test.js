const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { crearManejadores } = require('../src/avisos')
const { crearBarrido, secretoValido, horaEnChile, HORAS_MAXIMAS } = require('../src/barrido')
const { iniciarDb, limpiar, waFalso, errorTransitorio, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('barrido')
const AHORA = Date.parse('2026-12-11T15:00:00Z')
const config = { urlBase: 'https://edificia.web.app', topeHorasAvisoCreacion: 24, cronSecret: 'secreto-cron' }
const leer = {
  condominio: async (id) => (await db.collection('condominios').doc(id).get()).data(),
  unidad: async (c) => (await db.collection('cuentas_unidad').doc(c).get()).data(),
}
const hace = (horas) => new Date(AHORA - horas * 3_600_000)

function montar({ wa = waFalso(), cfg = config } = {}) {
  const avisos = crearManejadores({ db, wa, config: cfg, leer, ahora: () => AHORA, registro: silencio })
  return { wa, barrido: crearBarrido({ db, avisos, config: cfg, registro: silencio, ahora: () => AHORA }) }
}
const sol = (extra = {}) => ({ condominio_id: 'parque-demo', categoria: 'Otro', numero_ticket: '111222', estado: 'Pendiente', contacto_residente: '+56912345678', fecha_creacion: hace(1), ...extra })
const cob = (extra = {}) => ({ condominio_id: 'parque-demo', codigo_unidad: 'K7M2XQ9P4R3T', periodo: '2026-12', unidad_etiqueta: 'Torre A · 101', monto: 41500, vencimiento: '2026-12-18', estado: 'Pendiente', fecha_creacion: hace(1), ...extra })

beforeEach(async () => {
  await limpiar(projectId)
  await db.doc('condominios/parque-demo').set({ nombre: 'Parque Demo' })
  await db.doc('cuentas_unidad/K7M2XQ9P4R3T').set({ condominio_id: 'parque-demo', activa: true, contacto_whatsapp: '+56911112222' })
})

describe('barrido: recupera los avisos que la app no alcanzó a pedir', () => {
  it('envía el aviso de un reporte reciente que nadie notificó, y repasar no lo duplica', async () => {
    await db.doc('solicitudes/s1').set(sol())
    const { wa, barrido } = montar()
    const a = await barrido.barrer()
    assert.equal(a.enviado, 1)
    const b = await barrido.barrer()
    assert.equal(b.enviado, 0)
    assert.equal(b.saltado, 1)
    assert.equal(wa.templates.length, 1)
  })

  it('no repite lo que la app ya avisó por /api/notificar (mismo libro)', async () => {
    await db.doc('solicitudes/s1').set(sol())
    const { wa, barrido } = montar()
    const avisos = crearManejadores({ db, wa, config, leer, ahora: () => AHORA, registro: silencio })
    await avisos.alCrearSolicitud('s1', sol())
    await barrido.barrer()
    assert.equal(wa.templates.length, 1)
  })

  it('solo mira la ventana: lo viejo no se toca', async () => {
    await db.doc('solicitudes/viejo').set(sol({ fecha_creacion: hace(30) }))
    await db.doc('solicitudes/nuevo').set(sol({ fecha_creacion: hace(2), numero_ticket: '333444' }))
    const { barrido } = montar()
    const r = await barrido.barrer({ horas: 6 })
    assert.equal(r.revisados, 1)
    assert.equal(r.ventana_horas, 6)
  })

  it('la ventana se acota entre 1 y 48 horas', async () => {
    const { barrido } = montar()
    assert.equal((await barrido.barrer({ horas: 9999 })).ventana_horas, HORAS_MAXIMAS)
    assert.equal((await barrido.barrer({ horas: -5 })).ventana_horas, 1)
    assert.equal((await barrido.barrer({ horas: 'abc' })).ventana_horas, 24)
  })

  it('avisa las resoluciones recientes y los cobros nuevos', async () => {
    await db.doc('solicitudes/s2').set(sol({ estado: 'Resuelto', fecha_creacion: hace(40), fecha_cierre: hace(1) }))
    await db.doc('gastos_comunes/K7M2XQ9P4R3T_2026-12').set(cob())
    const { wa, barrido } = montar()
    const r = await barrido.barrer()
    assert.equal(r.enviado, 2)
    assert.deepEqual(wa.templates.map((t) => t.template).sort(), ['ca_cobro_emitido', 'ca_reporte_resuelto'])
  })

  it('detecta comprobantes aprobados y rechazados recientes', async () => {
    await db.doc('cuentas_unidad/H4N8WZ3C6D2F').set({ condominio_id: 'parque-demo', activa: true, contacto_whatsapp: '+56955556666' })
    await db.doc('gastos_comunes/K7M2XQ9P4R3T_2026-12').set(cob({ fecha_creacion: hace(40), estado: 'Pagado', comprobante_url: 'https://res.cloudinary.com/x/c.jpg', actualizado_en: hace(1) }))
    await db.doc('gastos_comunes/H4N8WZ3C6D2F_2026-12').set(cob({ codigo_unidad: 'H4N8WZ3C6D2F', fecha_creacion: hace(40), motivo_rechazo: 'Ilegible', actualizado_en: hace(1) }))
    const { wa, barrido } = montar()
    await barrido.barrer()
    assert.deepEqual(wa.templates.map((t) => t.template).sort(), ['ca_comprobante_aprobado', 'ca_comprobante_rechazado'])
  })

  it('un fallo pasajero en un aviso no detiene a los demás, y el siguiente barrido lo reintenta', async () => {
    await db.doc('solicitudes/s1').set(sol())
    await db.doc('solicitudes/s2').set(sol({ numero_ticket: '555666' }))
    let n = 0
    const wa = waFalso()
    const original = wa.enviarTemplate
    wa.enviarTemplate = async (a) => { n += 1; if (n === 1) throw errorTransitorio(); return original(a) }
    const { barrido } = montar({ wa })
    const primero = await barrido.barrer()
    assert.equal(primero.reintentar, 1)
    assert.equal(primero.enviado, 1)
    const segundo = await barrido.barrer()
    assert.equal(segundo.enviado, 1)
    assert.equal(wa.templates.length, 2)
  })
})

describe('barrido: quién puede pedirlo', () => {
  const peticion = (autorizacion, metodo = 'GET', query = {}) => ({ method: metodo, query, get: (h) => (h.toLowerCase() === 'authorization' ? autorizacion : undefined) })

  it('exige el secreto: sin él o con otro, 401', async () => {
    const { barrido } = montar()
    assert.equal((await barrido.manejar(peticion(undefined))).codigo, 401)
    assert.equal((await barrido.manejar(peticion('Bearer otro'))).codigo, 401)
    assert.equal((await barrido.manejar(peticion('secreto-cron'))).codigo, 401, 'sin la palabra Bearer')
    assert.equal((await barrido.manejar(peticion('Bearer secreto-cron'))).codigo, 200)
  })

  it('si el servidor no tiene CRON_SECRET configurado, el endpoint queda cerrado (503), nunca abierto', async () => {
    const { barrido } = montar({ cfg: { ...config, cronSecret: undefined } })
    assert.equal((await barrido.manejar(peticion('Bearer cualquiera'))).codigo, 503)
    assert.equal((await barrido.manejar(peticion('Bearer undefined'))).codigo, 503)
    assert.equal(secretoValido('x', undefined), false)
    assert.equal(secretoValido(undefined, undefined), false)
  })

  it('acepta el parámetro ?horas= y rechaza otros métodos', async () => {
    const { barrido } = montar()
    assert.equal((await barrido.manejar(peticion('Bearer secreto-cron', 'GET', { horas: '3' }))).cuerpo.ventana_horas, 3)
    assert.equal((await barrido.manejar(peticion('Bearer secreto-cron', 'DELETE'))).codigo, 405)
  })
})

// AHORA = 11-dic-2026, 12:00 en Santiago. Cobros viejos (emitidos hace 10 días) para que el
// aviso de emisión quede fuera de la ventana y solo hable el recordatorio.
describe('barrido: recordatorios de vencimiento', () => {
  const viejo = (extra) => cob({ fecha_creacion: hace(240), ...extra })
  const conRecordatorios = { ...config, recordatoriosCobro: true, recordatorioDiasAntes: 3, recordatorioDiasDespues: 3 }

  it('no se mandan de madrugada', async () => {
    await db.doc('gastos_comunes/K7M2XQ9P4R3T_2026-12').set(viejo({ vencimiento: '2026-12-13' }))
    const temprano = Date.parse('2026-12-11T09:30:00Z') // 06:30 en Santiago
    const wa = waFalso()
    const avisos2 = crearManejadores({ db, wa, config: conRecordatorios, leer, ahora: () => temprano, registro: silencio })
    await crearBarrido({ db, avisos: avisos2, config: conRecordatorios, registro: silencio, ahora: () => temprano }).barrer()
    assert.equal(wa.templates.filter((t) => t.template === 'ca_cobro_por_vencer').length, 0)
    assert.equal(horaEnChile(temprano), 6)
  })

  it('apagados por defecto: sin AVISOS_RECORDATORIOS no sale nada', async () => {
    await db.doc('gastos_comunes/K7M2XQ9P4R3T_2026-12').set(viejo({ vencimiento: '2026-12-13' }))
    const { wa, barrido } = montar()
    await barrido.barrer()
    assert.equal(wa.templates.length, 0)
  })

  it('avisa "por vencer" y "vencido" una sola vez cada uno', async () => {
    await db.doc('cuentas_unidad/Z9Y8X7W6V5U4').set({ condominio_id: 'parque-demo', activa: true, contacto_whatsapp: '+56933334444' })
    await db.doc('gastos_comunes/K7M2XQ9P4R3T_2026-12').set(viejo({ vencimiento: '2026-12-13' }))
    await db.doc('gastos_comunes/Z9Y8X7W6V5U4_2026-11').set(viejo({ codigo_unidad: 'Z9Y8X7W6V5U4', periodo: '2026-11', vencimiento: '2026-12-09' }))
    const { wa, barrido } = montar({ cfg: conRecordatorios })
    await barrido.barrer()
    assert.deepEqual(wa.templates.map((t) => t.template).sort(), ['ca_cobro_por_vencer', 'ca_cobro_vencido'])
    await barrido.barrer()
    assert.equal(wa.templates.length, 2, 'el segundo barrido no repite')
  })

  it('no recuerda lo pagado, lo que está en revisión, lo lejano ni lo recién emitido', async () => {
    await db.doc('gastos_comunes/a').set(viejo({ vencimiento: '2026-12-12', estado: 'Pagado' }))
    await db.doc('gastos_comunes/b').set(viejo({ vencimiento: '2026-12-12', estado: 'Comprobante enviado' }))
    await db.doc('gastos_comunes/c').set(viejo({ vencimiento: '2026-12-20' }))
    await db.doc('gastos_comunes/d').set(viejo({ vencimiento: '2026-11-30' }))
    await db.doc('gastos_comunes/e').set(cob({ vencimiento: '2026-12-12', fecha_creacion: hace(30) }))
    const { wa, barrido } = montar({ cfg: conRecordatorios })
    await barrido.barrer({ horas: 1 })
    assert.equal(wa.templates.filter((t) => t.template.startsWith('ca_cobro_') && t.template !== 'ca_cobro_emitido').length, 0)
  })
})
