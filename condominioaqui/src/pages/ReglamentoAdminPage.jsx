import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, ChevronLeft, Eye, EyeOff, FileText, Upload } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCondominio } from '../hooks/useCondominio'
import { cambiarVisibilidad, guardarReglamento, obtenerReglamento } from '../services/reglamentoService'
import { partirArticulos, verificarArticulos } from '../utils/reglamento'
import { formatearFechaISO } from '../utils/gastosComunes'
import Boton from '../components/common/Boton'
import Spinner from '../components/common/Spinner'
import EncabezadoCondominio from '../components/common/EncabezadoCondominio'

// Carga del reglamento de copropiedad: "/panel/reglamento" (solo ADMINISTRADOR).
//
// Flujo: pegar el texto → ver cómo lo entendió el sistema (artículo por artículo,
// con advertencias) → guardar. La vista previa existe porque el partido por
// artículos es automático y puede equivocarse si el documento tiene un formato
// raro; quien carga tiene que poder verlo antes de que un vecino lo cite.

// Un documento de Firestore admite 1 MiB. Se deja margen para el resto de campos.
const MAX_BYTES = 900 * 1024

export default function ReglamentoAdminPage() {
  const { perfil } = useAuth()
  const { condominio, cargando } = useCondominio(perfil?.condominio_id)
  const [actual, setActual] = useState(null) // { estado, ...doc }
  const [texto, setTexto] = useState('')
  const [analisis, setAnalisis] = useState(null)
  const [error, setError] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [hacerPublico, setHacerPublico] = useState(false)

  const cargar = useCallback(async () => {
    if (!condominio?.id) return
    try {
      setActual(await obtenerReglamento(condominio.id))
    } catch {
      setError('No pudimos leer el reglamento actual. Revisa tu conexión.')
    }
  }, [condominio?.id])

  useEffect(() => { cargar() }, [cargar])

  const tamano = useMemo(() => (analisis ? new Blob([JSON.stringify(analisis.articulos)]).size : 0), [analisis])
  const noLiterales = useMemo(() => (analisis ? verificarArticulos(analisis.articulos, texto) : []), [analisis, texto])
  const puedeGuardar = analisis && analisis.articulos.length > 0 && noLiterales.length === 0 && tamano <= MAX_BYTES

  function analizar() {
    setError(null)
    setAviso(null)
    setAnalisis(partirArticulos(texto))
  }

  async function leerArchivo(e) {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    if (!/\.txt$/i.test(archivo.name)) {
      setError('Por ahora solo se aceptan archivos .txt. Si tienes un PDF o Word, abre el documento, copia el texto y pégalo aquí.')
      return
    }
    setTexto(await archivo.text())
    setAnalisis(null)
  }

  async function guardar() {
    setError(null)
    try {
      const version = await guardarReglamento(
        condominio.id,
        { articulos: analisis.articulos, publico: actual?.publico ?? hacerPublico, fuente: 'texto pegado' },
        perfil.uid,
        actual?.estado === 'ok' ? actual.version : null,
      )
      setAviso(`Reglamento guardado (versión ${version}, ${analisis.articulos.length} artículos).`)
      setTexto('')
      setAnalisis(null)
      await cargar()
    } catch (err) {
      setError(err.message || 'No se pudo guardar.')
    }
  }

  async function alternarVisibilidad() {
    setError(null)
    try {
      await cambiarVisibilidad(condominio.id, !actual.publico, perfil.uid, actual.version)
      setAviso(actual.publico ? 'El reglamento ahora es privado.' : 'El reglamento ahora es público: lo ve quien tenga el link de tu condominio.')
      await cargar()
    } catch (err) {
      setError(err.message || 'No se pudo cambiar la visibilidad.')
    }
  }

  if (cargando || !actual) {
    return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>
  }

  const existe = actual.estado === 'ok'
  const al = existe && actual.actualizado_en?.toDate?.()

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-borde bg-white/85 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <EncabezadoCondominio condominio={condominio} tituloDefecto="Reglamento" conSelector />
          <Link to="/panel" className="flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-tinta hover:bg-tinta-fuerte/5">
            <ChevronLeft size={16} /> Volver al panel
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        <h2 className="text-lg font-bold text-tinta-fuerte">Reglamento de copropiedad</h2>
        <p className="text-sm text-tinta-suave">
          Los residentes lo consultan desde <strong>{`/${condominio.id}/reglamento`}</strong> y reciben el artículo exacto,
          copiado tal cual. El asistente no redacta ni interpreta: si no hay un artículo que corresponda, dice que no encontró nada.
        </p>

        {aviso && (
          <p role="status" className="flex items-start gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-800">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {aviso}
          </p>
        )}
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {error}
          </p>
        )}

        {existe && (
          <section className="flex flex-col gap-3 rounded-2xl border border-borde bg-white p-4 shadow-tarjeta">
            <div className="flex items-start gap-3">
              <FileText size={20} className="mt-0.5 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-tinta-fuerte">{actual.articulos.length} artículos cargados</p>
                <p className="text-xs text-tinta-suave">
                  Versión {actual.version}{al ? ` · actualizado el ${formatearFechaISO(al.toISOString().slice(0, 10))}` : ''}
                </p>
              </div>
            </div>

            <div className={`rounded-xl p-3 text-sm ${actual.publico ? 'bg-amber-50 text-amber-900' : 'bg-tinta-fuerte/[0.05] text-tinta'}`}>
              <p className="flex items-center gap-2 font-medium">
                {actual.publico ? <Eye size={16} /> : <EyeOff size={16} />}
                {actual.publico ? 'Público: lo ve cualquiera con el link del condominio' : 'Privado: solo lo ve la administración'}
              </p>
              <p className="mt-1 text-xs">
                Los residentes no tienen cuenta, así que para que puedan consultarlo tiene que ser público. El reglamento de
                copropiedad se inscribe en el Conservador de Bienes Raíces, pero si prefieres mantenerlo interno, déjalo privado
                y los residentes verán que aún no está publicado.
              </p>
              <div className="mt-2">
                <Boton variante="secundario" onClick={alternarVisibilidad}>
                  {actual.publico ? 'Hacerlo privado' : 'Hacerlo público'}
                </Boton>
              </div>
            </div>
          </section>
        )}

        <section className="flex flex-col gap-3 rounded-2xl border border-borde bg-white p-4 shadow-tarjeta">
          <h3 className="font-semibold text-tinta-fuerte">{existe ? 'Reemplazar el reglamento' : 'Cargar el reglamento'}</h3>
          <p className="text-sm text-tinta-suave">
            Pega el texto completo. Cada artículo debe comenzar en una línea nueva con <code>Artículo 1°.-</code>,{' '}
            <code>Art. 2</code> o <code>ARTÍCULO PRIMERO</code>. Si lo tienes en PDF o Word, copia el texto y pégalo.
          </p>
          <textarea
            value={texto}
            onChange={(e) => { setTexto(e.target.value); setAnalisis(null) }}
            rows={10}
            placeholder="Artículo 1°.- ..."
            className="w-full rounded-2xl border border-gray-300 p-3 font-mono text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Boton onClick={analizar} disabled={!texto.trim()}>Ver cómo se entiende</Boton>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-2xl border border-dashed border-gray-300 px-4 text-sm font-medium text-tinta hover:border-primary hover:text-primary">
              <Upload size={16} /> Subir archivo .txt
              <input type="file" accept=".txt,text/plain" onChange={leerArchivo} className="sr-only" />
            </label>
          </div>
        </section>

        {analisis && (
          <section className="flex flex-col gap-3 rounded-2xl border border-borde bg-white p-4 shadow-tarjeta" aria-label="Vista previa">
            <h3 className="font-semibold text-tinta-fuerte">Vista previa: {analisis.articulos.length} artículos reconocidos</h3>

            {analisis.advertencias.length > 0 && (
              <ul className="flex flex-col gap-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                {analisis.advertencias.map((a, i) => (
                  <li key={i} className="flex items-start gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {a}</li>
                ))}
              </ul>
            )}
            {noLiterales.length > 0 && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
                No se puede guardar: {noLiterales.length} artículo(s) no coinciden con el texto pegado. Es un error del sistema; avísanos.
              </p>
            )}
            {tamano > MAX_BYTES && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
                El texto es demasiado largo para guardarse en un solo documento ({Math.round(tamano / 1024)} KB, máximo {MAX_BYTES / 1024} KB).
              </p>
            )}

            <ol className="max-h-80 overflow-y-auto rounded-xl border border-borde">
              {analisis.articulos.map((a, i) => (
                <li key={i} className="border-b border-borde px-3 py-2 last:border-0">
                  <p className="text-sm font-semibold text-tinta-fuerte">{a.etiqueta}</p>
                  <p className="line-clamp-2 text-xs text-tinta-suave">{a.texto}</p>
                </li>
              ))}
            </ol>

            {!existe && (
              <label className="flex items-start gap-2 text-sm text-tinta">
                <input type="checkbox" checked={hacerPublico} onChange={(e) => setHacerPublico(e.target.checked)} className="mt-0.5" />
                Publicarlo para los residentes (podrás cambiarlo después)
              </label>
            )}
            <Boton onClick={guardar} disabled={!puedeGuardar}>
              {existe ? 'Reemplazar el reglamento' : 'Guardar reglamento'}
            </Boton>
          </section>
        )}
      </main>
    </div>
  )
}
