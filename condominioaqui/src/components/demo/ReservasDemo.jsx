import { CheckCircle2 } from 'lucide-react'
import { fechaCorta, fechaLarga, fechasReservables } from '../../utils/reservas'

// Reservas en la demo "Ver por dentro": todo en memoria, nada toca Firebase.
// A la izquierda reserva el vecino; a la derecha la conserjería ve la lista del día.

export const ESPACIO_DEMO = {
  nombre: 'Quincho',
  descripcion: 'Capacidad 20 personas. Se entrega y se recibe en conserjería.',
  bloques: [{ inicio: '12:00', fin: '16:00' }, { inicio: '18:00', fin: '23:00' }],
}

// Algunos turnos ya tomados por otros vecinos, para que la grilla se vea real.
export function crearReservasDemo(hoy) {
  const [d0, d1, d2, , d4] = fechasReservables(hoy, 6)
  return [
    { id: 'r1', fecha: d0, bloque: 1, unidad: 'Torre B · 304' },
    { id: 'r2', fecha: d1, bloque: 0, unidad: 'Torre A · 702' },
    { id: 'r3', fecha: d2, bloque: 1, unidad: 'Torre B · 110' },
    { id: 'r4', fecha: d4, bloque: 0, unidad: 'Torre A · 205' },
  ]
}

export default function ReservasDemo({ hoy, reservas, fecha, onFecha, onReservar, unidadPropia }) {
  const fechas = fechasReservables(hoy, 6)
  const tomada = (f, b) => reservas.find((r) => r.fecha === f && r.bloque === b)
  const propia = reservas.find((r) => r.unidad === unidadPropia)
  const delDia = reservas.filter((r) => r.fecha === fecha).sort((a, b) => a.bloque - b.bloque)

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-demo="vista-reservas">
      <section className="rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
        <p className="text-xs font-medium uppercase tracking-wide text-tinta-suave">El vecino reserva</p>
        <h3 className="mt-1 font-semibold text-tinta-fuerte">{ESPACIO_DEMO.nombre}</h3>
        <p className="text-sm text-tinta-suave">{ESPACIO_DEMO.descripcion}</p>
        <div className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-1">
          {fechas.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => onFecha(f)}
              aria-pressed={f === fecha}
              className={`min-h-[48px] min-w-[64px] shrink-0 rounded-xl px-2 text-sm capitalize ring-1 ${
                f === fecha ? 'bg-primary text-white ring-primary' : 'bg-white text-tinta ring-borde hover:bg-tinta-fuerte/5'
              }`}
            >
              {f === hoy ? 'Hoy' : fechaCorta(f)}
            </button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {ESPACIO_DEMO.bloques.map((b, i) => {
            const r = tomada(fecha, i)
            const mia = r?.unidad === unidadPropia
            return (
              <button
                key={i}
                type="button"
                disabled={Boolean(r) || Boolean(propia)}
                onClick={() => onReservar(fecha, i)}
                className={`min-h-[52px] rounded-xl px-3 text-sm ring-1 ${
                  mia ? 'bg-green-50 text-green-800 ring-green-200'
                    : r ? 'cursor-not-allowed bg-gray-100 text-gray-400 ring-gray-200'
                      : 'bg-white text-tinta-fuerte ring-borde hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-60'
                }`}
              >
                <span className="block font-mono font-medium">{b.inicio}–{b.fin}</span>
                <span className="block text-xs">{mia ? 'Tu reserva' : r ? 'Reservado' : 'Libre: tocar para reservar'}</span>
              </button>
            )
          })}
        </div>
        {propia && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-800">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
            Listo: quincho reservado el {fechaLarga(propia.fecha)}. Nadie más puede tomar ese turno.
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-borde bg-white p-5 shadow-tarjeta">
        <p className="text-xs font-medium uppercase tracking-wide text-tinta-suave">La conserjería lo ve al instante</p>
        <h3 className="mt-1 font-semibold first-letter:uppercase text-tinta-fuerte">{fecha === hoy ? 'Hoy · ' : ''}{fechaLarga(fecha)}</h3>
        {delDia.length === 0 ? (
          <p className="mt-3 text-sm text-tinta-suave">Sin reservas este día.</p>
        ) : (
          <ul className="mt-3 divide-y divide-borde">
            {delDia.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="font-mono text-tinta-fuerte">{ESPACIO_DEMO.bloques[r.bloque].inicio}–{ESPACIO_DEMO.bloques[r.bloque].fin}</span>
                <span className="text-tinta">{ESPACIO_DEMO.nombre}</span>
                <span className={`ml-auto ${r.unidad === unidadPropia ? 'font-semibold text-green-700' : 'text-tinta-suave'}`}>{r.unidad}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
