import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { db, COLECCIONES } from '../firebase/firebase'
import { generarCodigo } from '../utils/codigoUnidad'
import { ESTADO_COBRO, idCobro } from '../utils/gastosComunes'
import { torresConUnidades } from '../utils/unidades'
import { notificarCobrosEmitidos, notificarComprobanteRevisado } from './notificarService'
import { subirDocumento } from './storageService'

// Gastos comunes. El modelo y, sobre todo, POR QUÉ las reglas son como son está
// en firestore.rules (bloque "GASTOS COMUNES"); esto es el lado del cliente.
//
//   cuentas_unidad/{codigo}            una unidad y su código de acceso
//   gastos_comunes/{codigo}_{periodo}  un cobro (una unidad, un mes)

// Cuántos cobros por lote al generar un mes. Las reglas hacen lecturas por cada
// escritura y Firestore corta un lote en 20: el tope real medido es 18
// (pruebas/gastos-comunes.test.mjs fija el borde). Se usa 15 para tener margen.
// Si las reglas ganan una lectura más, las pruebas fallan y se baja acá.
export const TAMANO_LOTE_COBROS = 15

// Las unidades no leen otros documentos al crearse: caben muchas más por lote.
const TAMANO_LOTE_UNIDADES = 400

function partir(lista, tamano) {
  const trozos = []
  for (let i = 0; i < lista.length; i += tamano) trozos.push(lista.slice(i, i + tamano))
  return trozos
}

const refUnidad = (codigo) => doc(db, COLECCIONES.UNIDADES, codigo)
const refCobro = (codigo, periodo) => doc(db, COLECCIONES.COBROS, idCobro(codigo, periodo))

// Lo que se anota en cada cambio que hace el personal. Las reglas lo exigen:
// una cuenta de dinero tiene que poder responder "quién tocó esto y cuándo".
const firma = (uid) => ({ actualizado_por: uid, actualizado_en: serverTimestamp() })

// ===========================================================================
// Administración
// ===========================================================================

// Todas las unidades del condominio con su código, activas o no. El documento
// trae el id de Firestore (= el código) en `codigo`.
export function suscribirUnidades(condominioId, callback) {
  if (!condominioId) return () => {}
  const consulta = query(collection(db, COLECCIONES.UNIDADES), where('condominio_id', '==', condominioId))
  return onSnapshot(
    consulta,
    (snap) => callback(snap.docs.map((d) => ({ codigo: d.id, ...d.data() }))),
    (error) => {
      console.error('[gastosComunesService] Error al escuchar unidades:', error)
      callback([])
    },
  )
}

// Las unidades que la estructura del condominio declara y todavía no tienen un
// código ACTIVO. Una unidad cuyo código se desactivó (filtrado, cambió el
// propietario) vuelve a aparecer acá: generar los faltantes le emite uno nuevo.
export function unidadesSinCodigo(condominio, unidades) {
  const conCodigoActivo = new Set(unidades.filter((u) => u.activa).map((u) => u.etiqueta))
  return torresConUnidades(condominio)
    .flatMap((torre) => torre.unidades.map((unidad) => ({ torre: torre.nombre, unidad, etiqueta: `${torre.nombre} · ${unidad}` })))
    .filter((u) => !conCodigoActivo.has(u.etiqueta))
}

// Crea un código para cada unidad que falte. Devuelve cuántos creó.
export async function generarCodigosFaltantes({ condominio, unidades, uid }) {
  const faltantes = unidadesSinCodigo(condominio, unidades)
  const yaUsados = new Set(unidades.map((u) => u.codigo))

  for (const grupo of partir(faltantes, TAMANO_LOTE_UNIDADES)) {
    const lote = writeBatch(db)
    for (const u of grupo) {
      // Un choque entre dos códigos de 59 bits no va a pasar, pero el costo de
      // comprobarlo es una línea, y el de sobrescribir la cuenta de otro hogar
      // no lo es. (Las reglas también lo impiden: un setDoc sobre un código ya
      // existente es un update, y ahí solo se puede tocar `activa`.)
      let codigo = generarCodigo()
      while (yaUsados.has(codigo)) codigo = generarCodigo()
      yaUsados.add(codigo)

      lote.set(refUnidad(codigo), {
        condominio_id: condominio.id,
        torre: u.torre,
        unidad: u.unidad,
        etiqueta: u.etiqueta,
        activa: true,
        creada_en: serverTimestamp(),
        creada_por: uid,
      })
    }
    await lote.commit()
  }

  return faltantes.length
}

// Teléfonos de WhatsApp de las unidades (carga masiva, ver utils/cargaResidentes.js). Es el dato
// que necesitan los avisos de cobranza del bot. Solo se toca `contacto_whatsapp`: las reglas no
// admiten ningún otro cambio en una unidad que no sea activarla o desactivarla.
// Va por lotes; si uno falla, los anteriores ya quedaron y el error dice cuántos (repetir la carga
// es seguro: lo ya guardado se ve como "igual").
export async function guardarContactos(cambios, { onProgreso } = {}) {
  let guardados = 0
  try {
    for (const grupo of partir(cambios, TAMANO_LOTE_UNIDADES)) {
      const lote = writeBatch(db)
      for (const c of grupo) lote.update(refUnidad(c.codigo), { contacto_whatsapp: c.contacto_whatsapp })
      await lote.commit()
      guardados += grupo.length
      onProgreso?.(guardados, cambios.length)
    }
  } catch (error) {
    error.guardados = guardados
    error.total = cambios.length
    throw error
  }
  return guardados
}

// Activar / desactivar. Desactivar es la forma de revocar un código filtrado:
// corta de inmediato el acceso del residente a su cuenta y a sus cobros.
export async function cambiarActividadUnidad(codigo, activa) {
  await updateDoc(refUnidad(codigo), { activa })
}

export function suscribirCobrosDelPeriodo(condominioId, periodo, callback) {
  if (!condominioId || !periodo) return () => {}
  const consulta = query(
    collection(db, COLECCIONES.COBROS),
    where('condominio_id', '==', condominioId),
    where('periodo', '==', periodo),
  )
  return onSnapshot(
    consulta,
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => {
      console.error('[gastosComunesService] Error al escuchar los cobros del período:', error)
      callback([])
    },
  )
}

// Todo lo que sigue sin pagarse, de cualquier mes. Acotado por la deuda real
// (no por los años de historia), y es lo que alimenta "pendientes anteriores".
export function suscribirCobrosPendientes(condominioId, callback) {
  if (!condominioId) return () => {}
  const consulta = query(
    collection(db, COLECCIONES.COBROS),
    where('condominio_id', '==', condominioId),
    where('estado', 'in', [ESTADO_COBRO.PENDIENTE, ESTADO_COBRO.EN_REVISION]),
  )
  return onSnapshot(
    consulta,
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => {
      console.error('[gastosComunesService] Error al escuchar los cobros pendientes:', error)
      callback([])
    },
  )
}

// Genera los cobros de un mes. `filas` es [{ codigo, etiqueta, monto, interes? }]; las que
// ya tienen cobro en ese período (`yaCargados`, un Set de códigos) se saltan:
// volver a pulsar "generar" nunca pisa un pago ni duplica nada.
//
// Va por lotes de TAMANO_LOTE_COBROS. Cada lote es atómico, la carga completa no:
// si uno falla, los anteriores ya quedaron y el error dice cuántos. Reintentar es
// seguro por lo mismo —los ya creados se saltan—.
export async function crearCobros({ condominioId, periodo, filas, yaCargados = new Set(), datos, uid, onProgreso }) {
  const pendientes = filas.filter((f) => !yaCargados.has(f.codigo))
  let creados = 0

  try {
    for (const grupo of partir(pendientes, TAMANO_LOTE_COBROS)) {
      const lote = writeBatch(db)
      for (const fila of grupo) {
        lote.set(refCobro(fila.codigo, periodo), {
          condominio_id: condominioId,
          codigo_unidad: fila.codigo,
          periodo,
          unidad_etiqueta: fila.etiqueta,
          concepto: datos.concepto,
          monto: fila.monto,
          // Interés por mora de meses anteriores, ya sumado a `monto` (ver utils/cobranza.js).
          // El corte viaja aunque el interés sea 0: así el mes siguiente no vuelve a contar estos días.
          ...(datos.moraHasta ? { interes_mora: fila.interes || 0, mora_hasta: datos.moraHasta } : {}),
          vencimiento: datos.vencimiento,
          estado: ESTADO_COBRO.PENDIENTE,
          // Los opcionales solo viajan si hay algo que decir: un string vacío no
          // aporta, y las reglas aceptan su ausencia.
          ...(datos.linkPago ? { link_pago: datos.linkPago } : {}),
          ...(datos.instruccionesPago ? { instrucciones_pago: datos.instruccionesPago } : {}),
          fecha_creacion: serverTimestamp(),
          creado_por: uid,
        })
      }
      await lote.commit()
      creados += grupo.length
      notificarCobrosEmitidos(grupo.map((fila) => idCobro(fila.codigo, periodo)))
      onProgreso?.(creados, pendientes.length)
    }
  } catch (error) {
    error.creados = creados
    error.total = pendientes.length
    throw error
  }

  return { creados, omitidos: filas.length - pendientes.length }
}

// Los cobros (de cualquier estado) de unos períodos. La conciliación los necesita
// para reconocer un abono que ya se aplicó antes: ese cobro ya figura como Pagado.
// `in` admite hasta 30 valores por consulta.
export async function obtenerCobrosDePeriodos(condominioId, periodos) {
  if (!condominioId || periodos.length === 0) return []
  const lotes = []
  for (let i = 0; i < periodos.length; i += 30) lotes.push(periodos.slice(i, i + 30))
  try {
    const snaps = await Promise.all(
      lotes.map((lote) =>
        getDocs(query(collection(db, COLECCIONES.COBROS), where('condominio_id', '==', condominioId), where('periodo', 'in', lote))),
      ),
    )
    return snaps.flatMap((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  } catch (error) {
    console.error('[gastosComunesService] Error al leer los cobros de los períodos:', error)
    throw new Error('No se pudieron cargar los cobros para conciliar. Revisa tu conexión e intenta de nuevo.')
  }
}

export async function marcarPagado(cobro, { fechaPago, uid }) {
  await updateDoc(doc(db, COLECCIONES.COBROS, cobro.id), {
    estado: ESTADO_COBRO.PAGADO,
    pagado_el: fechaPago,
    ...firma(uid),
  })
  // Solo si había un comprobante que revisar: marcar pagado un pago en efectivo no genera aviso.
  if (cobro.estado === ESTADO_COBRO.EN_REVISION) notificarComprobanteRevisado(cobro.id)
}

// El comprobante no corresponde (monto distinto, ilegible…): el cobro vuelve a
// Pendiente y el residente lo ve con el motivo y puede subir otro.
export async function rechazarComprobante(cobro, { motivo, uid }) {
  await updateDoc(doc(db, COLECCIONES.COBROS, cobro.id), {
    estado: ESTADO_COBRO.PENDIENTE,
    comprobante_url: deleteField(),
    comprobante_fecha: deleteField(),
    motivo_rechazo: motivo.trim(),
    ...firma(uid),
  })
  notificarComprobanteRevisado(cobro.id)
}

// Deshace un pago marcado por error. Un cobro pagado no admite cambiar su monto:
// primero se reabre, y eso queda firmado.
export async function reabrirCobro(cobro, { uid }) {
  await updateDoc(doc(db, COLECCIONES.COBROS, cobro.id), {
    estado: ESTADO_COBRO.PENDIENTE,
    pagado_el: deleteField(),
    comprobante_url: deleteField(),
    comprobante_fecha: deleteField(),
    ...firma(uid),
  })
}

export async function corregirCobro(cobro, { monto, vencimiento, concepto, linkPago, instruccionesPago, uid }) {
  await updateDoc(doc(db, COLECCIONES.COBROS, cobro.id), {
    monto,
    vencimiento,
    concepto,
    link_pago: linkPago || '',
    instrucciones_pago: instruccionesPago || '',
    ...firma(uid),
  })
}

// Solo una carga equivocada (pendiente y sin comprobante): las reglas no dejan
// borrar nada que ya sea un registro de pago.
export async function eliminarCobro(cobro) {
  await deleteDoc(doc(db, COLECCIONES.COBROS, cobro.id))
}

// ===========================================================================
// Residente (sin cuenta: la llave es el código)
// ===========================================================================

// Devuelve la unidad, o null si el código no existe o está desactivado. Las
// reglas responden igual a las dos cosas (permission-denied) a propósito: quien
// prueba códigos no puede distinguir "no existe" de "existió y se revocó".
export async function obtenerUnidadPorCodigo(codigo) {
  try {
    const snap = await getDoc(refUnidad(codigo))
    return snap.exists() ? { codigo: snap.id, ...snap.data() } : null
  } catch (error) {
    if (error?.code === 'permission-denied') return null
    console.error('[gastosComunesService] Error al leer la unidad:', error)
    throw new Error('No se pudo consultar. Revisa tu conexión e intenta nuevamente.')
  }
}

// Lee los cobros de los períodos pedidos, uno por uno. No se puede hacer una
// consulta: el residente no tiene permiso de listar (ver las reglas), solo de
// leer por id un cobro de SU código. Los meses sin cobro devuelven "no existe".
export async function obtenerCobros(codigo, periodos) {
  try {
    const lecturas = await Promise.all(periodos.map((periodo) => getDoc(refCobro(codigo, periodo))))
    return lecturas
      .filter((snap) => snap.exists())
      .map((snap) => ({ id: snap.id, ...snap.data() }))
      .sort((a, b) => b.periodo.localeCompare(a.periodo))
  } catch (error) {
    console.error('[gastosComunesService] Error al leer los cobros:', error)
    throw new Error('No se pudo cargar tu estado de cuenta. Revisa tu conexión e intenta nuevamente.')
  }
}

// Sube el comprobante y lo adjunta al cobro.
//
// La carpeta de Cloudinary lleva el condominio y el período pero NUNCA el
// código de la unidad: la URL del archivo es pública y quedaría escrita en ella.
export async function adjuntarComprobante({ cobro, archivo }) {
  const url = await subirDocumento(archivo, `comprobantes/${cobro.condominio_id}/${cobro.periodo}`)
  await updateDoc(refCobro(cobro.codigo_unidad, cobro.periodo), {
    estado: ESTADO_COBRO.EN_REVISION,
    comprobante_url: url,
    comprobante_fecha: serverTimestamp(),
  })
}
