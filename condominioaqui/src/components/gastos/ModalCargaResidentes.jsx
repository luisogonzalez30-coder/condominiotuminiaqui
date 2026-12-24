import { useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileUp } from 'lucide-react'
import Modal from '../common/Modal'
import Boton from '../common/Boton'
import { guardarContactos } from '../../services/gastosComunesService'
import { armarPlantilla, interpretarCarga, MAX_FILAS } from '../../utils/cargaResidentes'
import { descargarCsv } from '../../utils/descargarCsv'
import { formatearWhatsapp } from '../../utils/telefono'

const MAX_BYTES = 1_000_000
const MAX_ERRORES_VISIBLES = 100

// Excel de Windows guarda "CSV" en ANSI (windows-1252) salvo que se elija "CSV UTF-8": se prueba
// UTF-8 estricto y, si el archivo no lo es, se lee como windows-1252 para no romper tildes y ñ.
async function leerTexto(archivo) {
  const buffer = await archivo.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('windows-1252').decode(buffer)
  }
}

const Dato = ({ n, texto, tono = 'text-tinta-fuerte' }) => (
  <div className="rounded-xl bg-tinta-fuerte/[0.04] px-3 py-2 text-center">
    <p className={`text-xl font-bold ${tono}`}>{n}</p>
    <p className="text-xs text-tinta-suave">{texto}</p>
  </div>
)

// Carga de teléfonos de las unidades en 3 pasos: archivo → revisión → listo. Nada se escribe hasta
// el último clic, y lo que se escribe es exactamente lo que se mostró en la revisión.
export default function ModalCargaResidentes({ condominio, unidades, onCerrar, onGuardado }) {
  const [paso, setPaso] = useState('archivo')
  const [pegado, setPegado] = useState('')
  const [revision, setRevision] = useState(null)
  const [error, setError] = useState('')
  const [acepto, setAcepto] = useState(false)
  const [progreso, setProgreso] = useState(null)
  const entrada = useRef(null)

  function descargarPlantilla() {
    const { encabezados, filas } = armarPlantilla(unidades)
    descargarCsv(`planilla-telefonos-${condominio.id}.csv`, encabezados, filas)
  }

  function revisar(texto) {
    const r = interpretarCarga(texto, unidades)
    if (r.error) return setError(r.error)
    setError('')
    setAcepto(false)
    setRevision(r)
    setPaso('revision')
  }

  async function alElegirArchivo(e) {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    if (archivo.size > MAX_BYTES) return setError('El archivo es demasiado grande (máximo 1 MB). ¿Es la planilla correcta?')
    try {
      revisar(await leerTexto(archivo))
    } catch {
      setError('No se pudo leer el archivo. Guárdalo como CSV e intenta de nuevo.')
    }
  }

  async function guardar() {
    setError('')
    setProgreso(0)
    try {
      const n = await guardarContactos(revision.cambios, { onProgreso: setProgreso })
      onGuardado(n)
      setPaso('listo')
    } catch (err) {
      console.error('[ModalCargaResidentes] Error al guardar teléfonos:', err)
      setError(
        err.guardados
          ? `Se guardaron ${err.guardados} de ${err.total} y luego falló. Vuelve a subir el mismo archivo: lo ya guardado se salta.`
          : 'No se pudieron guardar los teléfonos. Revisa tu conexión e intenta de nuevo.',
      )
    } finally {
      setProgreso(null)
    }
  }

  const r = revision
  const hayCambios = r && r.cambios.length > 0
  const errores = r ? r.filas.filter((f) => f.estado === 'error') : []

  return (
    <Modal titulo="Cargar teléfonos de las unidades" subtitulo="Para que los avisos de cobranza lleguen por WhatsApp." onCerrar={onCerrar} ancho="lg">
      <div className="flex flex-col gap-4 overflow-y-auto px-5 pb-5">
        {paso === 'archivo' && (
          <>
            <ol className="list-inside list-decimal space-y-1.5 text-sm text-tinta">
              <li>Descarga la planilla: trae todas tus unidades.</li>
              <li>Completa la columna <strong>Teléfono</strong> en Excel (celular de 9 dígitos).</li>
              <li>Guárdala como CSV y súbela aquí, o copia las filas y pégalas abajo.</li>
            </ol>

            <div className="flex flex-wrap gap-2">
              <Boton variante="secundario" onClick={descargarPlantilla}><Download size={16} /> Descargar planilla</Boton>
              <Boton onClick={() => entrada.current?.click()}><FileUp size={16} /> Subir archivo</Boton>
              <input ref={entrada} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" className="hidden" onChange={alElegirArchivo} aria-label="Archivo con los teléfonos" />
            </div>

            <label className="flex flex-col gap-1 text-sm font-medium text-tinta-fuerte">
              O pega aquí las filas desde Excel
              <textarea
                value={pegado}
                onChange={(e) => setPegado(e.target.value)}
                rows={5}
                placeholder={'Torre A\t101\t9 1234 5678'}
                className="rounded-xl border border-borde p-3 font-mono text-sm focus:border-primary focus:outline-none"
              />
            </label>
            <Boton variante="secundario" disabled={!pegado.trim()} onClick={() => revisar(pegado)}>Revisar lo pegado</Boton>

            <p className="text-xs text-tinta-suave">
              Se carga solo el teléfono de cada unidad (hasta {MAX_FILAS} filas). Para quitar uno, escribe “borrar” en su celda.
              No se guardan nombres ni RUT.
            </p>
          </>
        )}

        {paso === 'revision' && r && (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Dato n={r.resumen.nuevos} texto="nuevos" tono="text-green-700" />
              <Dato n={r.resumen.cambian} texto="cambian" tono="text-amber-700" />
              <Dato n={r.resumen.iguales + r.resumen.sinTelefono} texto="sin cambios" />
              <Dato n={r.resumen.errores} texto="con error" tono={r.resumen.errores ? 'text-red-700' : 'text-tinta-fuerte'} />
            </div>
            {r.resumen.borran > 0 && <p className="text-sm text-amber-800">{r.resumen.borran} teléfono(s) se van a borrar.</p>}

            {r.avisos.map((a) => (
              <p key={a} className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{a}</p>
            ))}

            {errores.length > 0 && (
              <div>
                <p className="mb-1 text-sm font-medium text-red-700">Estas filas no se cargarán (corrígelas y vuelve a subir el archivo):</p>
                <ul className="max-h-48 divide-y divide-borde overflow-y-auto rounded-xl border border-red-100 bg-red-50/40 text-sm">
                  {errores.slice(0, MAX_ERRORES_VISIBLES).map((f) => (
                    <li key={f.linea} className="px-3 py-2"><strong>Línea {f.linea}</strong>{f.texto && <> · {f.texto}</>}: {f.motivo}</li>
                  ))}
                </ul>
                {errores.length > MAX_ERRORES_VISIBLES && <p className="mt-1 text-xs text-tinta-suave">… y {errores.length - MAX_ERRORES_VISIBLES} más.</p>}
              </div>
            )}

            {hayCambios && (
              <div>
                <p className="mb-1 text-sm font-medium text-tinta-fuerte">Ejemplo de lo que se guardará:</p>
                <ul className="divide-y divide-borde rounded-xl border border-borde text-sm">
                  {r.cambios.slice(0, 5).map((c) => (
                    <li key={c.codigo} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                      <span>{c.etiqueta}</span>
                      <span className="text-tinta-suave">
                        {c.anterior ? `${formatearWhatsapp(c.anterior)} → ` : ''}
                        {c.contacto_whatsapp ? formatearWhatsapp(c.contacto_whatsapp) : 'sin teléfono'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {hayCambios ? (
              <label className="flex items-start gap-2 text-sm text-tinta-fuerte">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} />
                Confirmo que los residentes aceptaron recibir avisos de la administración por WhatsApp en estos números.
              </label>
            ) : (
              <p className="rounded-xl bg-tinta-fuerte/[0.04] px-3 py-2 text-sm text-tinta-suave">No hay nada nuevo que guardar.</p>
            )}

            <div className="flex flex-wrap gap-2">
              <Boton variante="secundario" onClick={() => { setPaso('archivo'); setError('') }}>Volver</Boton>
              {hayCambios && (
                <Boton onClick={guardar} disabled={!acepto} cargando={progreso !== null} textoCargando={`Guardando ${progreso ?? 0} de ${r.cambios.length}…`}>
                  {`Guardar ${r.cambios.length} ${r.cambios.length === 1 ? 'teléfono' : 'teléfonos'}`}
                </Boton>
              )}
            </div>
          </>
        )}

        {paso === 'listo' && (
          <>
            <p className="flex items-center gap-2 text-base font-medium text-green-800"><CheckCircle2 size={20} /> Teléfonos guardados.</p>
            <p className="text-sm text-tinta">Desde ahora, los avisos de cobranza de esas unidades salen por WhatsApp.</p>
            <Boton onClick={onCerrar}>Listo</Boton>
          </>
        )}

        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </div>
    </Modal>
  )
}
