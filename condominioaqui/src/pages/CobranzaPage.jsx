import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ClipboardCopy, HandCoins, MessageCircle, NotebookPen, Percent, ShieldAlert } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCondominio } from '../hooks/useCondominio'
import { suscribirCobrosPendientes, suscribirUnidades } from '../services/gastosComunesService'
import { anotarGestion, guardarConfigCobranza, suscribirConfigCobranza, suscribirGestiones } from '../services/cobranzaService'
import { enlaceDeCuenta, etiquetaPeriodo, formatearFechaISO, formatearMonto, hoyISO } from '../utils/gastosComunes'
import {
  DIAS_GRACIA_MAXIMO,
  ETAPAS_COBRANZA,
  NOTA_GESTION_MAXIMA,
  TIPOS_GESTION,
  leerConfigMora,
  leerTasa,
  morososDelEdificio,
  resumenMorosidad,
  textoAvisoMoroso,
  tiposGestionPara,
} from '../utils/cobranza'
import Boton from '../components/common/Boton'
import Modal from '../components/common/Modal'
import Spinner from '../components/common/Spinner'
import LayoutPanel from '../components/layout/LayoutPanel'

// Cobranza: "/panel/cobranza". Quién debe, desde cuándo, en qué etapa va y qué se ha hecho.
//
//   ADMINISTRADOR  configura el interés por mora, anota gestiones, copia o abre el recordatorio
//   COMITE         mira todo y anota sus acuerdos (la suspensión de servicios necesita su
//                  autorización, Ley 21.442 art. 36)
//
// La lista sale de los cobros pendientes (los mismos de Gastos comunes) y la bitácora de
// gestiones_cobranza. Las etapas y la base legal están en utils/cobranza.js.

const campo = 'w-full rounded-2xl border border-gray-300 p-3 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const COLOR_ETAPA = {
  1: 'bg-amber-50 text-amber-800 ring-amber-200',
  2: 'bg-orange-50 text-orange-800 ring-orange-200',
  3: 'bg-red-50 text-red-800 ring-red-200',
  4: 'bg-red-600 text-white ring-red-700',
}

const fechaCorta = (t) => {
  const d = t?.toDate?.() ?? (t instanceof Date ? t : null)
  return d ? d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' }) : 'recién'
}

export default function CobranzaPage() {
  const { perfil } = useAuth()
  const { condominio, cargando } = useCondominio(perfil?.condominio_id)
  const esAdministracion = perfil?.rol === 'ADMINISTRADOR'
  const [hoy] = useState(() => hoyISO())

  const [pendientes, setPendientes] = useState(null)
  const [gestiones, setGestiones] = useState(null)
  const [unidades, setUnidades] = useState([])
  const [config, setConfig] = useState(undefined)
  const [filtro, setFiltro] = useState('todas')
  const [anotando, setAnotando] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!condominio?.id) return
    const fallo = () => setError('No pudimos leer todos los datos. Revisa tu conexión.')
    const quitar = [
      suscribirCobrosPendientes(condominio.id, setPendientes),
      suscribirGestiones(condominio.id, setGestiones, fallo),
      suscribirConfigCobranza(condominio.id, setConfig, fallo),
    ]
    // El comité no lee las unidades: son las llaves de cada hogar.
    if (esAdministracion) quitar.push(suscribirUnidades(condominio.id, setUnidades))
    return () => quitar.forEach((q) => q())
  }, [condominio?.id, esAdministracion])

  const morosos = useMemo(
    () => (pendientes && gestiones ? morososDelEdificio(pendientes, { hoy, gestiones }) : null),
    [pendientes, gestiones, hoy],
  )
  const resumen = useMemo(() => (morosos ? resumenMorosidad(morosos) : null), [morosos])
  const porCodigo = useMemo(() => new Map(unidades.map((u) => [u.codigo, u])), [unidades])
  const visibles = (morosos || []).filter((m) => filtro === 'todas' || String(m.etapa) === filtro)

  if (cargando || !condominio) {
    return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>
  }

  function textoPara(m) {
    const unidad = porCodigo.get(m.codigo_unidad)
    return textoAvisoMoroso({
      edificio: condominio.nombre,
      moroso: m,
      enlaceCuenta: unidad ? enlaceDeCuenta(window.location.origin, condominio.id, unidad.codigo) : null,
      formatearMonto,
      etiquetaPeriodo,
    })
  }

  async function copiar(m) {
    try {
      await navigator.clipboard.writeText(textoPara(m))
      setAviso(`Copiamos el recordatorio de ${m.unidad_etiqueta}. Pégalo en el WhatsApp o correo del propietario.`)
    } catch {
      setAviso('Tu navegador no dejó copiar. Abre el recordatorio por WhatsApp o cópialo a mano.')
    }
  }

  return (
    <LayoutPanel
      condominio={condominio}
      titulo="Cobranza"
      subtitulo="Morosidad por unidad, etapas de seguimiento e interés por mora"
    >
      <div className="flex flex-col gap-5">
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        {aviso && (
          <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">{aviso}</p>
        )}

        {resumen && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Cifra titulo="Unidades morosas" valor={resumen.unidades} />
            <Cifra titulo="Deuda vencida" valor={formatearMonto(resumen.deuda)} />
            <Cifra titulo="Escaladas al comité" valor={resumen.porEtapa[3] + resumen.porEtapa[4]} />
            <Cifra titulo="Con 3 o más cuotas" valor={resumen.conSuspensionPosible} nota="Art. 20 n°9" />
          </div>
        )}

        <ConfigMora condominioId={condominio.id} config={config} puedeEditar={esAdministracion} />

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtrar por etapa">
          {[['todas', 'Todas'], ...ETAPAS_COBRANZA.slice(1).map((e) => [String(e.id), e.titulo])].map(([id, texto]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filtro === id}
              onClick={() => setFiltro(id)}
              className={`min-h-[36px] rounded-full px-3 text-sm font-medium ring-1 transition-colors ${
                filtro === id ? 'bg-primary text-white ring-primary' : 'bg-white text-tinta ring-borde hover:ring-primary/40'
              }`}
            >
              {texto}
              {resumen && id !== 'todas' && resumen.porEtapa[Number(id)] > 0 && ` · ${resumen.porEtapa[Number(id)]}`}
            </button>
          ))}
        </div>

        {morosos === null ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : visibles.length === 0 ? (
          <div className="tarjeta flex flex-col items-center gap-2 py-10 text-center">
            <HandCoins className="text-tinta-tenue" size={32} />
            <p className="font-medium text-tinta-fuerte">{morosos.length === 0 ? 'No hay cuotas vencidas' : 'Ninguna unidad en esta etapa'}</p>
            <p className="max-w-sm text-sm text-tinta-suave">
              {morosos.length === 0
                ? 'Todas las unidades están al día o tienen su comprobante en revisión.'
                : 'Prueba con otra etapa o con «Todas».'}
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {visibles.map((m) => (
              <TarjetaMoroso
                key={m.unidad_etiqueta}
                moroso={m}
                gestiones={(gestiones || []).filter((g) => g.unidad_etiqueta === m.unidad_etiqueta)}
                esAdministracion={esAdministracion}
                telefono={porCodigo.get(m.codigo_unidad)?.contacto_whatsapp || ''}
                onCopiar={() => copiar(m)}
                texto={() => textoPara(m)}
                onAnotar={() => setAnotando(m)}
              />
            ))}
          </ul>
        )}

        <p className="text-xs text-tinta-tenue">
          Las etapas siguen la Ley 21.442: convenio de pago (art. 6°), informar al comité las gestiones de cobro
          (art. 20 n°4) y, con tres o más cuotas, la suspensión de servicios con acuerdo del comité (art. 20 n°9 y
          art. 36), que nunca puede cortar la luz donde vive una persona electrodependiente. Es una guía, no asesoría legal.
          {' '}<Link to="/panel/gastos-comunes" className="font-medium text-primary hover:underline">Ver los cobros</Link>
        </p>
      </div>

      {anotando && (
        <ModalGestion
          condominioId={condominio.id}
          moroso={anotando}
          rol={perfil.rol}
          onCerrar={() => setAnotando(null)}
          onListo={(texto) => { setAnotando(null); setAviso(texto) }}
        />
      )}
    </LayoutPanel>
  )
}

function Cifra({ titulo, valor, nota }) {
  return (
    <div className="tarjeta p-4">
      <p className="text-xs text-tinta-suave">{titulo}</p>
      <p className="mt-1 text-xl font-bold tabular-nums text-tinta-fuerte">{valor}</p>
      {nota && <p className="text-[11px] text-tinta-tenue">{nota}</p>}
    </div>
  )
}

function TarjetaMoroso({ moroso, gestiones, esAdministracion, telefono, onCopiar, texto, onAnotar }) {
  const [verBitacora, setVerBitacora] = useState(false)
  const etapa = ETAPAS_COBRANZA[moroso.etapa]
  const ultima = moroso.ultimaGestion
  const wa = telefono ? `https://wa.me/${telefono.replace(/\D/g, '')}?text=${encodeURIComponent(texto())}` : null

  return (
    <li className="tarjeta p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold text-tinta-fuerte">{moroso.unidad_etiqueta}</h3>
          <p className="text-sm text-tinta-suave">
            {moroso.cuotasVencidas} {moroso.cuotasVencidas === 1 ? 'cuota vencida' : 'cuotas vencidas'} · {moroso.diasAtraso} días de atraso
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="text-lg font-bold tabular-nums text-tinta-fuerte">{formatearMonto(moroso.deuda)}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${COLOR_ETAPA[moroso.etapa]}`}>
            {moroso.etapa}. {etapa.titulo}
          </span>
        </div>
      </div>

      <p className="mt-2 text-xs text-tinta-suave">{moroso.cobros.map((c) => `${etiquetaPeriodo(c.periodo)} (venció ${formatearFechaISO(c.vencimiento)})`).join(' · ')}</p>
      <p className="mt-2 flex items-start gap-2 rounded-xl bg-gray-50 p-2.5 text-sm text-tinta">
        {moroso.etapa >= 3 ? <ShieldAlert size={16} className="mt-0.5 shrink-0 text-red-700" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-700" />}
        <span>{etapa.accion}</span>
      </p>

      {moroso.etapa >= 3 && !moroso.escaladaAlComite && (
        <p className="mt-2 text-xs font-medium text-red-700">Todavía no se ha informado al comité.</p>
      )}

      <p className="mt-2 text-xs text-tinta-suave">
        {ultima ? `Última gestión: ${TIPOS_GESTION[ultima.tipo]?.texto || ultima.tipo}, ${fechaCorta(ultima.creado_en)}.` : 'Sin gestiones anotadas.'}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        {esAdministracion && (
          <>
            <Boton variante="secundario" onClick={onCopiar}><ClipboardCopy size={15} /> Copiar recordatorio</Boton>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-gray-300 px-4 text-sm font-medium text-tinta hover:border-primary hover:text-primary">
                <MessageCircle size={15} /> Abrir en WhatsApp
              </a>
            )}
          </>
        )}
        <Boton variante="secundario" onClick={onAnotar}>
          <NotebookPen size={15} /> {esAdministracion ? 'Anotar gestión' : 'Anotar acuerdo'}
        </Boton>
        {gestiones.length > 0 && (
          <button type="button" onClick={() => setVerBitacora((v) => !v)} className="min-h-[44px] px-2 text-sm font-medium text-primary hover:underline" aria-expanded={verBitacora}>
            {verBitacora ? 'Ocultar bitácora' : `Ver bitácora (${gestiones.length})`}
          </button>
        )}
      </div>

      {verBitacora && (
        <ul className="mt-3 flex flex-col gap-2 border-t border-borde pt-3">
          {gestiones.map((g) => (
            <li key={g.id} className="text-sm">
              <span className="font-medium text-tinta-fuerte">{TIPOS_GESTION[g.tipo]?.texto || g.tipo}</span>
              <span className="text-tinta-suave"> · {fechaCorta(g.creado_en)} · {g.rol === 'COMITE' ? 'Comité' : 'Administración'}</span>
              {g.nota && <p className="whitespace-pre-line text-tinta">{g.nota}</p>}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

function ModalGestion({ condominioId, moroso, rol, onCerrar, onListo }) {
  const tipos = tiposGestionPara(rol)
  const sugerido = rol === 'COMITE' ? 'acuerdo_comite' : moroso.etapa >= 4 ? 'escalado_presidente' : moroso.etapa === 3 ? 'escalado_comite' : moroso.etapa === 2 ? 'aviso' : 'llamada'
  const [tipo, setTipo] = useState(tipos.some((t) => t.id === sugerido) ? sugerido : tipos[0]?.id)
  const [nota, setNota] = useState('')
  const [error, setError] = useState(null)
  const notaObligatoria = rol === 'COMITE'

  async function guardar() {
    setError(null)
    try {
      await anotarGestion(condominioId, { unidadEtiqueta: moroso.unidad_etiqueta, tipo, nota, rol })
      onListo(`Quedó anotado en la bitácora de ${moroso.unidad_etiqueta}.`)
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  return (
    <Modal titulo={rol === 'COMITE' ? 'Anotar acuerdo del comité' : 'Anotar gestión de cobranza'} subtitulo={moroso.unidad_etiqueta} onCerrar={onCerrar}>
      <div className="flex flex-col gap-3">
        <div>
          <label htmlFor="gestion-tipo" className="mb-1 block text-sm font-medium text-tinta">Qué se hizo</label>
          <select id="gestion-tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo}>
            {tipos.map((t) => <option key={t.id} value={t.id}>{t.texto}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="gestion-nota" className="mb-1 block text-sm font-medium text-tinta">
            Detalle {notaObligatoria ? '' : '(opcional)'}
          </label>
          <textarea
            id="gestion-nota"
            rows={4}
            maxLength={NOTA_GESTION_MAXIMA}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder={rol === 'COMITE' ? 'Por ejemplo: se autoriza suspender el servicio de cable desde el 15 de enero.' : 'Por ejemplo: convenio en 3 cuotas desde enero.'}
            className={campo}
          />
          <p className="mt-1 text-xs text-tinta-tenue">Queda como constancia: no se edita ni se borra. No escribas datos de salud ni de terceros.</p>
        </div>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <div className="flex gap-3 pt-1">
          <Boton variante="secundario" onClick={onCerrar}>Cancelar</Boton>
          <Boton className="flex-1" onClick={guardar} disabled={!tipo || (notaObligatoria && !nota.trim())} textoCargando="Guardando…">Guardar</Boton>
        </div>
      </div>
    </Modal>
  )
}

function ConfigMora({ condominioId, config, puedeEditar }) {
  const vigente = leerConfigMora(config)
  const [editando, setEditando] = useState(false)
  const [tasa, setTasa] = useState('')
  const [gracia, setGracia] = useState('0')
  const [error, setError] = useState(null)

  function abrir() {
    setTasa(vigente ? String(vigente.tasaMensual).replace('.', ',') : '')
    setGracia(String(vigente?.diasGracia ?? 0))
    setError(null)
    setEditando(true)
  }

  async function guardar() {
    const tasaLeida = tasa.trim() === '0' ? 0 : leerTasa(tasa)
    const graciaLeida = Number(gracia)
    if (tasaLeida === null) return setError('Escribe la tasa mensual del reglamento, por ejemplo 1,5. Si no cobran interés, escribe 0.')
    if (!Number.isInteger(graciaLeida) || graciaLeida < 0 || graciaLeida > DIAS_GRACIA_MAXIMO) return setError(`Los días de gracia van de 0 a ${DIAS_GRACIA_MAXIMO}.`)
    try {
      await guardarConfigCobranza(condominioId, { tasaMensual: tasaLeida, diasGracia: graciaLeida, vigenteDesde: config?.vigente_desde })
      setEditando(false)
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e intenta de nuevo.')
    }
  }

  if (config === undefined) return null

  return (
    <section className="tarjeta p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Percent size={18} className="mt-0.5 shrink-0 text-primary" />
          <div>
            <h3 className="font-semibold text-tinta-fuerte">Interés por mora</h3>
            <p className="text-sm text-tinta-suave">
              {vigente
                ? `${String(vigente.tasaMensual).replace('.', ',')}% mensual${vigente.diasGracia ? `, con ${vigente.diasGracia} días de gracia` : ''}. Se suma al generar el cobro del mes siguiente${vigente.vigenteDesde ? `, por la mora desde el ${formatearFechaISO(vigente.vigenteDesde)}` : ''}.`
                : 'No se está cobrando interés por mora.'}
            </p>
          </div>
        </div>
        {puedeEditar && !editando && (
          <Boton variante="secundario" onClick={abrir}>{vigente ? 'Cambiar' : 'Configurar'}</Boton>
        )}
      </div>

      {editando && (
        <div className="mt-4 flex flex-col gap-3 border-t border-borde pt-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="mora-tasa" className="mb-1 block text-sm font-medium text-tinta">Tasa mensual (%)</label>
              <input id="mora-tasa" type="text" inputMode="decimal" placeholder="1,5" value={tasa} onChange={(e) => setTasa(e.target.value)} className={campo} />
            </div>
            <div>
              <label htmlFor="mora-gracia" className="mb-1 block text-sm font-medium text-tinta">Días de gracia</label>
              <input id="mora-gracia" type="number" min={0} max={DIAS_GRACIA_MAXIMO} value={gracia} onChange={(e) => setGracia(e.target.value)} className={campo} />
            </div>
          </div>
          <p className="text-xs text-tinta-suave">
            Usa la tasa de tu reglamento de copropiedad (o del reglamento tipo). La Ley 21.442 (art. 7°) no permite
            que supere el 50% del interés corriente bancario que publica la CMF cada mes: revísalo antes de guardar.
            El interés es simple, no se calcula sobre interés, y no se cobra hacia atrás: corre desde el día en que lo
            activas.
          </p>
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div className="flex gap-3">
            <Boton variante="secundario" onClick={() => setEditando(false)}>Cancelar</Boton>
            <Boton onClick={guardar} textoCargando="Guardando…">Guardar</Boton>
          </div>
        </div>
      )}
    </section>
  )
}
