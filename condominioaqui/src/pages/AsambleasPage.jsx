import { useEffect, useMemo, useState } from 'react'
import { Ban, CheckCircle2, Copy, FileDown, Lock, LockOpen, Play, Plus, Share2, Trash2, Users, Vote, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCondominio } from '../hooks/useCondominio'
import {
  anotarVoto, anularAsamblea, borrarVoto, cambiarMateria, cerrarAsamblea, citarAsamblea, guardarAlicuotas,
  guardarAsistentes, iniciarAsamblea, leerAlicuotas, suscribirAsambleas, suscribirVotos, actualizarAsamblea,
} from '../services/asambleasService'
import {
  ESTADOS_ASAMBLEA, MODALIDADES, OPCIONES_VOTO, PROPUESTA_QUORUM, QUIEN_CITA, REGLAS_ACUERDO, TIPOS_ASAMBLEA, MAX_MATERIAS,
  fechaLarga, leerPlanillaAlicuotas, pesosDeUnidades, presentesDe, quorumConstitucion, resultadoMateria, resumenAlCerrar,
  siguienteIdMateria, textoCitacion, textoRegla, validarAsamblea,
} from '../utils/asambleas'
import { generarActaPdf } from '../utils/actaAsamblea'
import { hoyISO } from '../utils/gastosComunes'
import { listarUbicaciones, TIPO_UNIDAD } from '../utils/unidades'
import Boton from '../components/common/Boton'
import Spinner from '../components/common/Spinner'
import LayoutPanel from '../components/layout/LayoutPanel'

// Asambleas: "/panel/asambleas". La administración y el comité citan (Ley 21.442, art. 16),
// anotan la asistencia, abren la votación de cada materia, anotan los votos de la sala, ven el
// quórum en vivo y cierran con el acta en PDF. Los residentes votan desde /{edificio}/asambleas
// con el código de su unidad, si la asamblea lo permite.
//
// Los porcentajes de quórum los fija quien cita: el art. 15 de la ley trae la tabla como imagen
// y además depende de la materia y del reglamento, así que la pantalla propone valores y pide
// confirmarlos en vez de esconder un número que podría estar mal.

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const pct = (n) => `${(Math.round(n * 10) / 10).toLocaleString('es-CL')}%`
const porEtiqueta = (a, b) => a.localeCompare(b, 'es', { numeric: true })

const COLOR_ESTADO = {
  Citada: 'bg-amber-50 text-amber-800 ring-amber-200',
  'En curso': 'bg-blue-50 text-blue-800 ring-blue-200',
  Cerrada: 'bg-green-50 text-green-800 ring-green-200',
  Anulada: 'bg-gray-100 text-tinta-suave ring-gray-200',
}

function Insignia({ estado }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${COLOR_ESTADO[estado] || ''}`}>{estado}</span>
}

function Aviso({ tono = 'rojo', children }) {
  const colores = tono === 'rojo' ? 'bg-red-50 text-red-800' : tono === 'verde' ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-900'
  return <p role={tono === 'rojo' ? 'alert' : 'status'} className={`rounded-xl px-3 py-2 text-sm ${colores}`}>{children}</p>
}

export default function AsambleasPage() {
  const { perfil } = useAuth()
  const { condominio, cargando } = useCondominio(perfil?.condominio_id)
  const esAdministracion = perfil?.rol === 'ADMINISTRADOR'
  const [asambleas, setAsambleas] = useState(null)
  const [alicuotas, setAlicuotas] = useState(null)
  const [seleccion, setSeleccion] = useState(null)
  const [creando, setCreando] = useState(false)
  const [pestana, setPestana] = useState('asambleas')
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!condominio?.id) return
    return suscribirAsambleas(condominio.id, setAsambleas, () => setError('No pudimos leer las asambleas. Revisa tu conexión.'))
  }, [condominio?.id])

  useEffect(() => {
    if (!condominio?.id) return
    leerAlicuotas(condominio.id).then(setAlicuotas).catch(() => setAlicuotas({}))
  }, [condominio?.id])

  const unidades = useMemo(
    () => listarUbicaciones(condominio).filter((u) => u.tipo === TIPO_UNIDAD).map((u) => u.etiqueta).sort(porEtiqueta),
    [condominio],
  )
  const derechos = useMemo(() => pesosDeUnidades(unidades, alicuotas || {}), [unidades, alicuotas])
  const actual = asambleas?.find((a) => a.id === seleccion) || null

  if (cargando || !condominio) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>

  return (
    <LayoutPanel
      condominio={condominio}
      titulo="Asambleas"
      subtitulo="Citación, asistencia, quórum, votaciones y acta"
      acciones={pestana === 'asambleas' && !creando ? <Boton onClick={() => { setCreando(true); setSeleccion(null) }}><Plus size={16} /> Citar asamblea</Boton> : null}
    >
      <div className="flex flex-col gap-5">
        <div className="inline-flex w-fit gap-1 rounded-2xl bg-tinta-fuerte/[0.05] p-1" role="tablist">
          {[['asambleas', 'Asambleas'], ['alicuotas', 'Derechos de cada unidad']].map(([id, texto]) => (
            <button
              key={id} type="button" role="tab" aria-selected={pestana === id} onClick={() => setPestana(id)}
              className={`min-h-[40px] rounded-xl px-4 text-sm font-medium transition-colors ${pestana === id ? 'bg-white text-tinta-fuerte shadow-tarjeta' : 'text-tinta-suave hover:text-tinta'}`}
            >
              {texto}
            </button>
          ))}
        </div>

        {error && <Aviso>{error}</Aviso>}

        {pestana === 'alicuotas' ? (
          <Alicuotas condominioId={condominio.id} unidades={unidades} alicuotas={alicuotas} puedeEditar={esAdministracion} alGuardar={setAlicuotas} />
        ) : (
          <>
            {unidades.length === 0 && (
              <Aviso tono="ambar">El edificio no tiene torres ni unidades cargadas: sin ellas no se puede medir la asistencia ni el quórum.</Aviso>
            )}
            {!derechos.porAlicuota && unidades.length > 0 && (
              <Aviso tono="ambar">Sin alícuotas cargadas, cada unidad cuenta con el mismo peso. La ley mide el quórum en derechos: cárgalas en «Derechos de cada unidad».</Aviso>
            )}
            {creando && (
              <FormularioAsamblea
                condominioId={condominio.id}
                alCancelar={() => setCreando(false)}
                alCrear={(id) => { setCreando(false); setSeleccion(id) }}
              />
            )}
            {actual ? (
              <DetalleAsamblea
                asamblea={actual}
                condominio={condominio}
                unidades={unidades}
                derechos={derechos}
                alVolver={() => setSeleccion(null)}
              />
            ) : asambleas === null ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : asambleas.length === 0 ? (
              !creando && <p className="tarjeta p-5 text-sm text-tinta-suave">Todavía no hay asambleas. Cita la primera con «Citar asamblea».</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {asambleas.map((a) => (
                  <li key={a.id}>
                    <button type="button" onClick={() => { setSeleccion(a.id); setCreando(false) }} className="tarjeta flex w-full items-center gap-3 p-4 text-left hover:bg-gray-50">
                      <Vote size={20} className="shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-tinta-fuerte">{a.titulo}</p>
                        <p className="text-xs text-tinta-suave">{TIPOS_ASAMBLEA[a.tipo]} · {fechaLarga(a.fecha)} · {a.hora_primera} h</p>
                      </div>
                      <Insignia estado={a.estado} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </LayoutPanel>
  )
}

// ── Citar ─────────────────────────────────────────────────────────────────

function formularioInicial() {
  const p = PROPUESTA_QUORUM.ordinaria
  return {
    tipo: 'ordinaria', titulo: '', fecha: '', horaPrimera: '19:00', horaSegunda: '19:30', modalidad: 'presencial',
    lugar: '', enlace: '', citadaPor: 'administrador', quorumPrimera: p.quorumPrimera, quorumSegunda: p.quorumSegunda,
    votacionRemota: false, materias: [{ id: 'm1', texto: '', regla: p.regla, pct: p.pct }],
  }
}

function FormularioAsamblea({ condominioId, alCancelar, alCrear }) {
  const [f, setF] = useState(formularioInicial)
  const [errores, setErrores] = useState([])
  const [hoy] = useState(() => hoyISO())
  const poner = (cambios) => setF((x) => ({ ...x, ...cambios }))

  function cambiarTipo(tipo) {
    const p = PROPUESTA_QUORUM[tipo]
    setF((x) => ({ ...x, tipo, quorumPrimera: p.quorumPrimera, quorumSegunda: p.quorumSegunda, materias: x.materias.map((m) => ({ ...m, regla: p.regla, pct: p.pct })) }))
  }
  const cambiarMateriaForm = (id, cambios) => setF((x) => ({ ...x, materias: x.materias.map((m) => (m.id === id ? { ...m, ...cambios } : m)) }))
  const agregarMateria = () => setF((x) => ({ ...x, materias: [...x.materias, { id: siguienteIdMateria(x.materias), texto: '', regla: PROPUESTA_QUORUM[x.tipo].regla, pct: PROPUESTA_QUORUM[x.tipo].pct }] }))
  const quitarMateria = (id) => setF((x) => ({ ...x, materias: x.materias.filter((m) => m.id !== id) }))

  async function guardar() {
    const lista = validarAsamblea(f, hoy)
    setErrores(lista)
    if (lista.length) return
    try {
      alCrear(await citarAsamblea(condominioId, f))
    } catch (err) {
      setErrores([err.message || 'No se pudo guardar. Intenta de nuevo.'])
    }
  }

  const numero = (v) => (v === '' ? '' : Math.max(0, Math.min(100, Math.round(Number(v)))))

  return (
    <section className="tarjeta flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-tinta-fuerte">Citar asamblea</h2>
        <button type="button" onClick={alCancelar} className="toque rounded-xl text-tinta-suave hover:bg-gray-100" aria-label="Cerrar"><X size={18} /></button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-tinta">Tipo
          <select value={f.tipo} onChange={(e) => cambiarTipo(e.target.value)} className={`${campo} mt-1`}>
            {Object.entries(TIPOS_ASAMBLEA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-tinta">Cita
          <select value={f.citadaPor} onChange={(e) => poner({ citadaPor: e.target.value })} className={`${campo} mt-1`}>
            {Object.entries(QUIEN_CITA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      <input aria-label="Título" placeholder="Título (por ejemplo: Asamblea ordinaria anual 2027)" maxLength={120} value={f.titulo} onChange={(e) => poner({ titulo: e.target.value })} className={campo} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium text-tinta">Fecha
          <input type="date" min={hoy} value={f.fecha} onChange={(e) => poner({ fecha: e.target.value })} className={`${campo} mt-1`} />
        </label>
        <label className="text-sm font-medium text-tinta">Primera citación
          <input type="time" value={f.horaPrimera} onChange={(e) => poner({ horaPrimera: e.target.value })} className={`${campo} mt-1`} />
        </label>
        <label className="text-sm font-medium text-tinta">Segunda citación
          <input type="time" value={f.horaSegunda} onChange={(e) => poner({ horaSegunda: e.target.value })} className={`${campo} mt-1`} />
        </label>
      </div>
      <label className="text-sm font-medium text-tinta">Modalidad
        <select value={f.modalidad} onChange={(e) => poner({ modalidad: e.target.value })} className={`${campo} mt-1`}>
          {Object.entries(MODALIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      {f.modalidad !== 'remota' && <input aria-label="Lugar" placeholder="Lugar (sala multiuso, quincho…)" maxLength={120} value={f.lugar} onChange={(e) => poner({ lugar: e.target.value })} className={campo} />}
      {f.modalidad !== 'presencial' && <input aria-label="Enlace de la reunión" placeholder="https://… (Meet, Zoom, Teams)" maxLength={200} value={f.enlace} onChange={(e) => poner({ enlace: e.target.value })} className={campo} />}
      <label className="flex items-start gap-2 text-sm text-tinta">
        <input type="checkbox" checked={f.votacionRemota} onChange={(e) => poner({ votacionRemota: e.target.checked })} className="mt-0.5" />
        Permitir que los residentes voten desde su celular con el código de su unidad (cuenta como asistencia a distancia)
      </label>

      <fieldset className="flex flex-col gap-2 rounded-2xl border border-borde p-4">
        <legend className="px-1 text-sm font-semibold text-tinta-fuerte">Quórum para constituirse (% de los derechos)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-tinta">Primera citación
            <input type="number" min={0} max={100} value={f.quorumPrimera} onChange={(e) => poner({ quorumPrimera: numero(e.target.value) })} className={`${campo} mt-1`} />
          </label>
          <label className="text-sm text-tinta">Segunda citación (0 = con los que asistan)
            <input type="number" min={0} max={100} value={f.quorumSegunda} onChange={(e) => poner({ quorumSegunda: numero(e.target.value) })} className={`${campo} mt-1`} />
          </label>
        </div>
        <p className="text-xs text-tinta-suave">
          Son valores de partida. Confírmalos con el artículo 15 de la Ley 21.442 y con el reglamento de copropiedad antes de citar: dependen del tipo de asamblea y de las materias.
        </p>
      </fieldset>

      <fieldset className="flex flex-col gap-3 rounded-2xl border border-borde p-4">
        <legend className="px-1 text-sm font-semibold text-tinta-fuerte">Tabla de materias</legend>
        {f.materias.map((m, i) => (
          <div key={m.id} className="flex flex-col gap-2 rounded-xl bg-gray-50 p-3">
            <div className="flex items-start gap-2">
              <span className="mt-3 text-sm font-semibold text-tinta-suave">{i + 1}.</span>
              <input aria-label={`Materia ${i + 1}`} placeholder="Qué se vota (por ejemplo: aprobar el presupuesto 2027)" maxLength={200} value={m.texto} onChange={(e) => cambiarMateriaForm(m.id, { texto: e.target.value })} className={campo} />
              {f.materias.length > 1 && (
                <button type="button" onClick={() => quitarMateria(m.id)} className="toque mt-1 rounded-xl text-tinta-suave hover:bg-gray-200" aria-label={`Quitar materia ${i + 1}`}><Trash2 size={16} /></button>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
              <select aria-label={`Cómo se aprueba la materia ${i + 1}`} value={m.regla} onChange={(e) => cambiarMateriaForm(m.id, { regla: e.target.value })} className={campo}>
                {Object.entries(REGLAS_ACUERDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              {m.regla !== 'mayoria_asistentes' && (
                <input aria-label={`Porcentaje de la materia ${i + 1}`} type="number" min={1} max={100} value={m.pct ?? ''} onChange={(e) => cambiarMateriaForm(m.id, { pct: numero(e.target.value) })} className={campo} />
              )}
            </div>
          </div>
        ))}
        {f.materias.length < MAX_MATERIAS && (
          <Boton variante="secundario" onClick={agregarMateria}><Plus size={16} /> Agregar materia</Boton>
        )}
      </fieldset>

      {errores.length > 0 && (
        <ul role="alert" className="list-inside list-disc rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {errores.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
      <Boton onClick={guardar} textoCargando="Guardando…">Guardar citación</Boton>
    </section>
  )
}

// ── Una asamblea ──────────────────────────────────────────────────────────

function DetalleAsamblea({ asamblea, condominio, unidades, derechos, alVolver }) {
  const [votos, setVotos] = useState([])
  const [error, setError] = useState(null)
  const enCurso = asamblea.estado === ESTADOS_ASAMBLEA.EN_CURSO
  const cerrada = asamblea.estado === ESTADOS_ASAMBLEA.CERRADA

  useEffect(() => {
    if (asamblea.estado === ESTADOS_ASAMBLEA.CITADA || asamblea.estado === ESTADOS_ASAMBLEA.ANULADA) { setVotos([]); return undefined }
    return suscribirVotos(condominio.id, asamblea.id, setVotos, () => setError('No pudimos leer los votos.'))
  }, [condominio.id, asamblea.id, asamblea.estado])

  const { pesos } = derechos
  const presentes = useMemo(() => presentesDe(asamblea, votos), [asamblea, votos])
  const constitucion = quorumConstitucion({
    pesos, presentes, citacion: asamblea.citacion_usada === 2 ? 2 : 1,
    quorumPrimera: asamblea.quorum_primera, quorumSegunda: asamblea.quorum_segunda,
  })

  async function accion(fn) {
    setError(null)
    try { await fn() } catch (err) { setError(err.message || 'No se pudo guardar. Intenta de nuevo.') }
  }

  return (
    <section className="flex flex-col gap-4">
      <button type="button" onClick={alVolver} className="w-fit text-sm text-primary underline">← Todas las asambleas</button>
      <div className="tarjeta flex flex-col gap-2 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-tinta-fuerte">{asamblea.titulo}</h2>
          <Insignia estado={asamblea.estado} />
        </div>
        <p className="text-sm text-tinta-suave">
          {TIPOS_ASAMBLEA[asamblea.tipo]} · {fechaLarga(asamblea.fecha)} · primera citación {asamblea.hora_primera} h, segunda {asamblea.hora_segunda} h · {MODALIDADES[asamblea.modalidad]}
        </p>
        <p className="text-sm text-tinta-suave">
          Quórum para constituirse: {asamblea.quorum_primera}% en primera citación, {asamblea.quorum_segunda ? `${asamblea.quorum_segunda}%` : 'con los que asistan'} en segunda.
          {asamblea.votacion_remota ? ' Los residentes pueden votar desde su celular.' : ' Se vota solo en la sala.'}
        </p>
      </div>

      {error && <Aviso>{error}</Aviso>}

      {asamblea.estado === ESTADOS_ASAMBLEA.CITADA && (
        <Citacion asamblea={asamblea} condominio={condominio} accion={accion} />
      )}

      {(enCurso || cerrada) && (
        <div className={`tarjeta flex flex-wrap items-center gap-3 p-4 ${constitucion.alcanza ? '' : 'ring-1 ring-amber-300'}`}>
          <Users size={20} className="text-primary" />
          <p className="flex-1 text-sm text-tinta">
            <strong>{presentes.length}</strong> unidades presentes, <strong>{pct(constitucion.pct)}</strong> de los derechos. Exigido en {constitucion.citacion === 2 ? 'segunda' : 'primera'} citación: {constitucion.requerido}%.
          </p>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${constitucion.alcanza ? 'bg-green-50 text-green-800 ring-green-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
            {constitucion.alcanza ? 'Hay quórum' : 'Sin quórum'}
          </span>
        </div>
      )}

      {enCurso && <Asistencia asamblea={asamblea} unidades={unidades} votos={votos} accion={accion} />}

      {(enCurso || cerrada) && (asamblea.materias || []).map((m, i) => (
        <Materia
          key={m.id} numero={i + 1} materia={m} asamblea={asamblea} votos={votos} pesos={pesos} presentes={presentes}
          unidades={unidades} enCurso={enCurso} quorumOk={constitucion.alcanza} accion={accion}
        />
      ))}

      {enCurso && <Cierre asamblea={asamblea} votos={votos} pesos={pesos} accion={accion} />}

      {cerrada && (
        <div className="tarjeta flex flex-col gap-3 p-5">
          <p className="text-sm text-tinta">El acta reúne la citación, la asistencia, el quórum, el resultado de cada materia y cómo votó cada unidad. Imprímela y fírmala según el reglamento.</p>
          <Boton onClick={() => accion(() => generarActaPdf({ asamblea, condominio, votos, pesos, porAlicuota: derechos.porAlicuota }))} textoCargando="Generando…">
            <FileDown size={16} /> Descargar acta en PDF
          </Boton>
        </div>
      )}
    </section>
  )
}

function Citacion({ asamblea, condominio, accion }) {
  const texto = textoCitacion(asamblea, condominio.nombre)
  const [copiado, setCopiado] = useState(false)
  const [citacion, setCitacion] = useState(1)
  const [anulando, setAnulando] = useState(false)

  async function copiar() {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); setTimeout(() => setCopiado(false), 2500) } catch { /* el navegador no dejó: queda el texto a la vista */ }
  }

  return (
    <>
      <div className="tarjeta flex flex-col gap-3 p-5">
        <h3 className="font-semibold text-tinta-fuerte">Citación</h3>
        <p className="text-xs text-tinta-suave">La ley pide entregarla personalmente, por carta certificada o por correo electrónico a cada copropietario (art. 16). Copia el texto o compártelo; enviarlo es tuyo.</p>
        <pre className="whitespace-pre-wrap rounded-xl bg-gray-50 p-3 font-sans text-sm text-tinta">{texto}</pre>
        <div className="flex flex-wrap gap-2">
          <Boton variante="secundario" onClick={copiar}><Copy size={16} /> {copiado ? 'Copiado' : 'Copiar texto'}</Boton>
          <a href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-borde px-4 text-sm font-medium text-tinta hover:bg-gray-50">
            <Share2 size={16} /> Compartir por WhatsApp
          </a>
          <Boton variante="secundario" onClick={() => accion(() => actualizarAsamblea(asamblea.id, { votacion_remota: !asamblea.votacion_remota }))}>
            {asamblea.votacion_remota ? 'Quitar voto desde el celular' : 'Permitir voto desde el celular'}
          </Boton>
        </div>
      </div>
      <div className="tarjeta flex flex-col gap-3 p-5">
        <h3 className="font-semibold text-tinta-fuerte">Iniciar la asamblea</h3>
        <p className="text-sm text-tinta-suave">Inicia cuando llegue la hora. Elige en qué citación se constituye: cambia el quórum exigido.</p>
        <div className="flex flex-wrap gap-4 text-sm text-tinta">
          {[1, 2].map((n) => (
            <label key={n} className="flex items-center gap-2">
              <input type="radio" name="citacion" checked={citacion === n} onChange={() => setCitacion(n)} />
              {n === 1 ? `Primera citación (${asamblea.hora_primera} h)` : `Segunda citación (${asamblea.hora_segunda} h)`}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Boton onClick={() => accion(() => iniciarAsamblea(asamblea.id, citacion))} textoCargando="Iniciando…"><Play size={16} /> Iniciar asamblea</Boton>
          {!anulando ? (
            <Boton variante="secundario" onClick={() => setAnulando(true)}><Ban size={16} /> Anular</Boton>
          ) : (
            <>
              <Boton variante="peligro" onClick={() => accion(() => anularAsamblea(asamblea.id))} textoCargando="Anulando…">Sí, anular la asamblea</Boton>
              <Boton variante="secundario" onClick={() => setAnulando(false)}>No</Boton>
            </>
          )}
        </div>
      </div>
    </>
  )
}

function Asistencia({ asamblea, unidades, votos, accion }) {
  const [abierta, setAbierta] = useState(false)
  const [filtro, setFiltro] = useState('')
  const enSala = new Set(asamblea.asistentes || [])
  const aDistancia = new Set(votos.filter((v) => v.origen === 'remoto').map((v) => v.unidad_etiqueta))
  const visibles = unidades.filter((u) => u.toLowerCase().includes(filtro.trim().toLowerCase()))

  const alternar = (etiqueta) => {
    const lista = enSala.has(etiqueta) ? [...enSala].filter((e) => e !== etiqueta) : [...enSala, etiqueta]
    return accion(() => guardarAsistentes(asamblea.id, lista))
  }

  return (
    <div className="tarjeta flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-tinta-fuerte">Asistencia en la sala · {enSala.size}</h3>
        <Boton variante="secundario" onClick={() => setAbierta((v) => !v)}>{abierta ? 'Ocultar' : 'Anotar asistencia'}</Boton>
      </div>
      <p className="text-xs text-tinta-suave">Quien vota desde su celular cuenta como presente a distancia ({aDistancia.size} hasta ahora). Anota acá a quienes están en la sala, o representados con poder.</p>
      {abierta && (
        <>
          <input aria-label="Buscar unidad" placeholder="Buscar unidad" value={filtro} onChange={(e) => setFiltro(e.target.value)} className={campo} />
          <ul className="grid max-h-80 gap-1 overflow-y-auto sm:grid-cols-2">
            {visibles.map((u) => (
              <li key={u}>
                <label className="flex min-h-[40px] items-center gap-2 rounded-xl px-2 text-sm text-tinta hover:bg-gray-50">
                  <input type="checkbox" checked={enSala.has(u)} onChange={() => alternar(u)} />
                  {u}{aDistancia.has(u) ? <span className="text-xs text-tinta-suave">(votó a distancia)</span> : null}
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function Materia({ numero, materia, asamblea, votos, pesos, presentes, unidades, enCurso, quorumOk, accion }) {
  const r = resultadoMateria({ materia, votos, pesos, presentes })
  const [unidad, setUnidad] = useState('')
  const [opcion, setOpcion] = useState('si')
  const yaVotaron = new Set(votos.filter((v) => v.materia_id === materia.id).map((v) => v.unidad_etiqueta))
  const sala = votos.filter((v) => v.materia_id === materia.id && v.origen === 'presencial').sort((a, b) => porEtiqueta(a.unidad_etiqueta, b.unidad_etiqueta))
  const aprobada = quorumOk && r.aprobada

  return (
    <div className="tarjeta flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-start gap-2">
        <h3 className="flex-1 font-semibold text-tinta-fuerte">{numero}. {materia.texto}</h3>
        {enCurso && (
          <Boton variante="secundario" onClick={() => accion(() => cambiarMateria(asamblea, materia.id, { abierta: !materia.abierta }))}>
            {materia.abierta ? <><Lock size={16} /> Cerrar votación</> : <><LockOpen size={16} /> Abrir votación</>}
          </Boton>
        )}
      </div>
      <p className="text-xs text-tinta-suave">Se aprueba con: {textoRegla(materia)}.{materia.abierta && enCurso ? ' Votación abierta.' : ''}</p>
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        {[['A favor', r.si, r.unidades.si], ['En contra', r.no, r.unidades.no], ['Abstención', r.abstencion, r.unidades.abstencion]].map(([t, v, n]) => (
          <div key={t} className="rounded-xl bg-gray-50 p-2">
            <p className="text-xs text-tinta-suave">{t}</p>
            <p className="font-semibold text-tinta-fuerte">{pct(v)}</p>
            <p className="text-xs text-tinta-suave">{n} unid.</p>
          </div>
        ))}
      </div>
      <p className={`flex items-center gap-2 text-sm ${aprobada ? 'text-green-800' : 'text-tinta-suave'}`}>
        {aprobada && <CheckCircle2 size={16} />}
        A favor {pct(r.pctSi)} {r.regla === 'pct_total' ? 'del total' : 'de los presentes'}; se requiere {r.regla === 'mayoria_asistentes' ? 'más de 50%' : `${r.requerido}%`}. {aprobada ? 'Aprobada.' : quorumOk ? 'Todavía no se aprueba.' : 'Sin quórum, no hay acuerdo válido.'}
      </p>

      {enCurso && (
        <div className="flex flex-col gap-2 rounded-xl border border-borde p-3">
          <p className="text-sm font-medium text-tinta">Anotar un voto de la sala</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_10rem_auto]">
            <select aria-label="Unidad que vota" value={unidad} onChange={(e) => setUnidad(e.target.value)} className={campo}>
              <option value="">Unidad…</option>
              {unidades.filter((u) => !yaVotaron.has(u)).map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
            <select aria-label="Voto" value={opcion} onChange={(e) => setOpcion(e.target.value)} className={campo}>
              {Object.entries(OPCIONES_VOTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <Boton disabled={!unidad} onClick={() => accion(async () => { await anotarVoto(asamblea.condominio_id, asamblea.id, materia.id, unidad, opcion); setUnidad('') })} textoCargando="Anotando…">Anotar</Boton>
          </div>
          {sala.length > 0 && (
            <ul className="flex flex-col divide-y divide-borde text-sm">
              {sala.map((v) => (
                <li key={v.id} className="flex items-center gap-2 py-1.5">
                  <span className="flex-1 text-tinta">{v.unidad_etiqueta}: {OPCIONES_VOTO[v.opcion]}</span>
                  <button type="button" onClick={() => accion(() => borrarVoto(v.id))} className="toque rounded-xl text-tinta-suave hover:bg-gray-100" aria-label={`Borrar el voto de ${v.unidad_etiqueta}`}><Trash2 size={15} /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

function Cierre({ asamblea, votos, pesos, accion }) {
  const [acta, setActa] = useState({ presidente: '', secretario: '', observaciones: '' })
  const [confirmando, setConfirmando] = useState(false)
  const poner = (c) => setActa((x) => ({ ...x, ...c }))

  function cerrar() {
    const { constitucion, resultados } = resumenAlCerrar({ asamblea, votos, pesos })
    const limpia = {
      presidente: acta.presidente.trim().slice(0, 80),
      secretario: acta.secretario.trim().slice(0, 80),
      observaciones: acta.observaciones.trim().slice(0, 2000),
    }
    return accion(() => cerrarAsamblea(asamblea, { resultados, constitucion, acta: limpia }))
  }

  return (
    <div className="tarjeta flex flex-col gap-3 p-5">
      <h3 className="font-semibold text-tinta-fuerte">Cerrar y generar el acta</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <input aria-label="Quién presidió" placeholder="Quién presidió la asamblea" maxLength={80} value={acta.presidente} onChange={(e) => poner({ presidente: e.target.value })} className={campo} />
        <input aria-label="Secretario o ministro de fe" placeholder="Secretario o ministro de fe" maxLength={80} value={acta.secretario} onChange={(e) => poner({ secretario: e.target.value })} className={campo} />
      </div>
      <textarea aria-label="Observaciones" placeholder="Observaciones para el acta (opcional)" maxLength={2000} rows={3} value={acta.observaciones} onChange={(e) => poner({ observaciones: e.target.value })} className={campo} />
      <p className="text-xs text-tinta-suave">Al cerrar se guardan los resultados, se cierran todas las votaciones y la asamblea ya no se puede modificar.</p>
      {!confirmando ? (
        <Boton onClick={() => setConfirmando(true)}>Cerrar asamblea</Boton>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Boton onClick={cerrar} textoCargando="Cerrando…">Sí, cerrar ahora</Boton>
          <Boton variante="secundario" onClick={() => setConfirmando(false)}>Todavía no</Boton>
        </div>
      )}
    </div>
  )
}

// ── Alícuotas ─────────────────────────────────────────────────────────────

function Alicuotas({ condominioId, unidades, alicuotas, puedeEditar, alGuardar }) {
  const [texto, setTexto] = useState('')
  const [mensaje, setMensaje] = useState(null)
  const lectura = useMemo(() => leerPlanillaAlicuotas(texto, unidades), [texto, unidades])
  const cargadas = Object.keys(alicuotas || {}).length
  const suma = Object.values(alicuotas || {}).reduce((a, b) => a + Number(b || 0), 0)
  const nuevas = Object.keys(lectura.valores).length

  async function guardar() {
    setMensaje(null)
    try {
      await guardarAlicuotas(condominioId, lectura.valores)
      alGuardar(lectura.valores)
      setTexto('')
      setMensaje({ tono: 'verde', texto: `Listo: ${nuevas} unidades con su alícuota.` })
    } catch (err) {
      setMensaje({ tono: 'rojo', texto: err.message || 'No se pudo guardar.' })
    }
  }

  return (
    <section className="tarjeta flex flex-col gap-3 p-5">
      <h2 className="font-semibold text-tinta-fuerte">Derechos de cada unidad (alícuotas)</h2>
      <p className="text-sm text-tinta-suave">
        El quórum de una asamblea se mide en derechos, no en personas. {cargadas
          ? `Hay ${cargadas} de ${unidades.length} unidades con alícuota (suman ${pct(suma)}; se escalan a 100%).`
          : 'Todavía no hay alícuotas: cada unidad cuenta igual.'}
      </p>
      {puedeEditar ? (
        <>
          <p className="text-xs text-tinta-suave">Pega la planilla del reglamento o de la escritura, una unidad por línea: «Torre A; 101; 1,25». Reemplaza la planilla anterior completa.</p>
          <textarea aria-label="Planilla de alícuotas" rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={'Torre A; 101; 1,25\nTorre A; 102; 1,30'} className={`${campo} font-mono text-sm`} />
          {texto.trim() && (
            <p className="text-sm text-tinta">
              {nuevas} unidades leídas.
              {lectura.errores.length > 0 && ` ${lectura.errores.length} líneas con error (${lectura.errores.slice(0, 2).join('; ')}).`}
              {lectura.desconocidas.length > 0 && ` ${lectura.desconocidas.length} unidades que no existen en el edificio (${lectura.desconocidas.slice(0, 3).join(', ')}).`}
            </p>
          )}
          {mensaje && <Aviso tono={mensaje.tono}>{mensaje.texto}</Aviso>}
          <Boton onClick={guardar} disabled={nuevas === 0} textoCargando="Guardando…">Guardar alícuotas</Boton>
        </>
      ) : (
        <p className="text-xs text-tinta-suave">Las carga la administración.</p>
      )}
    </section>
  )
}
