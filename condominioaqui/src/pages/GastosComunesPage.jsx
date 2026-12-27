import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, ChevronLeft, ChevronRight, Download, KeyRound, Plus } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCondominio } from '../hooks/useCondominio'
import {
  suscribirCobrosDelPeriodo,
  suscribirCobrosPendientes,
  suscribirUnidades,
  unidadesSinCodigo,
} from '../services/gastosComunesService'
import {
  estadoVisible,
  etiquetaPeriodo,
  formatearFechaISO,
  formatearMonto,
  hoyISO,
  periodoDe,
  resumenCobros,
  sumarMeses,
} from '../utils/gastosComunes'
import { descargarCsv } from '../utils/descargarCsv'
import { leerConfigMora } from '../utils/cobranza'
import { suscribirConfigCobranza } from '../services/cobranzaService'
import Spinner from '../components/common/Spinner'
import Boton from '../components/common/Boton'
import ResumenGastos from '../components/gastos/ResumenGastos'
import FilaCobro from '../components/gastos/FilaCobro'
import ModalCobro from '../components/gastos/ModalCobro'
import ModalGenerarCobros from '../components/gastos/ModalGenerarCobros'
import PanelUnidades from '../components/gastos/PanelUnidades'
import PanelConciliacion from '../components/gastos/PanelConciliacion'
import PanelPagosEnLinea from '../components/gastos/PanelPagosEnLinea'
import LayoutPanel from '../components/layout/LayoutPanel'

// Gastos comunes: lo que se cobra a cada unidad, mes a mes.
//
// Quién puede qué (también en firestore.rules, no solo acá):
//   ADMINISTRADOR  genera los cobros, registra los pagos, emite los códigos.
//   COMITE         solo mira los cobros: es su control cruzado sobre la
//                  administración. No ve los códigos de acceso de los hogares.
//
// Cada mes se muestra en una lista; "Pendientes de meses anteriores" junta
// lo que sigue sin pagarse de cualquier otro período, que es donde se esconde
// la morosidad.

const porEtiqueta = (a, b) => a.unidad_etiqueta.localeCompare(b.unidad_etiqueta, 'es', { numeric: true })

export default function GastosComunesPage() {
  const { perfil } = useAuth()
  const { condominio, cargando: cargandoCondominio } = useCondominio(perfil?.condominio_id)
  const puedeEditar = perfil?.rol === 'ADMINISTRADOR'

  // "Hoy" se congela al montar, igual que en CumplimientoPage: si cambiara a
  // mitad de una sesión larga, un cobro podría pasar a "vencido" bajo los ojos
  // de quien lo está revisando.
  const [hoy] = useState(() => hoyISO())
  const [periodo, setPeriodo] = useState(() => periodoDe())
  // Al volver del consentimiento de Mercado Pago el servidor redirige con ?mp=...: se abre su pestaña.
  const [pestana, setPestana] = useState(() => (new URLSearchParams(window.location.search).has('mp') ? 'pagos' : 'cobros'))

  const [unidades, setUnidades] = useState(null)
  const [cobros, setCobros] = useState(null)
  const [pendientes, setPendientes] = useState(null)

  const [abierto, setAbierto] = useState(null)
  const [generando, setGenerando] = useState(false)
  const [verTodosAnteriores, setVerTodosAnteriores] = useState(false)

  useEffect(() => {
    if (!condominio?.id) return
    // El comité no lee las unidades (son las llaves de cada hogar): no se pide.
    if (!puedeEditar) {
      setUnidades([])
      return
    }
    return suscribirUnidades(condominio.id, setUnidades)
  }, [condominio?.id, puedeEditar])

  // La tasa de interés por mora (Cobranza → Interés por mora): solo hace falta para generar.
  const [configMora, setConfigMora] = useState(null)
  useEffect(() => {
    if (!condominio?.id || !puedeEditar) return
    return suscribirConfigCobranza(condominio.id, (d) => setConfigMora(leerConfigMora(d)))
  }, [condominio?.id, puedeEditar])

  useEffect(() => {
    if (!condominio?.id) return
    setCobros(null)
    return suscribirCobrosDelPeriodo(condominio.id, periodo, setCobros)
  }, [condominio?.id, periodo])

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirCobrosPendientes(condominio.id, setPendientes)
  }, [condominio?.id])

  const cobrosOrdenados = useMemo(() => [...(cobros || [])].sort(porEtiqueta), [cobros])
  const resumen = useMemo(() => resumenCobros(cobros || [], hoy), [cobros, hoy])
  const anteriores = useMemo(
    () => (pendientes || []).filter((c) => c.periodo < periodo).sort((a, b) => a.periodo.localeCompare(b.periodo) || porEtiqueta(a, b)),
    [pendientes, periodo],
  )
  const deudaAnterior = useMemo(() => anteriores.reduce((suma, c) => suma + (Number(c.monto) || 0), 0), [anteriores])
  const sinCodigo = useMemo(
    () => (condominio && unidades ? unidadesSinCodigo(condominio, unidades) : []),
    [condominio, unidades],
  )

  function exportar() {
    descargarCsv(
      `gastos-comunes-${periodo}.csv`,
      ['Unidad', 'Período', 'Concepto', 'Monto', 'Vencimiento', 'Estado', 'Pagado el'],
      cobrosOrdenados.map((c) => [
        c.unidad_etiqueta,
        c.periodo,
        c.concepto,
        c.monto,
        formatearFechaISO(c.vencimiento),
        { pagado: 'Pagado', en_revision: 'En revisión', vencido: 'Vencido', por_pagar: 'Por pagar' }[estadoVisible(c, hoy)],
        c.pagado_el ? formatearFechaISO(c.pagado_el) : '',
      ]),
    )
  }

  if (cargandoCondominio || (condominio && (unidades === null || pendientes === null))) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if (!condominio) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-tinta-suave">No pudimos cargar los datos de tu condominio. Revisa tu conexión e intenta de nuevo.</p>
        <Link to="/panel" className="font-medium text-primary hover:underline">Volver al panel</Link>
      </div>
    )
  }

  const pestanas = puedeEditar
    ? [['cobros', 'Cobros'], ['conciliar', 'Conciliar'], ['unidades', 'Unidades y códigos'], ['pagos', 'Pagos en línea']]
    : [['cobros', 'Cobros']]

  return (
    <LayoutPanel
      condominio={condominio}
      titulo="Gastos comunes"
      subtitulo={`${etiquetaPeriodo(periodo)} · ${resumen.porcentajeCobrado}% cobrado`}
      anchoMax="max-w-5xl"
      alertas={{ gastos: resumen.cantidadEnRevision }}
    >
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-tinta-suave">Cobros del mes, comprobantes por revisar y códigos de acceso de cada unidad.</p>
          {pestanas.length > 1 && (
            <div role="tablist" className="flex rounded-2xl bg-tinta-fuerte/[0.06] p-1">
              {pestanas.map(([id, texto]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={pestana === id}
                  onClick={() => setPestana(id)}
                  className={`min-h-[40px] rounded-xl px-4 text-sm font-medium transition-colors ${
                    pestana === id ? 'bg-white text-tinta-fuerte shadow-tarjeta' : 'text-tinta-suave hover:text-tinta'
                  }`}
                >
                  {texto}
                </button>
              ))}
            </div>
          )}
        </div>

        {!puedeEditar && (
          <p className="rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-800">
            Estás viendo los gastos comunes como Comité de Administración: puedes revisar cada cobro y su respaldo,
            pero generar cobros y registrar pagos le corresponde a la administración.
          </p>
        )}

        {pestana === 'pagos' && puedeEditar ? (
          <PanelPagosEnLinea condominioId={condominio.id} />
        ) : pestana === 'conciliar' && puedeEditar ? (
          <PanelConciliacion condominioId={condominio.id} pendientes={pendientes} uid={perfil.uid} hoy={hoy} />
        ) : pestana === 'unidades' && puedeEditar ? (
          <PanelUnidades condominio={condominio} unidades={unidades} uid={perfil.uid} />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPeriodo((p) => sumarMeses(p, -1))}
                  className="toque rounded-xl text-tinta hover:bg-tinta-fuerte/5"
                  aria-label="Mes anterior"
                >
                  <ChevronLeft size={20} />
                </button>
                <h3 className="min-w-[10rem] text-center text-base font-semibold text-tinta-fuerte">{etiquetaPeriodo(periodo)}</h3>
                <button
                  type="button"
                  onClick={() => setPeriodo((p) => sumarMeses(p, 1))}
                  className="toque rounded-xl text-tinta hover:bg-tinta-fuerte/5"
                  aria-label="Mes siguiente"
                >
                  <ChevronRight size={20} />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {cobrosOrdenados.length > 0 && (
                  <Boton variante="secundario" onClick={exportar}>
                    <Download size={16} /> Exportar
                  </Boton>
                )}
                {puedeEditar && (
                  <Boton onClick={() => setGenerando(true)}>
                    <Plus size={16} /> Generar cobros
                  </Boton>
                )}
              </div>
            </div>

            {puedeEditar && sinCodigo.length > 0 && (
              <button
                type="button"
                onClick={() => setPestana('unidades')}
                className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-left text-sm text-amber-900 hover:bg-amber-100"
              >
                <KeyRound size={16} className="shrink-0" />
                <span>
                  {sinCodigo.length} {sinCodigo.length === 1 ? 'unidad no tiene' : 'unidades no tienen'} código de acceso y
                  no recibirán cobros. <strong className="underline">Crear códigos</strong>
                </span>
              </button>
            )}

            {/* La morosidad de meses anteriores vive al final de la página, bajo una
                lista que puede tener cientos de filas: sin este aviso, justo lo que
                más importa queda a tres pantallas de distancia. */}
            {anteriores.length > 0 && (
              <button
                type="button"
                onClick={() => document.getElementById('anteriores')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-left text-sm text-red-800 hover:bg-red-100"
              >
                <AlertCircle size={16} className="shrink-0" />
                <span>
                  <strong>{anteriores.length}</strong> {anteriores.length === 1 ? 'cobro de un mes anterior sigue' : 'cobros de meses anteriores siguen'} sin
                  pagarse ({formatearMonto(deudaAnterior)}). <strong className="underline">Verlos</strong>
                </span>
              </button>
            )}

            {cobros === null ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : cobrosOrdenados.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-gray-300 py-10 text-center text-sm text-tinta-suave">
                No hay cobros de {etiquetaPeriodo(periodo)}.
                {puedeEditar && ' Genera los de todo el condominio con el botón de arriba.'}
              </p>
            ) : (
              <>
                <ResumenGastos resumen={resumen} />
                <ul className="flex flex-col gap-2">
                  {cobrosOrdenados.map((c) => (
                    <FilaCobro key={c.id} cobro={c} hoy={hoy} onAbrir={setAbierto} />
                  ))}
                </ul>
              </>
            )}

            {anteriores.length > 0 && (
              <section id="anteriores" className="mt-2 flex scroll-mt-20 flex-col gap-2" aria-labelledby="titulo-anteriores">
                <h3 id="titulo-anteriores" className="text-sm font-semibold text-tinta-fuerte">
                  Pendientes de meses anteriores
                  <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">{anteriores.length}</span>
                </h3>
                <ul className="flex flex-col gap-2">
                  {(verTodosAnteriores ? anteriores : anteriores.slice(0, 8)).map((c) => (
                    <FilaCobro key={c.id} cobro={c} hoy={hoy} onAbrir={setAbierto} mostrarPeriodo />
                  ))}
                </ul>
                {anteriores.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setVerTodosAnteriores((v) => !v)}
                    className="self-start text-sm font-medium text-primary hover:underline"
                  >
                    {verTodosAnteriores ? 'Ver menos' : `Ver los ${anteriores.length}`}
                  </button>
                )}
              </section>
            )}
          </>
        )}
      </div>

      {abierto && (
        <ModalCobro cobro={abierto} hoy={hoy} puedeEditar={puedeEditar} uid={perfil.uid} onCerrar={() => setAbierto(null)} />
      )}

      {generando && (
        <ModalGenerarCobros
          condominio={condominio}
          periodo={periodo}
          unidades={unidades}
          cobrosDelPeriodo={cobros || []}
          uid={perfil.uid}
          configMora={configMora}
          onCerrar={() => setGenerando(false)}
        />
      )}
    </LayoutPanel>
  )
}
