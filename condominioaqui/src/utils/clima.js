// Códigos WMO de Open-Meteo → texto en español e ícono. Función pura: se prueba sin red.
// https://open-meteo.com/en/docs (campo weather_code)

const GRUPOS = [
  { codigos: [0], texto: 'Despejado', icono: 'sol' },
  { codigos: [1, 2], texto: 'Parcialmente nublado', icono: 'parcial' },
  { codigos: [3], texto: 'Nublado', icono: 'nube' },
  { codigos: [45, 48], texto: 'Niebla', icono: 'niebla' },
  { codigos: [51, 53, 55, 56, 57], texto: 'Llovizna', icono: 'lluvia' },
  { codigos: [61, 63, 65, 66, 67, 80, 81, 82], texto: 'Lluvia', icono: 'lluvia' },
  { codigos: [71, 73, 75, 77, 85, 86], texto: 'Nieve', icono: 'nieve' },
  { codigos: [95, 96, 99], texto: 'Tormenta', icono: 'tormenta' },
]

export function describirClima(codigo, esDia = true) {
  const grupo = GRUPOS.find((g) => g.codigos.includes(Number(codigo)))
  if (!grupo) return { texto: 'Sin datos', icono: 'nube' }
  // De noche, el sol y el "parcial" se muestran como luna.
  if (!esDia && (grupo.icono === 'sol' || grupo.icono === 'parcial')) {
    return { texto: grupo.icono === 'sol' ? 'Despejado' : grupo.texto, icono: grupo.icono === 'sol' ? 'luna' : 'parcial-noche' }
  }
  return { texto: grupo.texto, icono: grupo.icono }
}

// Open-Meteo entrega la temperatura con decimales; en pantalla va entera ("18°").
export function formatearTemperatura(valor) {
  if (typeof valor !== 'number' || Number.isNaN(valor)) return '—'
  return `${Math.round(valor)}°`
}

// Hora en Chile continental, sin depender de la zona del computador.
export function partesDeHora(fecha = new Date(), zona = 'America/Santiago') {
  const partes = new Intl.DateTimeFormat('es-CL', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: zona,
  }).formatToParts(fecha)
  const dato = (tipo) => partes.find((p) => p.type === tipo)?.value ?? '00'
  const hora = dato('hour') === '24' ? '00' : dato('hour')
  return { hora, minutos: dato('minute'), segundos: dato('second') }
}

export function direccionCompleta(condominio) {
  const direccion = (condominio?.direccion || '').trim()
  const comuna = (condominio?.comuna || '').trim()
  return [direccion, comuna].filter(Boolean).join(', ')
}
