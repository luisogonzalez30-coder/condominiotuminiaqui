import {
  addDoc, collection, deleteDoc, doc, getDocs, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { auth, db } from '../firebase/firebase'
import { idRendicion, ESTADO_RENDICION } from '../utils/finanzas'
import { ESTADO_PRESUPUESTO, idPresupuesto } from '../utils/presupuesto'
import { subirDocumento } from './storageService'

// Cuenta mensual del comité (Ley 21.442 art. 21). Qué puede cada rol está en firestore.rules
// (movimientos_caja y rendiciones); las sumas, en utils/finanzas.js.
//
//   movimientos_caja/{auto}         ingresos y egresos anotados por la administración
//   rendiciones/{condominio}__{mes} la cuenta enviada al comité y su decisión
//
// Sin orderBy en las consultas: igualdad + orden pediría índices compuestos. Se ordena aquí.

const colMovimientos = () => collection(db, 'movimientos_caja')
const colRendiciones = () => collection(db, 'rendiciones')

function uidActual() {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Tu sesión venció. Vuelve a iniciar sesión.')
  return uid
}

export function suscribirMovimientosDelMes(condominioId, periodo, callback, alFallar) {
  if (!condominioId || !periodo) return () => {}
  return onSnapshot(
    query(colMovimientos(), where('condominio_id', '==', condominioId), where('periodo', '==', periodo)),
    (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      lista.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))
      callback(lista)
    },
    (error) => {
      console.error('[finanzasService] Error al leer los movimientos del mes:', error)
      alFallar?.(error)
      callback([])
    },
  )
}

export function suscribirRendiciones(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    query(colRendiciones(), where('condominio_id', '==', condominioId)),
    (snap) => callback(new Map(snap.docs.map((d) => [d.data().periodo, { id: d.id, ...d.data() }]))),
    (error) => {
      console.error('[finanzasService] Error al leer las cuentas enviadas:', error)
      alFallar?.(error)
      callback(new Map())
    },
  )
}

// `datos` ya validado con validarMovimiento(). Con `id`, corrige; sin él, crea.
export async function guardarMovimiento(condominioId, datos, { id = null, archivo = null } = {}) {
  const uid = uidActual()
  const respaldo = archivo ? { respaldo_url: await subirDocumento(archivo, `respaldos/${condominioId}/${datos.periodo}`) } : {}
  if (id) {
    return updateDoc(doc(db, 'movimientos_caja', id), {
      ...datos,
      ...respaldo,
      actualizado_en: serverTimestamp(),
      actualizado_por: uid,
    })
  }
  return addDoc(colMovimientos(), {
    ...datos,
    ...respaldo,
    condominio_id: condominioId,
    creado_en: serverTimestamp(),
    creado_por: uid,
  })
}

export const borrarMovimiento = (id) => deleteDoc(doc(db, 'movimientos_caja', id))

// Los gastos de reportes cerrados (egresosDesdeSolicitudes). El id lleva el de la solicitud: si
// ya estaba importado, no se repite (la pantalla solo manda los que faltan).
export async function importarEgresos(condominioId, lista) {
  const uid = uidActual()
  for (let i = 0; i < lista.length; i += 20) {
    const lote = writeBatch(db)
    for (const { id, ...datos } of lista.slice(i, i + 20)) {
      lote.set(doc(db, 'movimientos_caja', id), {
        ...datos,
        condominio_id: condominioId,
        creado_en: serverTimestamp(),
        creado_por: uid,
      })
    }
    await lote.commit()
  }
}

// Envía (o reenvía, si el comité la observó) la cuenta del mes con la foto de sus totales.
export function enviarRendicion(condominioId, foto, { nota = '', anterior = null } = {}) {
  const uid = uidActual()
  const datos = {
    condominio_id: condominioId,
    periodo: foto.periodo,
    estado: ESTADO_RENDICION.ENVIADA,
    saldo_inicial: foto.saldo_inicial,
    ingresos: foto.ingresos,
    ingresos_por_categoria: foto.ingresos_por_categoria,
    egresos_total: foto.egresos_total,
    egresos_por_categoria: foto.egresos_por_categoria,
    cantidad_movimientos: foto.cantidad_movimientos,
    egresos_sin_documento: foto.egresos_sin_documento,
    saldo_final: foto.saldo_final,
    nota_administracion: String(nota || '').trim().slice(0, 1000),
    envios: (anterior?.envios || 0) + 1,
    enviada_por: uid,
    enviada_en: serverTimestamp(),
  }
  // Al reenviar se conserva la observación del comité, para que se vea qué se corrigió.
  if (anterior?.revision) datos.revision = anterior.revision
  return setDoc(doc(db, 'rendiciones', idRendicion(condominioId, foto.periodo)), datos)
}

// El comité aprueba u observa (la observación exige una nota: lo pide la regla).
export function decidirRendicion(rendicionId, { aprobar, nota = '' }) {
  const uid = uidActual()
  return updateDoc(doc(db, 'rendiciones', rendicionId), {
    estado: aprobar ? ESTADO_RENDICION.APROBADA : ESTADO_RENDICION.OBSERVADA,
    revision: {
      decision: aprobar ? 'aprobada' : 'observada',
      nota: String(nota || '').trim().slice(0, 1000),
      por: uid,
      en: serverTimestamp(),
    },
  })
}

// ── Fondo común de reserva (Ley 21.442 art. 39) ──────────────────────────────
//
//   condominios/{id}/documentos/fondo_reserva  recargo, reserva del personal, saldo de partida
//   movimientos_fondo/{auto}                   ingresos y usos (los usos los autoriza el comité)

const refConfigFondo = (condominioId) => doc(db, 'condominios', condominioId, 'documentos', 'fondo_reserva')

export function suscribirConfigFondo(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    refConfigFondo(condominioId),
    (snap) => callback(snap.exists() ? snap.data() : null),
    (error) => {
      console.error('[finanzasService] Error al leer la configuración del fondo:', error)
      alFallar?.(error)
      callback(null)
    },
  )
}

export function guardarConfigFondo(condominioId, { porcentajeRecargo, porcentajePersonal, saldoInicial, saldoInicialFecha }) {
  return setDoc(refConfigFondo(condominioId), {
    porcentaje_recargo: porcentajeRecargo,
    porcentaje_personal: porcentajePersonal,
    saldo_inicial: saldoInicial,
    saldo_inicial_fecha: saldoInicialFecha,
    actualizado_en: serverTimestamp(),
    actualizado_por: uidActual(),
  })
}

export function suscribirMovimientosFondo(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    query(collection(db, 'movimientos_fondo'), where('condominio_id', '==', condominioId)),
    (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      lista.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))
      callback(lista)
    },
    (error) => {
      console.error('[finanzasService] Error al leer los movimientos del fondo:', error)
      alFallar?.(error)
      callback([])
    },
  )
}

// `datos` ya validado con validarMovimientoFondo().
export function anotarMovimientoFondo(condominioId, datos) {
  return addDoc(collection(db, 'movimientos_fondo'), {
    ...datos,
    condominio_id: condominioId,
    creado_en: serverTimestamp(),
    creado_por: uidActual(),
  })
}

export const borrarMovimientoFondo = (id) => deleteDoc(doc(db, 'movimientos_fondo', id))

// El comité autoriza o rechaza un uso (rechazar exige motivo: lo pide la regla).
export function decidirUsoFondo(id, { autorizar, nota = '' }) {
  return updateDoc(doc(db, 'movimientos_fondo', id), {
    estado: autorizar ? 'Autorizado' : 'Rechazado',
    autorizacion: { por: uidActual(), en: serverTimestamp(), nota: String(nota || '').trim().slice(0, 500) },
  })
}

// ── Presupuesto anual (Ley 21.442 art. 22) ───────────────────────────────────
//
//   presupuestos/{condominio}__{AAAA-MM}  doce meses desde ese mes; lo aprueba el comité

export function suscribirPresupuestos(condominioId, callback, alFallar) {
  if (!condominioId) return () => {}
  return onSnapshot(
    query(collection(db, 'presupuestos'), where('condominio_id', '==', condominioId)),
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.desde.localeCompare(a.desde))),
    (error) => {
      console.error('[finanzasService] Error al leer los presupuestos:', error)
      alFallar?.(error)
      callback([])
    },
  )
}

// Los egresos de varios meses de una vez (para comparar y para proponer partidas). Igualdad +
// `in` no pide índice compuesto; el tipo se filtra aquí para no pedir uno.
export async function leerEgresosDePeriodos(condominioId, periodos) {
  const lotes = []
  for (let i = 0; i < periodos.length; i += 30) lotes.push(periodos.slice(i, i + 30))
  const snaps = await Promise.all(
    lotes.map((lote) => getDocs(query(collection(db, 'movimientos_caja'), where('condominio_id', '==', condominioId), where('periodo', 'in', lote)))),
  )
  return snaps.flatMap((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }))).filter((m) => m.tipo === 'egreso')
}

// `datos` validado con validarPresupuesto(). Sin `existente`, crea el borrador.
export function guardarPresupuesto(condominioId, datos, { existente = null, fondoDisponible = 0, enviar = false } = {}) {
  const uid = uidActual()
  const ref = doc(db, 'presupuestos', idPresupuesto(condominioId, datos.desde))
  const cifras = {
    partidas: datos.partidas,
    ingresos_proyectados: datos.ingresos_proyectados,
    uso_fondo_proyectado: datos.uso_fondo_proyectado,
    recargo_pct: datos.recargo_pct,
    nota: datos.nota,
    fondo_disponible: Math.max(0, Math.round(fondoDisponible || 0)),
  }
  const envio = enviar
    ? { estado: ESTADO_PRESUPUESTO.ENVIADO, envios: (existente?.envios || 0) + 1, enviado_en: serverTimestamp(), enviado_por: uid }
    : {}
  if (!existente) {
    return setDoc(ref, {
      condominio_id: condominioId,
      desde: datos.desde,
      estado: ESTADO_PRESUPUESTO.BORRADOR,
      envios: 0,
      ...cifras,
      creado_en: serverTimestamp(),
      creado_por: uid,
    })
  }
  return updateDoc(ref, { ...cifras, ...envio, actualizado_en: serverTimestamp(), actualizado_por: uid })
}

export const borrarPresupuesto = (id) => deleteDoc(doc(db, 'presupuestos', id))

export function decidirPresupuesto(id, { aprobar, nota = '' }) {
  return updateDoc(doc(db, 'presupuestos', id), {
    estado: aprobar ? ESTADO_PRESUPUESTO.APROBADO : ESTADO_PRESUPUESTO.OBSERVADO,
    revision: {
      decision: aprobar ? 'aprobado' : 'observado',
      nota: String(nota || '').trim().slice(0, 1000),
      por: uidActual(),
      en: serverTimestamp(),
    },
  })
}
