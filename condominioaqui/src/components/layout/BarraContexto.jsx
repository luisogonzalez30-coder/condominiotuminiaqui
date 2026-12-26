import { useEffect, useState } from 'react'
import { Cloud, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, MapPin, Moon, Sun } from 'lucide-react'
import { useClima } from '../../hooks/useClima'
import { describirClima, direccionCompleta, formatearTemperatura, partesDeHora } from '../../utils/clima'

// Reloj, clima y dirección del edificio en el encabezado del panel (solo pantallas anchas, ≥1280 px:
// en el resto el encabezado ya está lleno). Solo muestra lo que existe: sin `comuna` no
// hay clima y sin `direccion` no hay línea de ubicación. No se inventa ninguno de los dos.

const ICONOS = {
  sol: Sun, luna: Moon, parcial: CloudSun, 'parcial-noche': CloudMoon, nube: Cloud,
  niebla: CloudFog, lluvia: CloudRain, nieve: CloudSnow, tormenta: CloudLightning,
}

function Reloj() {
  const [ahora, setAhora] = useState(() => partesDeHora())
  useEffect(() => {
    const cada = setInterval(() => setAhora(partesDeHora()), 1000)
    return () => clearInterval(cada)
  }, [])
  const progreso = (Number(ahora.segundos) / 60) * 100
  return (
    <div className="relative" role="timer" aria-label={`${ahora.hora}:${ahora.minutos}`}>
      <div className="flex items-baseline gap-0.5 font-bold tabular-nums leading-none">
        <span className="bg-gradient-to-br from-tinta-fuerte to-primary bg-clip-text text-2xl text-transparent">{ahora.hora}</span>
        <span className="animate-parpadeo text-2xl text-primary" aria-hidden="true">:</span>
        <span className="bg-gradient-to-br from-tinta-fuerte to-primary bg-clip-text text-2xl text-transparent">{ahora.minutos}</span>
        <span className="ml-1 text-xs font-semibold text-tinta-suave" aria-hidden="true">{ahora.segundos}</span>
      </div>
      {/* Barra de segundos: da sensación de reloj vivo sin distraer. */}
      <div className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-primary/10" aria-hidden="true">
        <div className="h-full rounded-full bg-primary/60 transition-[width] duration-1000 ease-linear" style={{ width: `${progreso}%` }} />
      </div>
    </div>
  )
}

export default function BarraContexto({ condominio }) {
  const clima = useClima(condominio?.comuna)
  const direccion = direccionCompleta(condominio)
  const descripcion = clima ? describirClima(clima.codigo, clima.esDia) : null
  const Icono = descripcion ? ICONOS[descripcion.icono] || Cloud : null

  return (
    <div className="hidden shrink-0 items-center gap-3 rounded-2xl bg-white/70 px-3.5 py-1.5 shadow-tarjeta ring-1 ring-borde backdrop-blur xl:flex">
      {direccion && (
        <div className="flex max-w-[13rem] items-center gap-2 text-sm text-tinta">
          <MapPin size={16} className="shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate" title={direccion}>{direccion}</span>
        </div>
      )}
      {descripcion && (
        <>
          {direccion && <span className="h-8 w-px bg-borde" aria-hidden="true" />}
          <div className="flex items-center gap-2" title={descripcion.texto}>
            <Icono size={26} className="text-primary" aria-hidden="true" />
            <div className="leading-tight">
              <p className="text-lg font-bold tabular-nums text-tinta-fuerte">{formatearTemperatura(clima.temperatura)}</p>
              <p className="hidden text-[11px] text-tinta-suave 2xl:block">{descripcion.texto}</p>
            </div>
          </div>
        </>
      )}
      {(direccion || descripcion) && <span className="h-8 w-px bg-borde" aria-hidden="true" />}
      <Reloj />
    </div>
  )
}
