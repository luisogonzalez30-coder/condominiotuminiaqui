// Interés por mora (Ley 21.442 art. 7°) y etapas de cobranza.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  capitalDe, diasEntre, esCuotaVencida, etapaDe, interesDeCobro, interesMoraParaPeriodo, leerConfigMora,
  leerTasa, morososDelEdificio, resumenMorosidad, sumarDias, textoAvisoMoroso, tiposGestionPara,
} from '../src/utils/cobranza.js'

const config = { tasaMensual: 1.5, diasGracia: 0, vigenteDesde: null }
const cobro = (extra) => ({ periodo: '2026-10', monto: 100_000, vencimiento: '2026-10-10', estado: 'Pendiente', unidad_etiqueta: 'Torre A · 101', ...extra })

describe('fechas', () => {
  test('suma y resta días sin pasar por la zona horaria', () => {
    assert.equal(sumarDias('2026-02-27', 2), '2026-03-01')
    assert.equal(sumarDias('2026-12-31', 1), '2027-01-01')
    assert.equal(diasEntre('2026-10-10', '2026-11-09'), 30)
  })
})

describe('configuración', () => {
  test('la tasa se lee con coma o punto y no acepta un error de tipeo', () => {
    assert.equal(leerTasa('1,5'), 1.5)
    assert.equal(leerTasa('1.5%'), 1.5)
    assert.equal(leerTasa('15'), null, '15% mensual es un error de tipeo, no una tasa')
    assert.equal(leerTasa('0'), null)
    assert.equal(leerTasa('abc'), null)
  })

  test('sin una tasa válida el edificio no cobra interés', () => {
    assert.equal(leerConfigMora(undefined), null)
    assert.equal(leerConfigMora({ tasa_mora_mensual: 0 }), null)
    assert.equal(leerConfigMora({ tasa_mora_mensual: 9 }), null)
    assert.deepEqual(leerConfigMora({ tasa_mora_mensual: 1.2, dias_gracia: 5, vigente_desde: '2026-12-01' }), { tasaMensual: 1.2, diasGracia: 5, vigenteDesde: '2026-12-01' })
    assert.deepEqual(leerConfigMora({ tasa_mora_mensual: 1.2, dias_gracia: 99 }), { tasaMensual: 1.2, diasGracia: 0, vigenteDesde: null })
  })
})

describe('interés de un cobro', () => {
  test('interés simple desde el día siguiente al vencimiento', () => {
    // 100.000 × 1,5% × 30/30 = 1.500
    assert.deepEqual(interesDeCobro(cobro(), { hasta: '2026-11-09', config }), { dias: 30, interes: 1500 })
    assert.deepEqual(interesDeCobro(cobro(), { hasta: '2026-10-10', config }), { dias: 0, interes: 0 })
  })

  test('los días de gracia corren el inicio', () => {
    assert.deepEqual(interesDeCobro(cobro(), { hasta: '2026-11-09', config: { ...config, diasGracia: 10 } }), { dias: 20, interes: 1000 })
  })

  test('el interés ya cobrado no genera interés', () => {
    assert.equal(capitalDe(cobro({ monto: 101_500, interes_mora: 1500 })), 100_000)
    assert.equal(interesDeCobro(cobro({ monto: 101_500, interes_mora: 1500 }), { hasta: '2026-11-09', config }).interes, 1500)
  })

  test('un cobro pagado tarde corre hasta el día del pago; uno en revisión no corre', () => {
    assert.equal(interesDeCobro(cobro({ estado: 'Pagado', pagado_el: '2026-10-25' }), { hasta: '2026-11-30', config }).dias, 15)
    assert.equal(interesDeCobro(cobro({ estado: 'Pagado', pagado_el: '2026-10-05' }), { hasta: '2026-11-30', config }).interes, 0)
    assert.equal(interesDeCobro(cobro({ estado: 'Comprobante enviado' }), { hasta: '2026-11-30', config }).interes, 0)
  })
})

describe('interés para el cobro del mes', () => {
  test('suma la mora de los meses anteriores de la unidad hasta hoy', () => {
    const cobros = [cobro(), cobro({ periodo: '2026-11', vencimiento: '2026-11-10' }), cobro({ periodo: '2026-12', vencimiento: '2026-12-10' })]
    const r = interesMoraParaPeriodo(cobros, { periodo: '2026-12', hoy: '2026-11-25', config })
    // Octubre: 46 días → 2.300; noviembre: 15 días → 750. Diciembre no es anterior.
    assert.equal(r.total, 3050)
    assert.deepEqual(r.detalle.map((d) => d.periodo), ['2026-10', '2026-11'])
    assert.equal(r.corte, '2026-11-25')
  })

  test('el corte del mes anterior impide cobrar dos veces los mismos días', () => {
    const cobros = [
      cobro(),
      cobro({ periodo: '2026-12', vencimiento: '2026-12-10', monto: 102_300, interes_mora: 2300, mora_hasta: '2026-11-25' }),
    ]
    const r = interesMoraParaPeriodo(cobros, { periodo: '2027-01', hoy: '2026-12-25', config })
    // Octubre desde el 25-nov: 30 días → 1.500; diciembre: 15 días sobre 100.000 → 750.
    assert.equal(r.total, 2250)
  })

  test('encender el interés no cobra hacia atrás', () => {
    const r = interesMoraParaPeriodo([cobro()], { periodo: '2026-12', hoy: '2026-11-25', config: { ...config, vigenteDesde: '2026-11-20' } })
    assert.equal(r.total, 250) // 5 días
  })

  test('sin configuración no hay interés ni corte', () => {
    assert.deepEqual(interesMoraParaPeriodo([cobro()], { periodo: '2026-12', hoy: '2026-11-25', config: null }), { total: 0, detalle: [], corte: null })
  })
})

describe('etapas de cobranza', () => {
  test('la etapa sube con las cuotas vencidas y, para el aviso, con los días', () => {
    assert.equal(etapaDe({ cuotasVencidas: 0, diasAtraso: 0 }), 0)
    assert.equal(etapaDe({ cuotasVencidas: 1, diasAtraso: 10 }), 1)
    assert.equal(etapaDe({ cuotasVencidas: 1, diasAtraso: 40 }), 2)
    assert.equal(etapaDe({ cuotasVencidas: 2, diasAtraso: 20 }), 2)
    assert.equal(etapaDe({ cuotasVencidas: 3, diasAtraso: 70 }), 3, 'tres cuotas: el comité puede acordar la suspensión')
    assert.equal(etapaDe({ cuotasVencidas: 6, diasAtraso: 160 }), 4)
    assert.equal(etapaDe({ cuotasVencidas: 2, diasAtraso: 200 }), 4)
  })

  test('agrupa por unidad, ignora lo que está en revisión o por vencer, y ordena por gravedad', () => {
    const hoy = '2026-12-27'
    const cobros = [
      cobro({ unidad_etiqueta: 'Torre A · 101', periodo: '2026-11', vencimiento: '2026-11-10' }),
      cobro({ unidad_etiqueta: 'Torre B · 202', periodo: '2026-09', vencimiento: '2026-09-10' }),
      cobro({ unidad_etiqueta: 'Torre B · 202', periodo: '2026-10', vencimiento: '2026-10-10' }),
      cobro({ unidad_etiqueta: 'Torre B · 202', periodo: '2026-11', vencimiento: '2026-11-10' }),
      cobro({ unidad_etiqueta: 'Torre C · 303', estado: 'Comprobante enviado' }),
      cobro({ unidad_etiqueta: 'Torre D · 404', periodo: '2027-01', vencimiento: '2027-01-10' }),
    ]
    const gestiones = [{ unidad_etiqueta: 'Torre B · 202', tipo: 'escalado_comite', creado_en: new Date('2026-12-20') }]
    const m = morososDelEdificio(cobros, { hoy, gestiones })
    assert.deepEqual(m.map((x) => x.unidad_etiqueta), ['Torre B · 202', 'Torre A · 101'])
    assert.equal(m[0].cuotasVencidas, 3)
    assert.equal(m[0].deuda, 300_000)
    assert.equal(m[0].etapa, 3)
    assert.equal(m[0].escaladaAlComite, true)
    assert.equal(m[0].ultimaGestion.tipo, 'escalado_comite')
    assert.equal(m[1].escaladaAlComite, false)
    assert.equal(esCuotaVencida(cobro({ vencimiento: hoy }), hoy), false, 'vence hoy: todavía no está vencido')
    const r = resumenMorosidad(m)
    assert.equal(r.unidades, 2)
    assert.equal(r.conSuspensionPosible, 1)
    assert.deepEqual(r.porEtapa, [0, 0, 1, 1, 0])
  })

  test('el comité solo anota acuerdos y observaciones; la administración, el resto', () => {
    assert.deepEqual(tiposGestionPara('COMITE').map((t) => t.id), ['acuerdo_comite', 'observacion_comite'])
    assert.ok(tiposGestionPara('ADMINISTRADOR').some((t) => t.id === 'convenio'))
    assert.deepEqual(tiposGestionPara('CONSERJERIA'), [])
  })

  test('el aviso dice la deuda, los meses y ofrece convenio desde la etapa 2', () => {
    const m = morososDelEdificio([cobro(), cobro({ periodo: '2026-11', vencimiento: '2026-11-10' })], { hoy: '2026-12-27' })[0]
    const texto = textoAvisoMoroso({ edificio: 'Los Alerces', moroso: m, enlaceCuenta: 'https://edificia.web.app/x/cuenta?c=ABC', formatearMonto: (n) => `$${n}`, etiquetaPeriodo: (p) => p })
    assert.match(texto, /2 cuotas vencidas/)
    assert.match(texto, /\$200000/)
    assert.match(texto, /convenio/)
    assert.match(texto, /cuenta\?c=ABC/)
  })
})
