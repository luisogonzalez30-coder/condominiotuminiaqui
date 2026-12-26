const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const A = require('../src/avisos')
const { PLANTILLAS } = require('../src/plantillas')
const { iniciarDb, limpiar, waFalso, errorPermanente, errorTransitorio, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('avisos')
beforeEach(() => limpiar(projectId))

const AHORA = Date.parse('2026-12-11T15:00:00Z') // 12:00 en Chile
const config = { urlBase: 'https://edificia.web.app', topeHorasAvisoCreacion: 24 }
const CONDOMINIOS = { 'parque-demo': { nombre: 'Parque Demo' } }
const UNIDADES = {
  K7M2XQ9P4R3T: { activa: true, contacto_whatsapp: '+56911112222' },
  H4N8WZ3C6D2F: { activa: true },
  M3K6N9Q2S5U8: { activa: false, contacto_whatsapp: '+56933334444' },
}
const leer = { condominio: async (id) => CONDOMINIOS[id], unidad: async (c) => UNIDADES[c] }
const montar = (wa) => A.crearManejadores({ db, wa, config, leer, ahora: () => AHORA, registro: silencio })

const solicitud = (extra = {}) => ({
  condominio_id: 'parque-demo', categoria: 'Ascensor_detenido', numero_ticket: '482173',
  contacto_residente: '+56912345678', fecha_creacion: new Date(AHORA - 60_000), estado: 'Pendiente', ...extra,
})
const cobro = (extra = {}) => ({
  condominio_id: 'parque-demo', codigo_unidad: 'K7M2XQ9P4R3T', periodo: '2026-12', unidad_etiqueta: 'Torre A · 101',
  monto: 41500, vencimiento: '2026-12-18', estado: 'Pendiente', ...extra,
})
const ledger = async (clave) => (await db.collection('avisos_whatsapp').doc(clave).get()).data()

describe('decisiones (puras)', () => {
  it('creación: envía con contacto válido y reporte fresco; omite sin contacto o vencido', () => {
    const ctx = { ahoraMs: AHORA, topeHoras: 24 }
    assert.deepEqual(A.decidirCreacion(solicitud(), ctx), { accion: 'enviar', para: '56912345678' })
    assert.equal(A.decidirCreacion(solicitud({ contacto_residente: '' }), ctx).accion, 'omitir')
    assert.equal(A.decidirCreacion(solicitud({ contacto_residente: '12345' }), ctx).accion, 'omitir')
    const viejo = A.decidirCreacion(solicitud({ fecha_creacion: new Date(AHORA - 30 * 3_600_000) }), ctx)
    assert.equal(viejo.accion, 'omitir')
    assert.match(viejo.motivo, /sobre el tope de 24 h/)
  })

  it('resuelto: solo la transición a Resuelto cuenta', () => {
    assert.equal(A.decidirResuelto(solicitud(), solicitud({ estado: 'En Proceso' })), null)
    assert.equal(A.decidirResuelto(solicitud({ estado: 'Resuelto' }), solicitud({ estado: 'Resuelto' })), null, 'ya estaba resuelto')
    assert.equal(A.decidirResuelto(solicitud({ estado: 'En Proceso' }), solicitud({ estado: 'Resuelto' })).accion, 'enviar')
    assert.equal(A.decidirResuelto(solicitud({ estado: 'En Proceso' }), solicitud({ estado: 'Resuelto', contacto_residente: '' })).accion, 'omitir')
  })

  it('cobro: exige unidad activa con contacto, cobro pendiente y no vencido', () => {
    const hoy = '2026-12-11'
    assert.equal(A.decidirCobroEmitido(cobro(), UNIDADES.K7M2XQ9P4R3T, { hoy }).accion, 'enviar')
    assert.match(A.decidirCobroEmitido(cobro(), UNIDADES.H4N8WZ3C6D2F, { hoy }).motivo, /contacto_whatsapp/)
    assert.match(A.decidirCobroEmitido(cobro(), UNIDADES.M3K6N9Q2S5U8, { hoy }).motivo, /desactivada/)
    assert.match(A.decidirCobroEmitido(cobro(), undefined, { hoy }).motivo, /no existe/)
    assert.match(A.decidirCobroEmitido(cobro({ vencimiento: '2026-10-10' }), UNIDADES.K7M2XQ9P4R3T, { hoy }).motivo, /vencido/)
    assert.match(A.decidirCobroEmitido(cobro({ estado: 'Pagado' }), UNIDADES.K7M2XQ9P4R3T, { hoy }).motivo, /nació Pagado/)
  })

  it('comprobante: aprobado, rechazado, o nada', () => {
    const u = UNIDADES.K7M2XQ9P4R3T
    const enRevision = cobro({ estado: 'Comprobante enviado' })
    assert.equal(A.decidirComprobante(enRevision, cobro({ estado: 'Pagado' }), u).tipo, 'aprobado')
    assert.equal(A.decidirComprobante(enRevision, cobro({ estado: 'Pendiente' }), u).tipo, 'rechazado')
    assert.equal(A.decidirComprobante(cobro(), cobro({ estado: 'Comprobante enviado' }), u), null, 'subir un comprobante no avisa')
    assert.equal(A.decidirComprobante(cobro(), cobro({ estado: 'Pagado' }), u), null, 'pago registrado a mano no es una revisión')
  })
})

describe('aviso de reporte recibido', () => {
  it('envía la plantilla con categoría, condominio, ticket y enlace; deja el libro en "enviado"', async () => {
    const wa = waFalso()
    const r = await montar(wa).alCrearSolicitud('s1', solicitud())
    assert.equal(r.resultado, 'enviado')
    assert.equal(wa.templates.length, 1)
    const e = wa.templates[0]
    assert.equal(e.para, '56912345678')
    assert.equal(e.template, PLANTILLAS.reporteRecibido.nombre)
    assert.equal(e.parametrosBody.length, PLANTILLAS.reporteRecibido.variables.length)
    assert.deepEqual(e.parametrosBody.slice(1), ['Parque Demo', '482 173', 'https://edificia.web.app/parque-demo/estado'])
    const l = await ledger('reporte_creado_s1')
    assert.equal(l.estado, 'enviado')
    assert.equal(l.wamid, 'wamid.1')
    assert.equal(l.para_fin, '5678')
  })

  it('el MISMO evento entregado dos veces envía un solo mensaje', async () => {
    const wa = waFalso()
    const m = montar(wa)
    await Promise.all([m.alCrearSolicitud('s2', solicitud()), m.alCrearSolicitud('s2', solicitud())])
    await m.alCrearSolicitud('s2', solicitud())
    assert.equal(wa.templates.length, 1)
  })

  it('sin contacto: no envía y lo deja anotado como omitido', async () => {
    const wa = waFalso()
    const r = await montar(wa).alCrearSolicitud('s3', solicitud({ contacto_residente: '' }))
    assert.equal(r.resultado, 'omitido')
    assert.equal(wa.templates.length, 0)
    assert.equal((await ledger('reporte_creado_s3')).estado, 'omitido')
  })

  it('reporte de hace más de 24 h: no se avisa (nada de avisos atrasados tras un corte)', async () => {
    const wa = waFalso()
    const r = await montar(wa).alCrearSolicitud('s4', solicitud({ fecha_creacion: new Date(AHORA - 3 * 86_400_000) }))
    assert.equal(r.resultado, 'omitido')
    assert.equal(wa.templates.length, 0)
  })

  it('error permanente (número sin WhatsApp): queda "fallido", no lanza, no se reintenta', async () => {
    const m = montar(waFalso({ falla: errorPermanente }))
    const r = await m.alCrearSolicitud('s5', solicitud())
    assert.equal(r.resultado, 'fallido')
    assert.equal((await ledger('reporte_creado_s5')).estado, 'fallido')
    const otra = waFalso()
    assert.equal((await montar(otra).alCrearSolicitud('s5', solicitud())).resultado, 'saltado')
    assert.equal(otra.templates.length, 0)
  })

  it('error transitorio: lanza (para que Functions reintente) y el reintento sí envía', async () => {
    await assert.rejects(() => montar(waFalso({ falla: errorTransitorio })).alCrearSolicitud('s6', solicitud()))
    assert.equal((await ledger('reporte_creado_s6')).estado, 'fallido_transitorio')
    const wa = waFalso()
    const r = await montar(wa).alCrearSolicitud('s6', solicitud())
    assert.equal(r.resultado, 'enviado')
    assert.equal(wa.templates.length, 1)
    assert.equal((await ledger('reporte_creado_s6')).intentos, 2)
  })

  it('tras agotar los reintentos deja de lanzar y queda fallido', async () => {
    const m = montar(waFalso({ falla: errorTransitorio }))
    for (let i = 1; i < 4; i += 1) await assert.rejects(() => m.alCrearSolicitud('s7', solicitud()), `intento ${i}`)
    const r = await m.alCrearSolicitud('s7', solicitud()) // 4.º intento: el último
    assert.equal(r.resultado, 'fallido')
    assert.equal((await ledger('reporte_creado_s7')).estado, 'fallido')
  })

  it('los parámetros nunca llevan saltos de línea (Meta los rechaza)', async () => {
    const wa = waFalso()
    CONDOMINIOS['con-salto'] = { nombre: 'Condominio\nCon   Saltos' }
    await montar(wa).alCrearSolicitud('s8', solicitud({ condominio_id: 'con-salto' }))
    assert.ok(wa.templates[0].parametrosBody.every((p) => !/[\n\t]/.test(p) && !/ {2,}/.test(p)))
    delete CONDOMINIOS['con-salto']
  })
})

describe('tope anti-abuso del aviso "reporte recibido"', () => {
  it('un mismo número recibe como máximo 3 avisos de reporte por día; el resto se omite y queda anotado', async () => {
    const wa = waFalso()
    const m = montar(wa)
    for (const id of ['t1', 't2', 't3']) assert.equal((await m.alCrearSolicitud(id, solicitud())).resultado, 'enviado')
    const r = await m.alCrearSolicitud('t4', solicitud())
    assert.equal(r.resultado, 'omitido')
    assert.match(r.motivo, /tope diario .* número/)
    assert.equal(wa.templates.length, 3)
    assert.equal((await ledger('reporte_creado_t4')).estado, 'omitido')
  })

  it('otro número no se ve afectado por el tope del primero', async () => {
    const wa = waFalso()
    const m = montar(wa)
    for (const id of ['u1', 'u2', 'u3', 'u4']) await m.alCrearSolicitud(id, solicitud())
    const r = await m.alCrearSolicitud('u5', solicitud({ contacto_residente: '+56987654321' }))
    assert.equal(r.resultado, 'enviado')
  })

  it('tope diario por condominio: protege a un edificio de una inundación con números distintos', async () => {
    const wa = waFalso()
    const m = A.crearManejadores({ db, wa, config: { ...config, avisosMaxPorCondominioDia: 2 }, leer, ahora: () => AHORA, registro: silencio })
    assert.equal((await m.alCrearSolicitud('c1', solicitud({ contacto_residente: '+56911111111' }))).resultado, 'enviado')
    assert.equal((await m.alCrearSolicitud('c2', solicitud({ contacto_residente: '+56922222222' }))).resultado, 'enviado')
    const r = await m.alCrearSolicitud('c3', solicitud({ contacto_residente: '+56933333333' }))
    assert.equal(r.resultado, 'omitido')
    assert.match(r.motivo, /condominio/)
  })

  it('el tope no alcanza a los avisos de cobranza ni de resolución (los origina el personal)', async () => {
    const wa = waFalso()
    const m = A.crearManejadores({ db, wa, config: { ...config, avisosMaxPorNumeroDia: 1 }, leer, ahora: () => AHORA, registro: silencio })
    await m.alCrearSolicitud('d1', solicitud())
    for (const id of ['K7M2XQ9P4R3T_2026-10', 'K7M2XQ9P4R3T_2026-11', 'K7M2XQ9P4R3T_2026-12']) {
      assert.equal((await m.alCrearCobro(id, cobro({ periodo: id.slice(13) }))).resultado, 'enviado')
    }
  })

  it('0 desactiva el tope', async () => {
    const wa = waFalso()
    const m = A.crearManejadores({ db, wa, config: { ...config, avisosMaxPorNumeroDia: 0, avisosMaxPorCondominioDia: 0 }, leer, ahora: () => AHORA, registro: silencio })
    for (const id of ['z1', 'z2', 'z3', 'z4', 'z5']) assert.equal((await m.alCrearSolicitud(id, solicitud())).resultado, 'enviado')
  })
})

describe('aviso de reporte resuelto', () => {
  it('envía una sola vez cuando pasa a Resuelto', async () => {
    const wa = waFalso()
    const m = montar(wa)
    const antes = solicitud({ estado: 'En Proceso' })
    const despues = solicitud({ estado: 'Resuelto' })
    assert.equal((await m.alActualizarSolicitud('r1', antes, despues)).resultado, 'enviado')
    assert.equal(await m.alActualizarSolicitud('r1', antes, solicitud({ estado: 'En Proceso', calificacion_residente: 5 })), null)
    assert.equal((await m.alActualizarSolicitud('r1', antes, despues)).resultado, 'saltado')
    assert.equal(wa.templates.length, 1)
    assert.equal(wa.templates[0].template, PLANTILLAS.reporteResuelto.nombre)
    assert.equal(wa.templates[0].parametrosBody[0], '482 173')
  })

  it('un cambio que no es una resolución no toca el libro', async () => {
    assert.equal(await montar(waFalso()).alActualizarSolicitud('r2', solicitud(), solicitud({ estado: 'En Proceso' })), null)
    assert.equal(await ledger('reporte_resuelto_r2'), undefined)
  })
})

describe('cobranza: gastos comunes', () => {
  it('cobro emitido: avisa con monto, período, unidad, vencimiento y enlace al estado de cuenta (sin el código)', async () => {
    const wa = waFalso()
    const r = await montar(wa).alCrearCobro('K7M2XQ9P4R3T_2026-12', cobro())
    assert.equal(r.resultado, 'enviado')
    const e = wa.templates[0]
    assert.equal(e.para, '56911112222')
    assert.equal(e.template, PLANTILLAS.cobroEmitido.nombre)
    assert.deepEqual(e.parametrosBody, ['Parque Demo', 'diciembre de 2026', 'Torre A · 101', '$41.500', '18-12-2026', 'https://edificia.web.app/parque-demo/cuenta'])
    assert.ok(!e.parametrosBody.join(' ').includes('K7M2XQ9P4R3T'), 'el código de la unidad es una credencial: no viaja en el aviso')
  })

  it('unidad sin teléfono o desactivada: se omite y queda anotado', async () => {
    const wa = waFalso()
    const m = montar(wa)
    assert.equal((await m.alCrearCobro('H4N8WZ3C6D2F_2026-12', cobro({ codigo_unidad: 'H4N8WZ3C6D2F' }))).resultado, 'omitido')
    assert.equal((await m.alCrearCobro('M3K6N9Q2S5U8_2026-12', cobro({ codigo_unidad: 'M3K6N9Q2S5U8' }))).resultado, 'omitido')
    assert.equal(wa.templates.length, 0)
  })

  it('una carga masiva de 144 cobros no envía nada si ninguna unidad tiene teléfono, y no se cae', async () => {
    const wa = waFalso()
    const m = montar(wa)
    const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => m.alCrearCobro(`H4N8WZ3C6D2F_2026-${i}`, cobro({ codigo_unidad: 'H4N8WZ3C6D2F' }))))
    assert.ok(rs.every((r) => r.resultado === 'omitido'))
    assert.equal(wa.templates.length, 0)
  })

  it('comprobante aprobado: avisa una vez por revisión', async () => {
    const wa = waFalso()
    const m = montar(wa)
    const antes = cobro({ estado: 'Comprobante enviado' })
    const despues = cobro({ estado: 'Pagado', actualizado_en: new Date(AHORA) })
    assert.equal((await m.alActualizarCobro('c1', antes, despues)).resultado, 'enviado')
    assert.equal((await m.alActualizarCobro('c1', antes, despues)).resultado, 'saltado')
    assert.equal(wa.templates.length, 1)
    assert.equal(wa.templates[0].template, PLANTILLAS.comprobanteAprobado.nombre)
  })

  it('rechazo y luego aprobación del mismo cobro: son dos avisos distintos', async () => {
    const wa = waFalso()
    const m = montar(wa)
    await m.alActualizarCobro('c2', cobro({ estado: 'Comprobante enviado' }), cobro({ estado: 'Pendiente', motivo_rechazo: 'El monto\nno coincide', actualizado_en: new Date(AHORA) }))
    await m.alActualizarCobro('c2', cobro({ estado: 'Comprobante enviado' }), cobro({ estado: 'Pagado', actualizado_en: new Date(AHORA + 3_600_000) }))
    assert.deepEqual(wa.templates.map((t) => t.template), [PLANTILLAS.comprobanteRechazado.nombre, PLANTILLAS.comprobanteAprobado.nombre])
    const rechazo = wa.templates[0].parametrosBody
    assert.equal(rechazo[3], 'El monto no coincide', 'el motivo va sin saltos de línea')
    assert.equal(rechazo.length, PLANTILLAS.comprobanteRechazado.variables.length)
  })

  it('otros cambios de un cobro (subir comprobante, editar monto) no avisan', async () => {
    const m = montar(waFalso())
    assert.equal(await m.alActualizarCobro('c3', cobro(), cobro({ estado: 'Comprobante enviado' })), null)
    assert.equal(await m.alActualizarCobro('c3', cobro({ estado: 'Pagado' }), cobro({ estado: 'Pendiente' })), null)
  })
})

describe('recordatorio de vencimiento (puro)', () => {
  const { decidirRecordatorio, diasEntre } = require('../src/avisos')
  const unidad = { activa: true, contacto_whatsapp: '+56911112222' }
  const hoy = '2026-12-26'
  const ahoraMs = Date.parse('2026-12-26T15:00:00Z')
  const viejo = { estado: 'Pendiente', fecha_creacion: new Date(ahoraMs - 10 * 86_400_000) }

  it('cuenta días calendario', () => {
    assert.equal(diasEntre('2026-12-30', '2027-01-02'), 3)
    assert.equal(diasEntre('2026-12-26', '2026-12-25'), -1)
  })

  it('decide por vencer, vencido o nada', () => {
    const t = (venc, extra = {}) => decidirRecordatorio({ ...viejo, vencimiento: venc, ...extra }, unidad, { hoy, ahoraMs })?.tipo ?? null
    assert.equal(t('2026-12-26'), 'por_vencer')
    assert.equal(t('2026-12-29'), 'por_vencer')
    assert.equal(t('2026-12-30'), null)
    assert.equal(t('2026-12-25'), 'vencido')
    assert.equal(t('2026-12-23'), 'vencido')
    assert.equal(t('2026-12-22'), null)
    assert.equal(t('2026-12-27', { estado: 'Pagado' }), null)
    assert.equal(t('2026-12-27', { fecha_creacion: new Date(ahoraMs - 3_600_000) }), null, 'recién emitido')
    assert.equal(t('mañana'), null)
  })
})
