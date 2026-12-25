// Contacto comercial de Edificia. Lo usan la portada y el final de la demo, para que el
// mensaje prellenado sea el mismo en los dos lugares.
//
// VITE_DEMO_CONTACTO_URL define el destino (https:// o mailto:; nada de javascript: ni datos).
// Si es un enlace de WhatsApp, el texto prellenado se fija acá y no en la variable: así el
// mensaje es de Edificia aunque la variable conserve uno antiguo, y se cambia con un commit.

export const MENSAJE_CONTACTO = 'Hola, quiero una demo de Edificia para mi edificio.'
const WHATSAPP_COMERCIAL = '56986541306'

function porDefecto() {
  return `https://wa.me/${WHATSAPP_COMERCIAL}?text=${encodeURIComponent(MENSAJE_CONTACTO)}`
}

// conDefecto=true: la portada nunca se publica sin contacto (cae al WhatsApp comercial).
// conDefecto=false: la demo oculta el botón si no hay contacto configurado.
export function resolverContacto(crudo, { conDefecto = true } = {}) {
  if (/^mailto:/.test(crudo ?? '')) return crudo
  if (/^https:\/\//.test(crudo ?? '')) {
    try {
      const url = new URL(crudo)
      if (url.hostname === 'wa.me') url.searchParams.set('text', MENSAJE_CONTACTO)
      return url.toString()
    } catch {
      // URL mal formada: se trata como no configurada.
    }
  }
  return conDefecto ? porDefecto() : null
}

export const CONTACTO = resolverContacto(import.meta.env.VITE_DEMO_CONTACTO_URL)
export const CONTACTO_DEMO = resolverContacto(import.meta.env.VITE_DEMO_CONTACTO_URL, { conDefecto: false })
