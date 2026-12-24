// node --test pruebas/atencion-hoy.test.mjs   (sin emulador: lógica pura)
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { resumenAtencion } from '../src/utils/atencionHoy.js'

const HOY = '2026-12-24'

describe('resumenAtencion', () => {
  test('sin nada pendiente no hay tarjetas', () => {
    assert.deepEqual(resumenAtencion({ cobrosPendientes: [], sinRespaldoLey: 0, hoy: HOY }), [])
  })

  test('cuenta comprobantes por revisar y cobros vencidos con su monto', () => {
    const items = resumenAtencion({
      hoy: HOY,
      cobrosPendientes: [
        { estado: 'Comprobante enviado', monto: 50000, vencimiento: '2026-12-10' },
        { estado: 'Pendiente', monto: 40000, vencimiento: '2026-12-10' },
        { estado: 'Pendiente', monto: 35000, vencimiento: '2026-12-05' },
        { estado: 'Pendiente', monto: 99999, vencimiento: '2026-12-30' },
      ],
    })
    assert.deepEqual(items.map((i) => [i.id, i.cantidad]), [['comprobantes', 1], ['vencidos', 2]])
    assert.equal(items.find((i) => i.id === 'vencidos').monto, 75000)
  })

  test('un comprobante en revisión vencido cuenta como por revisar, no como vencido', () => {
    const items = resumenAtencion({
      hoy: HOY,
      cobrosPendientes: [{ estado: 'Comprobante enviado', monto: 1000, vencimiento: '2026-01-01' }],
    })
    assert.deepEqual(items.map((i) => i.id), ['comprobantes'])
  })

  test('la Ley 21.442 aparece cuando hay obligaciones sin respaldo', () => {
    const items = resumenAtencion({ hoy: HOY, sinRespaldoLey: 3 })
    assert.deepEqual(items, [{ id: 'ley', cantidad: 3, to: '/panel/cumplimiento', tono: 'critico' }])
  })

  test('un monto no numérico no rompe la suma', () => {
    const items = resumenAtencion({
      hoy: HOY,
      cobrosPendientes: [{ estado: 'Pendiente', monto: undefined, vencimiento: '2026-12-01' }],
    })
    assert.equal(items[0].monto, 0)
  })
})
