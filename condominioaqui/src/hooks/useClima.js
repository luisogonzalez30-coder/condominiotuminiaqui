import { useEffect, useState } from 'react'

// Clima actual de una comuna chilena con Open-Meteo (gratis, sin clave, con CORS).
// Dos pasos: geocodificar el nombre de la comuna y pedir el clima de esas coordenadas.
// Se guarda en sessionStorage 15 min para no repetir la consulta en cada pantalla del panel.
// Si algo falla, devuelve null y la barra simplemente no muestra el clima: nunca inventa un dato.

const VIGENCIA_MS = 15 * 60 * 1000

function leerCache(clave) {
  try {
    const bruto = sessionStorage.getItem(clave)
    if (!bruto) return null
    const { guardado, datos } = JSON.parse(bruto)
    return Date.now() - guardado < VIGENCIA_MS ? datos : null
  } catch { return null }
}
function guardarCache(clave, datos) {
  try { sessionStorage.setItem(clave, JSON.stringify({ guardado: Date.now(), datos })) } catch { /* sin caché */ }
}

async function consultar(comuna) {
  const geo = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(comuna)}&count=1&language=es&countryCode=CL`,
  ).then((r) => (r.ok ? r.json() : Promise.reject(new Error('geocodificación'))))
  const lugar = geo.results?.[0]
  if (!lugar) return null
  const clima = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${lugar.latitude}&longitude=${lugar.longitude}` +
    '&current=temperature_2m,weather_code,is_day&timezone=auto',
  ).then((r) => (r.ok ? r.json() : Promise.reject(new Error('clima'))))
  const actual = clima.current
  if (!actual) return null
  return { temperatura: actual.temperature_2m, codigo: actual.weather_code, esDia: actual.is_day === 1 }
}

export function useClima(comuna) {
  const [clima, setClima] = useState(null)

  useEffect(() => {
    const nombre = (comuna || '').trim()
    if (!nombre) { setClima(null); return undefined }
    const clave = `clima:${nombre.toLowerCase()}`
    let cancelado = false

    const cargar = async () => {
      const guardado = leerCache(clave)
      if (guardado) { setClima(guardado); return }
      try {
        const datos = await consultar(nombre)
        if (cancelado || !datos) return
        guardarCache(clave, datos)
        setClima(datos)
      } catch { /* sin red: la barra sigue sin clima */ }
    }

    cargar()
    const cada = setInterval(cargar, VIGENCIA_MS)
    return () => { cancelado = true; clearInterval(cada) }
  }, [comuna])

  return clima
}
