import { useMemo, useState } from 'react'
import { Copy, KeyRound, MessageCircle, Phone, Power, Search, ShieldAlert, Upload } from 'lucide-react'
import { cambiarActividadUnidad, generarCodigosFaltantes, unidadesSinCodigo } from '../../services/gastosComunesService'
import { formatearCodigo } from '../../utils/codigoUnidad'
import { enlaceDeCuenta } from '../../utils/gastosComunes'
import { descargarCsv } from '../../utils/descargarCsv'
import { formatearWhatsapp } from '../../utils/telefono'
import Boton from '../common/Boton'
import ModalCargaResidentes from './ModalCargaResidentes'

// Los códigos de acceso: uno por unidad, que el administrador le entrega a cada
// propietario o arrendatario. El código ES la llave del estado de cuenta (ver
// firestore.rules), así que esta pantalla trata los códigos como contraseñas.

const porEtiqueta = (a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es', { numeric: true })

async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto)
    return true
  } catch {
    // Sin permiso de portapapeles (HTTP, navegador antiguo): se le muestra el
    // texto para que lo copie a mano, en vez de fallar sin decir nada.
    window.prompt('Copia el enlace:', texto)
    return false
  }
}

export default function PanelUnidades({ condominio, unidades, uid }) {
  const [busqueda, setBusqueda] = useState('')
  const [verInactivas, setVerInactivas] = useState(false)
  const [aviso, setAviso] = useState(null)
  const [error, setError] = useState(null)
  const [cargando, setCargando] = useState(false)

  const faltantes = useMemo(() => unidadesSinCodigo(condominio, unidades), [condominio, unidades])
  const activas = unidades.filter((u) => u.activa).length
  const conTelefono = unidades.filter((u) => u.activa && u.contacto_whatsapp).length

  const visibles = useMemo(() => {
    const texto = busqueda.trim().toLowerCase()
    return unidades
      .filter((u) => (verInactivas || u.activa) && (!texto || u.etiqueta.toLowerCase().includes(texto)))
      .sort(porEtiqueta)
  }, [unidades, busqueda, verInactivas])

  const enlace = (u) => enlaceDeCuenta(window.location.origin, condominio.id, u.codigo)

  async function generar() {
    setError(null)
    try {
      const n = await generarCodigosFaltantes({ condominio, unidades, uid })
      setAviso(`Se crearon ${n} ${n === 1 ? 'código' : 'códigos'}.`)
    } catch (err) {
      console.error('[PanelUnidades] Error al generar códigos:', err)
      setError('No se pudieron crear los códigos. Intenta de nuevo.')
    }
  }

  async function alternar(u) {
    setError(null)
    if (u.activa && !window.confirm(`¿Desactivar el código de ${u.etiqueta}? Quien lo tenga dejará de ver su cuenta.`)) return
    try {
      await cambiarActividadUnidad(u.codigo, !u.activa)
    } catch (err) {
      console.error('[PanelUnidades] Error al cambiar el código:', err)
      setError('No se pudo cambiar el estado del código.')
    }
  }

  async function copiarEnlace(u) {
    if (await copiar(enlace(u))) setAviso(`Enlace de ${u.etiqueta} copiado.`)
  }

  function mensajeWhatsApp(u) {
    const texto =
      `Hola, este es tu enlace personal para ver y pagar los gastos comunes de ${condominio.nombre} (${u.etiqueta}):\n` +
      `${enlace(u)}\n` +
      `Es solo para tu unidad: no lo compartas.`
    return `https://wa.me/?text=${encodeURIComponent(texto)}`
  }

  function descargar() {
    descargarCsv(
      `codigos-${condominio.id}.csv`,
      ['Unidad', 'Código', 'Enlace'],
      unidades.filter((u) => u.activa).sort(porEtiqueta).map((u) => [u.etiqueta, formatearCodigo(u.codigo), enlace(u)]),
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <ShieldAlert size={18} className="mt-0.5 shrink-0" />
        <span>
          Cada código es la llave del estado de cuenta de esa unidad. Entrégalo solo a su propietario o arrendatario,
          y trata la planilla de códigos como una lista de contraseñas. Si uno se filtra, desactívalo y emite otro.
        </span>
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-tinta-suave">
          <strong className="text-tinta-fuerte">{activas}</strong> unidades con código activo
          {faltantes.length > 0 && <> · <strong className="text-estado-critico">{faltantes.length}</strong> sin código</>}
          {activas > 0 && <> · <strong className="text-tinta-fuerte">{conTelefono}</strong> con teléfono</>}
        </p>
        <div className="flex flex-wrap gap-2">
          {faltantes.length > 0 && (
            <Boton onClick={generar} textoCargando="Creando…">
              <KeyRound size={16} />
              {`Crear ${faltantes.length} ${faltantes.length === 1 ? 'código' : 'códigos'}`}
            </Boton>
          )}
          {activas > 0 && (
            <Boton variante="secundario" onClick={() => setCargando(true)}><Upload size={16} /> Cargar teléfonos</Boton>
          )}
          {activas > 0 && (
            <Boton variante="secundario" onClick={descargar}>Descargar planilla</Boton>
          )}
        </div>
      </div>

      {aviso && <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">{aviso}</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 basis-48">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-tinta-tenue" />
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar unidad (ej. Torre A · 101)"
            aria-label="Buscar unidad"
            className="w-full rounded-2xl border border-gray-300 py-2.5 pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-tinta-suave">
          <input type="checkbox" checked={verInactivas} onChange={(e) => setVerInactivas(e.target.checked)} />
          Ver desactivados
        </label>
      </div>

      {visibles.length === 0 ? (
        <p className="py-8 text-center text-sm text-tinta-suave">
          {unidades.length === 0 ? 'Todavía no hay códigos. Crea los de todas las unidades con el botón de arriba.' : 'Ninguna unidad coincide.'}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {visibles.map((u) => (
            <li
              key={u.codigo}
              className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-borde bg-white px-4 py-3 shadow-tarjeta ${u.activa ? '' : 'opacity-60'}`}
            >
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate font-semibold text-tinta-fuerte">{u.etiqueta}</p>
                <p className="font-mono text-sm tracking-wider text-tinta-suave">
                  {formatearCodigo(u.codigo)}
                  {!u.activa && <span className="ml-2 rounded bg-gray-200 px-1.5 text-[11px] font-sans tracking-normal text-tinta">Desactivado</span>}
                </p>
                {u.activa && (
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-tinta-suave">
                    <Phone size={12} /> {u.contacto_whatsapp ? formatearWhatsapp(u.contacto_whatsapp) : 'Sin teléfono para avisos'}
                  </p>
                )}
              </div>
              {u.activa && (
                <>
                  <button
                    type="button"
                    onClick={() => copiarEnlace(u)}
                    className="toque flex items-center gap-1.5 rounded-xl px-2 text-sm text-tinta hover:bg-tinta-fuerte/5"
                    aria-label={`Copiar enlace de ${u.etiqueta}`}
                  >
                    <Copy size={16} /> <span className="hidden sm:inline">Copiar enlace</span>
                  </button>
                  <a
                    href={mensajeWhatsApp(u)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="toque flex items-center gap-1.5 rounded-xl px-2 text-sm text-tinta hover:bg-tinta-fuerte/5"
                    aria-label={`Enviar enlace de ${u.etiqueta} por WhatsApp`}
                  >
                    <MessageCircle size={16} /> <span className="hidden sm:inline">WhatsApp</span>
                  </a>
                </>
              )}
              <button
                type="button"
                onClick={() => alternar(u)}
                className="toque flex items-center gap-1.5 rounded-xl px-2 text-sm text-tinta-suave hover:bg-tinta-fuerte/5 hover:text-tinta-fuerte"
                aria-label={`${u.activa ? 'Desactivar' : 'Reactivar'} el código de ${u.etiqueta}`}
              >
                <Power size={16} /> <span className="hidden sm:inline">{u.activa ? 'Desactivar' : 'Reactivar'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {cargando && (
        <ModalCargaResidentes
          condominio={condominio}
          unidades={unidades}
          onCerrar={() => setCargando(false)}
          onGuardado={(n) => setAviso(`Se guardaron ${n} ${n === 1 ? 'teléfono' : 'teléfonos'}.`)}
        />
      )}
    </div>
  )
}
