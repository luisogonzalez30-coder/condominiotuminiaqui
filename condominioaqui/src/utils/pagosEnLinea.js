// Proveedores del pago en línea: la parte sin Firebase ni import.meta, probada con Node.
//
// VITE_PAGOS_EN_LINEA es una lista separada por coma ("mercadopago", "khipu" o los dos). Lo que
// no esté acá se ignora: un nombre mal escrito no debe dibujar un botón que no funciona.

export const PROVEEDORES_PAGO = Object.freeze({
  mercadopago: {
    nombre: 'Mercado Pago',
    detalle: 'Tarjeta de crédito, débito o saldo Mercado Pago',
    enlace: /^https:\/\/([a-z0-9-]+\.)*mercadopago\.(cl|com)\//,
  },
  khipu: {
    nombre: 'Khipu',
    detalle: 'Transferencia desde tu banco, sin salir de tu cuenta',
    enlace: /^https:\/\/([a-z0-9-]+\.)*khipu\.com\//,
  },
})

export function leerProveedores(texto) {
  const pedidos = String(texto || '').split(',').map((p) => p.trim().toLowerCase()).filter(Boolean)
  return [...new Set(pedidos)].filter((p) => Object.hasOwn(PROVEEDORES_PAGO, p))
}

// Los botones del estado de cuenta: con un solo proveedor no hace falta explicar cuál es cuál.
export function botonesDePago(proveedores) {
  return proveedores.map((id) => ({
    id,
    nombre: PROVEEDORES_PAGO[id].nombre,
    detalle: proveedores.length > 1 ? PROVEEDORES_PAGO[id].detalle : null,
  }))
}

export function nombreProveedor(id) {
  return Object.hasOwn(PROVEEDORES_PAGO, id || '') ? PROVEEDORES_PAGO[id].nombre : null
}
