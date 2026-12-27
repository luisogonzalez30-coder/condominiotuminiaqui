// Los proveedores de pago que enciende VITE_PAGOS_EN_LINEA y los enlaces que se aceptan.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PROVEEDORES_PAGO, botonesDePago, leerProveedores, nombreProveedor } from '../src/utils/pagosEnLinea.js'

test('leerProveedores acepta mercadopago y khipu, en cualquier orden y sin repetir', () => {
  assert.deepEqual(leerProveedores('mercadopago'), ['mercadopago'])
  assert.deepEqual(leerProveedores('khipu, MercadoPago'), ['khipu', 'mercadopago'])
  assert.deepEqual(leerProveedores('khipu,khipu'), ['khipu'])
  assert.deepEqual(leerProveedores('paypal,,__proto__,constructor'), [])
  assert.deepEqual(leerProveedores(undefined), [])
})

test('con un proveedor el botón no explica; con dos, cada uno dice qué es', () => {
  assert.deepEqual(botonesDePago(['khipu']), [{ id: 'khipu', nombre: 'Khipu', detalle: null }])
  const dos = botonesDePago(['mercadopago', 'khipu'])
  assert.equal(dos.length, 2)
  assert.match(dos[1].detalle, /Transferencia/)
  assert.deepEqual(botonesDePago([]), [])
})

test('los enlaces aceptados son solo de cada proveedor', () => {
  assert.match('https://khipu.com/payment/info/abc', PROVEEDORES_PAGO.khipu.enlace)
  assert.doesNotMatch('https://khipu.com.evil.example/pagar', PROVEEDORES_PAGO.khipu.enlace)
  assert.doesNotMatch('http://khipu.com/payment/info/abc', PROVEEDORES_PAGO.khipu.enlace)
  assert.doesNotMatch('https://www.mercadopago.cl/x', PROVEEDORES_PAGO.khipu.enlace)
  assert.match('https://www.mercadopago.cl/checkout/v1/redirect', PROVEEDORES_PAGO.mercadopago.enlace)
})

test('nombreProveedor no inventa nombres', () => {
  assert.equal(nombreProveedor('khipu'), 'Khipu')
  assert.equal(nombreProveedor(undefined), null)
  assert.equal(nombreProveedor('toString'), null)
})
