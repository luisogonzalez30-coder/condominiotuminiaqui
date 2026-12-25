// Contacto comercial de Edificia. Un solo lugar para el número y el correo, porque
// antes cada página armaba su enlace y el sitio publicado terminó llevando a un
// número y una marca viejos (una variable de GitHub pisaba al código).
//
// El número va FIJO en el código a propósito: es el WhatsApp de ventas, no una
// configuración por ambiente, y que viva acá hace que un PR lo muestre si cambia.
// Sin imports: se puede probar con Node directo.

export const WHATSAPP_COMERCIAL = '56986541306'
export const CORREO_CONTACTO = 'contacto@log-inspa.cl'
export const EMPRESA = 'LOG-IN Soluciones Integrales SpA'

export const MENSAJE_DEMO = 'Hola, quiero una demo de Edificia para mi edificio.'
export const MENSAJE_COTIZACION = 'Hola, quiero cotizar Edificia. Mi condominio tiene ___ unidades.'
export const MENSAJE_DESDE_DEMO = 'Hola, recorrí la demo de Edificia y quiero verla funcionando en mi edificio.'

export function enlaceWhatsApp(mensaje = MENSAJE_DEMO) {
  return `https://wa.me/${WHATSAPP_COMERCIAL}?text=${encodeURIComponent(mensaje)}`
}
