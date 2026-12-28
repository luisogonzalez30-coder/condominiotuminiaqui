import { useId, useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { enlaceWhatsApp } from '../../utils/contacto'

// Calculadora del bloque de precio. Usa SOLO el ancla que fijó el dueño del producto el
// 25-dic-2026: desde $65.000 CLP + IVA al mes por edificio, y evaluación especial desde 5
// edificios. Para 5 o más no muestra un total: ahí el precio lo arma la propuesta.
// El IVA en Chile es 19 %; el monto con IVA se redondea al peso.

export const PRECIO_POR_EDIFICIO = 65000
const IVA = 0.19
const DESDE_ESPECIAL = 5
const MAXIMO = 12

const pesos = (n) => `$${Math.round(n).toLocaleString('es-CL')}`

export function calcularPrecio(edificios) {
  if (edificios >= DESDE_ESPECIAL) return { especial: true }
  const neto = PRECIO_POR_EDIFICIO * edificios
  return { especial: false, neto, conIva: Math.round(neto * (1 + IVA)) }
}

export default function CalculadoraPrecio() {
  const [edificios, setEdificios] = useState(1)
  const id = useId()
  const precio = calcularPrecio(edificios)
  const mensaje = precio.especial
    ? `Hola, administro ${edificios === MAXIMO ? `${MAXIMO} o más` : edificios} edificios y quiero la evaluación especial de Edificia.`
    : `Hola, quiero cotizar Edificia para ${edificios} ${edificios === 1 ? 'edificio' : 'edificios'}.`

  return (
    <div className="cristal relative mx-auto mt-10 max-w-xl rounded-3xl p-6 text-left">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-white">
          ¿Cuántos edificios administras?
        </label>
        <output htmlFor={id} className="text-2xl font-semibold tabular-nums tracking-tight text-white">
          {edificios === MAXIMO ? `${MAXIMO}+` : edificios}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min="1"
        max={MAXIMO}
        step="1"
        value={edificios}
        onChange={(e) => setEdificios(Number(e.target.value))}
        className="rango-edificia mt-4 w-full"
        style={{ '--avance': `${((edificios - 1) / (MAXIMO - 1)) * 100}%` }}
        aria-valuetext={`${edificios} ${edificios === 1 ? 'edificio' : 'edificios'}`}
      />
      {/* Marcas bajo la pista, en la posición real de cada valor (el tirador mide 22 px). */}
      <div className="relative mx-[11px] mt-1 h-4 text-[11px] text-white/40" aria-hidden="true">
        {[1, DESDE_ESPECIAL, MAXIMO].map((v) => (
          <span key={v} className="absolute -translate-x-1/2" style={{ left: `${((v - 1) / (MAXIMO - 1)) * 100}%` }}>
            {v === MAXIMO ? `${MAXIMO}+` : v}
          </span>
        ))}
      </div>

      <div className="mt-6 min-h-[84px] border-t border-white/10 pt-5" aria-live="polite">
        {precio.especial ? (
          <div key="especial" className="panel-entra">
            <p className="text-xl font-semibold tracking-tight text-white">Evaluación especial</p>
            <p className="mt-1.5 text-sm leading-relaxed text-white/60">
              Desde {DESDE_ESPECIAL} edificios armamos una propuesta para tu cartera completa.
            </p>
          </div>
        ) : (
          <div key="precio" className="panel-entra">
            <p className="text-xl font-semibold tabular-nums tracking-tight text-white">
              Desde {pesos(precio.neto)} CLP + IVA <span className="text-sm font-normal text-white/55">al mes</span>
            </p>
            <p className="mt-1.5 text-sm text-white/55">
              {edificios} × {pesos(PRECIO_POR_EDIFICIO)} · con IVA (19 %): <span className="tabular-nums text-white/80">{pesos(precio.conIva)}</span>
            </p>
          </div>
        )}
      </div>

      <a
        href={enlaceWhatsApp(mensaje)}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-white px-6 text-[15px] font-medium text-noche shadow-[0_8px_30px_-10px_rgb(0_0_0/0.6)] transition duration-300 hover:bg-papel active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-bronce/60 focus-visible:ring-offset-2 focus-visible:ring-offset-noche"
      >
        <MessageCircle size={18} aria-hidden="true" /> {precio.especial ? 'Pedir evaluación especial' : 'Pedir cotización'}
      </a>
    </div>
  )
}
