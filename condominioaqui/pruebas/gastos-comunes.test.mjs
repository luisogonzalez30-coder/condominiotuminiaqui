// Pruebas de firestore.rules para Gastos Comunes, contra el emulador.
//
//   npm run probar:reglas
//
// Qué se protege, y con qué:
//
//   El residente NO tiene cuenta. Lo único que separa la deuda de una unidad de
//   la del vecino es el código de acceso (12 símbolos aleatorios) que va en la
//   RUTA del documento. Una regla no puede mirar el filtro de una consulta, de
//   modo que la lectura masiva (list) está cerrada para todos menos el personal,
//   y la lectura individual (get) solo funciona si ya se conoce la ruta entera.
//   Por eso casi todas las pruebas del residente son del tipo "no puede
//   enumerar": ese es el agujero que haría que el código no sirva de nada.
//
// Convención de este archivo, la misma de reglas.test.mjs: cada prueba negativa
// tiene al lado su gemela positiva. Sin la gemela, un "no puede" pasaría también
// con reglas que no dejan hacer NADA, y no probaría nada.

import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'

// Proyecto propio: este archivo corre en paralelo con reglas.test.mjs y los dos
// llaman a clearFirestore(). Con el mismo id se borrarían los datos mutuamente.
const PROYECTO = 'demo-condominio-gastos'
let entorno

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})

after(async () => {
  await entorno.cleanup()
})

// Códigos de prueba. Todos cumplen el patrón real: 12 símbolos de [2-9A-HJKMNP-Z].
const A = 'K7M2XQ9P4R3T' // demo · Torre A · 101 · activa
const B = 'H4N8WZ3C6D2F' // demo · Torre A · 102 · activa
const D = 'M3K6N9Q2S5U8' // demo · Torre B · 101 · DESACTIVADA
const C = 'P9R5T7V2X4Z8' // otro · activa

const COMPROBANTE = 'https://res.cloudinary.com/demo/image/upload/v1/comprobante.jpg'

// Códigos para las pruebas de lote: ZZZZZZZZ + 4 dígitos en base 8 mapeados a 2-9.
const codigoDe = (i) => 'ZZZZZZZZ' + [...i.toString(8).padStart(4, '0')].map((d) => '23456789'[d]).join('')

const unidadBase = (codigo, condominio, torre, unidad, activa = true) => ({
  condominio_id: condominio,
  torre,
  unidad,
  etiqueta: `${torre} · ${unidad}`,
  activa,
  creada_en: new Date('2026-09-01'),
  creada_por: 'admin',
})

const cobroBase = (codigo, periodo, condominio, etiqueta, extra = {}) => ({
  condominio_id: condominio,
  codigo_unidad: codigo,
  periodo,
  unidad_etiqueta: etiqueta,
  concepto: 'Gasto común',
  monto: 45000,
  vencimiento: `${periodo}-10`,
  estado: 'Pendiente',
  link_pago: 'https://pago.ejemplo.cl/abc',
  instrucciones_pago: 'Transferir a la cuenta del condominio.',
  fecha_creacion: new Date('2026-11-01'),
  creado_por: 'admin',
  ...extra,
})

beforeEach(async () => {
  await entorno.clearFirestore()
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'condominios/demo'), { nombre: 'Condominio Demo' })
    await setDoc(doc(db, 'condominios/otro'), { nombre: 'Otro Condominio' })

    const perfil = (uid, datos) => setDoc(doc(db, 'usuarios_condominio', uid), datos)
    await perfil('admin', { rol: 'ADMINISTRADOR', condominio_id: 'demo' })
    await perfil('adminOtro', { rol: 'ADMINISTRADOR', condominio_id: 'otro' })
    await perfil('comite', { rol: 'COMITE', condominio_id: 'demo' })
    await perfil('conserje', { rol: 'CONSERJERIA', condominio_id: 'demo' })

    await setDoc(doc(db, 'cuentas_unidad', A), unidadBase(A, 'demo', 'Torre A', '101'))
    await setDoc(doc(db, 'cuentas_unidad', B), unidadBase(B, 'demo', 'Torre A', '102'))
    await setDoc(doc(db, 'cuentas_unidad', D), unidadBase(D, 'demo', 'Torre B', '101', false))
    await setDoc(doc(db, 'cuentas_unidad', C), unidadBase(C, 'otro', 'Torre X', '1'))

    const cobro = (codigo, periodo, condominio, etiqueta, extra) =>
      setDoc(doc(db, 'gastos_comunes', `${codigo}_${periodo}`), cobroBase(codigo, periodo, condominio, etiqueta, extra))
    await cobro(A, '2026-11', 'demo', 'Torre A · 101')
    await cobro(A, '2026-10', 'demo', 'Torre A · 101', {
      estado: 'Pagado',
      pagado_el: '2026-10-08',
      vencimiento: '2026-10-10',
    })
    await cobro(B, '2026-11', 'demo', 'Torre A · 102', {
      estado: 'Comprobante enviado',
      comprobante_url: COMPROBANTE,
      comprobante_fecha: new Date('2026-11-05'),
    })
    await cobro(D, '2026-11', 'demo', 'Torre B · 101')
    await cobro(C, '2026-11', 'otro', 'Torre X · 1')
  })
})

const comoResidente = () => entorno.unauthenticatedContext().firestore()
const como = (uid) => entorno.authenticatedContext(uid).firestore()
const refCobro = (db, codigo, periodo) => doc(db, 'gastos_comunes', `${codigo}_${periodo}`)

// Lo que hace el servicio al crear un cobro.
const cobroNuevo = (codigo, periodo, etiqueta, extra = {}) => ({
  ...cobroBase(codigo, periodo, 'demo', etiqueta),
  fecha_creacion: serverTimestamp(),
  creado_por: 'admin',
  ...extra,
})

// Lo que hace el servicio al actualizar un cobro: siempre deja quién y cuándo.
const auditoria = (uid = 'admin') => ({ actualizado_por: uid, actualizado_en: serverTimestamp() })

// ============================================================================
// El residente, sin cuenta
// ============================================================================

describe('Estado de cuenta: el residente (sin cuenta)', () => {
  test('con su código lee su unidad', async () => {
    await assertSucceeds(getDoc(doc(comoResidente(), 'cuentas_unidad', A)))
  })

  test('con su código lee sus cobros, uno por uno', async () => {
    const db = comoResidente()
    await assertSucceeds(getDoc(refCobro(db, A, '2026-11')))
    await assertSucceeds(getDoc(refCobro(db, A, '2026-10')))
  })

  test('un cobro que no existe en su ventana de meses es una lectura normal, no un error', async () => {
    // La pantalla pide los últimos 12 meses y la mayoría no tiene cobro. Si esto
    // fallara con permission-denied, el estado de cuenta nunca cargaría.
    const snap = await assertSucceeds(getDoc(refCobro(comoResidente(), A, '2026-09')))
    if (snap.exists()) throw new Error('El cobro de 2026-09 no debería existir')
  })

  test('NO puede listar las unidades: sería la lista de todos los códigos', async () => {
    await assertFails(getDocs(collection(comoResidente(), 'cuentas_unidad')))
    await assertFails(getDocs(query(collection(comoResidente(), 'cuentas_unidad'), where('condominio_id', '==', 'demo'))))
    await assertFails(getDocs(query(collection(comoResidente(), 'cuentas_unidad'), where('activa', '==', true))))
  })

  test('NO puede listar los cobros del condominio', async () => {
    await assertFails(
      getDocs(query(collection(comoResidente(), 'gastos_comunes'), where('condominio_id', '==', 'demo'))),
    )
  })

  test('NO puede buscar cobros por consulta, ni siquiera filtrando por su propio código', async () => {
    // Una consulta no puede probar que el que pregunta conoce el código, así que
    // la regla de listado no distingue "mi unidad" de "la del vecino". Se cierra
    // por completo; el residente lee por id.
    await assertFails(getDocs(query(collection(comoResidente(), 'gastos_comunes'), where('codigo_unidad', '==', A))))
    await assertFails(getDocs(collection(comoResidente(), 'gastos_comunes')))
  })

  test('NO puede leer la unidad ni los cobros de un código desactivado', async () => {
    const db = comoResidente()
    await assertFails(getDoc(doc(db, 'cuentas_unidad', D)))
    await assertFails(getDoc(refCobro(db, D, '2026-11')))
  })

  test('un código que no existe no devuelve nada (igual de opaco que uno desactivado)', async () => {
    const db = comoResidente()
    await assertFails(getDoc(doc(db, 'cuentas_unidad', 'NNNNNNNNNNNN')))
    await assertFails(getDoc(refCobro(db, 'NNNNNNNNNNNN', '2026-11')))
  })

  test('NO puede leer un cobro con un id que no tiene la forma de código + período', async () => {
    await assertFails(getDoc(doc(comoResidente(), 'gastos_comunes', 'corto')))
  })

  test('puede adjuntar el comprobante de pago a un cobro pendiente de su unidad', async () => {
    await assertSucceeds(
      updateDoc(refCobro(comoResidente(), A, '2026-11'), {
        estado: 'Comprobante enviado',
        comprobante_url: COMPROBANTE,
        comprobante_fecha: serverTimestamp(),
      }),
    )
  })

  test('el comprobante tiene que ser de Cloudinary: ningún otro host', async () => {
    const db = comoResidente()
    const intento = (url) =>
      updateDoc(refCobro(db, A, '2026-11'), {
        estado: 'Comprobante enviado',
        comprobante_url: url,
        comprobante_fecha: serverTimestamp(),
      })
    await assertFails(intento('https://sitio-malicioso.cl/rastreo.png'))
    await assertFails(intento('http://res.cloudinary.com/demo/image/upload/x.jpg'))
    await assertFails(intento('https://res.cloudinary.com.malicioso.cl/x.jpg'))
    await assertFails(intento('javascript:alert(1)'))
    await assertFails(intento(`https://res.cloudinary.com/${'a'.repeat(600)}`))
  })

  test('no puede fechar el comprobante hacia atrás: la fecha la pone el servidor', async () => {
    await assertFails(
      updateDoc(refCobro(comoResidente(), A, '2026-11'), {
        estado: 'Comprobante enviado',
        comprobante_url: COMPROBANTE,
        comprobante_fecha: new Date('2026-01-01'),
      }),
    )
  })

  test('adjuntar el comprobante no le deja tocar nada más', async () => {
    const db = comoResidente()
    const conExtra = (extra) =>
      updateDoc(refCobro(db, A, '2026-11'), {
        estado: 'Comprobante enviado',
        comprobante_url: COMPROBANTE,
        comprobante_fecha: serverTimestamp(),
        ...extra,
      })
    await assertFails(conExtra({ monto: 1 }))
    await assertFails(conExtra({ vencimiento: '2030-01-01' }))
    await assertFails(conExtra({ pagado_el: '2026-11-02' }))
    await assertFails(conExtra({ link_pago: 'https://otro.cl' }))
  })

  test('NO puede marcar su cobro como pagado ni cambiar el monto', async () => {
    const db = comoResidente()
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { estado: 'Pagado', pagado_el: '2026-11-02' }))
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { monto: 1 }))
  })

  test('NO puede adjuntar un comprobante a un cobro ya pagado', async () => {
    await assertFails(
      updateDoc(refCobro(comoResidente(), A, '2026-10'), {
        estado: 'Comprobante enviado',
        comprobante_url: COMPROBANTE,
        comprobante_fecha: serverTimestamp(),
      }),
    )
  })

  test('NO puede pisar un comprobante que ya está en revisión', async () => {
    await assertFails(
      updateDoc(refCobro(comoResidente(), B, '2026-11'), {
        estado: 'Comprobante enviado',
        comprobante_url: 'https://res.cloudinary.com/demo/image/upload/v1/otro.jpg',
        comprobante_fecha: serverTimestamp(),
      }),
    )
  })

  test('NO puede adjuntar un comprobante a una unidad desactivada', async () => {
    await assertFails(
      updateDoc(refCobro(comoResidente(), D, '2026-11'), {
        estado: 'Comprobante enviado',
        comprobante_url: COMPROBANTE,
        comprobante_fecha: serverTimestamp(),
      }),
    )
  })

  test('NO puede crear ni borrar cobros', async () => {
    const db = comoResidente()
    await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { creado_por: 'x' })))
    await assertFails(deleteDoc(refCobro(db, A, '2026-11')))
  })

  test('NO puede crear, activar ni borrar unidades', async () => {
    const db = comoResidente()
    await assertFails(setDoc(doc(db, 'cuentas_unidad', 'QQQQQQQQQQQ2'), unidadBase('QQQQQQQQQQQ2', 'demo', 'Torre A', '103')))
    await assertFails(updateDoc(doc(db, 'cuentas_unidad', A), { activa: false }))
    await assertFails(deleteDoc(doc(db, 'cuentas_unidad', A)))
  })

  test('con otra sesión iniciada (por ejemplo, un vecino que es del comité) también puede usar SU código', async () => {
    // La capacidad es el código, no la ausencia de sesión.
    await assertSucceeds(
      updateDoc(refCobro(como('comite'), A, '2026-11'), {
        estado: 'Comprobante enviado',
        comprobante_url: COMPROBANTE,
        comprobante_fecha: serverTimestamp(),
      }),
    )
  })
})

// ============================================================================
// La administración
// ============================================================================

describe('Gastos comunes: el administrador', () => {
  test('crea un cobro de una unidad de SU condominio', async () => {
    await assertSucceeds(setDoc(refCobro(como('admin'), A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101')))
  })

  test('el cobro puede ir sin link de pago ni instrucciones', async () => {
    const datos = cobroNuevo(A, '2026-12', 'Torre A · 101')
    delete datos.link_pago
    delete datos.instrucciones_pago
    await assertSucceeds(setDoc(refCobro(como('admin'), A, '2026-12'), datos))
  })

  test('NO crea un cobro con el id mal formado', async () => {
    const db = como('admin')
    const datos = cobroNuevo(A, '2026-12', 'Torre A · 101')
    await assertFails(setDoc(doc(db, 'gastos_comunes', 'k7m2xq9p4r3t_2026-12'), datos)) // minúsculas
    await assertFails(setDoc(doc(db, 'gastos_comunes', `${A}_2026-13`), { ...datos, periodo: '2026-13' }))
    await assertFails(setDoc(doc(db, 'gastos_comunes', `${A}-2026-12`), datos)) // separador distinto
    await assertFails(setDoc(doc(db, 'gastos_comunes', `${A}_2026-12-extra`), datos))
    await assertFails(setDoc(doc(db, 'gastos_comunes', 'ZZZZZZZZZZZ0_2026-12'), datos)) // 0 no existe en el alfabeto
  })

  test('NO crea un cobro cuyo período o código no coincide con su id', async () => {
    const db = como('admin')
    await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-11', 'Torre A · 101')))
    await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(B, '2026-12', 'Torre A · 101')))
  })

  test('NO crea un cobro para una unidad que no existe', async () => {
    const huerfano = 'NNNNNNNNNNNN'
    await assertFails(setDoc(refCobro(como('admin'), huerfano, '2026-12'), cobroNuevo(huerfano, '2026-12', 'X')))
  })

  test('NO crea un cobro dentro de un condominio ajeno', async () => {
    // Del administrador de "otro" sobre una unidad de "demo".
    await assertFails(
      setDoc(refCobro(como('adminOtro'), A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { condominio_id: 'otro' })),
    )
    // Del administrador de "demo" declarando que el cobro es de "otro".
    await assertFails(
      setDoc(refCobro(como('admin'), C, '2026-12'), cobroNuevo(C, '2026-12', 'Torre X · 1', { condominio_id: 'otro' })),
    )
    // Del administrador de "demo" firmando como de "otro" un cobro sobre una unidad de "demo".
    await assertFails(
      setDoc(refCobro(como('admin'), A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { condominio_id: 'otro' })),
    )
  })

  test('NO crea un cobro con un monto que no sea un entero positivo y razonable', async () => {
    const db = como('admin')
    for (const monto of [0, -5000, 45000.5, '45000', null, 100_000_001]) {
      await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { monto })), monto)
    }
    await assertSucceeds(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { monto: 100_000_000 })))
  })

  test('NO crea un cobro con un vencimiento que no es una fecha', async () => {
    const db = como('admin')
    for (const vencimiento of ['10/12/2026', '2026-12-32', '2026-13-01', 'mañana', '', 20261210]) {
      await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { vencimiento })), String(vencimiento))
    }
  })

  test('el link de pago tiene que ser https', async () => {
    const db = como('admin')
    for (const link_pago of ['http://pago.cl', 'javascript:alert(1)', 'data:text/html,x', 'ftp://x', 'https://con espacio.cl']) {
      await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { link_pago })), link_pago)
    }
    await assertSucceeds(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { link_pago: '' })))
  })

  test('NO crea un cobro con campos que no existen en el modelo', async () => {
    await assertFails(
      setDoc(refCobro(como('admin'), A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { saldo_secreto: 1 })),
    )
  })

  test('NO crea un cobro que nazca ya pagado, en revisión o con comprobante', async () => {
    // Un cobro nuevo es una deuda: pagarla es otro paso, con su fecha.
    const db = como('admin')
    await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { estado: 'Comprobante enviado' })))
    await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { comprobante_url: COMPROBANTE })))
    await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { estado: 'Pagado', pagado_el: '2026-12-01' })))
  })

  test('NO firma el cobro con el nombre de otra persona', async () => {
    await assertFails(setDoc(refCobro(como('admin'), A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { creado_por: 'comite' })))
  })

  test('marca un cobro como pagado con la fecha de pago', async () => {
    await assertSucceeds(
      updateDoc(refCobro(como('admin'), A, '2026-11'), { estado: 'Pagado', pagado_el: '2026-11-12', ...auditoria() }),
    )
  })

  test('el pago en línea lo escribe solo el servidor: el administrador no lo inventa, pero puede editar el cobro que lo trae', async () => {
    const pago = { proveedor: 'mercadopago', pago_id: '555' }
    await assertFails(updateDoc(refCobro(como('admin'), A, '2026-11'), { estado: 'Pagado', pagado_el: '2026-11-12', pago_en_linea: pago, ...auditoria() }))
    await entorno.withSecurityRulesDisabled((ctx) =>
      updateDoc(refCobro(ctx.firestore(), A, '2026-11'), { estado: 'Pagado', pagado_el: '2026-11-12', pago_en_linea: pago }))
    await assertSucceeds(updateDoc(refCobro(como('admin'), A, '2026-11'), { instrucciones_pago: 'Transferencia', ...auditoria() }))
    await assertFails(updateDoc(refCobro(como('admin'), A, '2026-11'), { pago_en_linea: { proveedor: 'otro', pago_id: '1' }, ...auditoria() }))
  })

  test('nadie lee ni escribe los registros de pago de Mercado Pago desde el navegador', async () => {
    await assertFails(getDoc(doc(como('admin'), 'pagos_mp/x')))
    await assertFails(setDoc(doc(comoResidente(), 'pagos_mp/x'), { cobro_id: 'y' }))
  })

  test('los tokens de Mercado Pago de cada edificio no se leen ni se escriben desde ningún navegador, ni el del administrador del edificio', async () => {
    await entorno.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'mp_conexiones/edificio-a'), { estado: 'activa', access_token_cifrado: 'v1.x.y.z' }))
    for (const cliente of [como('admin'), comoResidente(), entorno.unauthenticatedContext().firestore()]) {
      await assertFails(getDoc(doc(cliente, 'mp_conexiones/edificio-a')))
      await assertFails(setDoc(doc(cliente, 'mp_conexiones/edificio-a'), { estado: 'activa' }))
      await assertFails(updateDoc(doc(cliente, 'mp_conexiones/edificio-a'), { estado: 'revocada' }))
      await assertFails(getDoc(doc(cliente, 'mp_oauth_estados/abc')))
      await assertFails(setDoc(doc(cliente, 'mp_oauth_estados/abc'), { condominio_id: 'edificio-a', uid: 'x' }))
    }
  })

  test('NO marca un cobro como pagado sin decir cuándo', async () => {
    await assertFails(updateDoc(refCobro(como('admin'), A, '2026-11'), { estado: 'Pagado', ...auditoria() }))
    await assertFails(updateDoc(refCobro(como('admin'), A, '2026-11'), { estado: 'Pagado', pagado_el: 'ayer', ...auditoria() }))
  })

  test('aprueba un comprobante: queda pagado y conserva el comprobante', async () => {
    await assertSucceeds(
      updateDoc(refCobro(como('admin'), B, '2026-11'), { estado: 'Pagado', pagado_el: '2026-11-05', ...auditoria() }),
    )
  })

  test('rechaza un comprobante: vuelve a pendiente, sin comprobante, y con el motivo', async () => {
    await assertSucceeds(
      updateDoc(refCobro(como('admin'), B, '2026-11'), {
        estado: 'Pendiente',
        comprobante_url: deleteField(),
        comprobante_fecha: deleteField(),
        motivo_rechazo: 'La transferencia no coincide con el monto.',
        ...auditoria(),
      }),
    )
  })

  test('NO rechaza un comprobante sin explicar por qué', async () => {
    await assertFails(
      updateDoc(refCobro(como('admin'), B, '2026-11'), {
        estado: 'Pendiente',
        comprobante_url: deleteField(),
        comprobante_fecha: deleteField(),
        ...auditoria(),
      }),
    )
  })

  test('NO deja un cobro pendiente con un comprobante colgado', async () => {
    await assertFails(updateDoc(refCobro(como('admin'), B, '2026-11'), { estado: 'Pendiente', motivo_rechazo: 'x', ...auditoria() }))
  })

  test('corrige el monto y el vencimiento mientras el cobro no esté pagado', async () => {
    await assertSucceeds(
      updateDoc(refCobro(como('admin'), A, '2026-11'), { monto: 47000, vencimiento: '2026-11-15', ...auditoria() }),
    )
  })

  test('NO cambia el monto de un cobro ya pagado: primero hay que reabrirlo', async () => {
    await assertFails(updateDoc(refCobro(como('admin'), A, '2026-10'), { monto: 1000, ...auditoria() }))
    await assertSucceeds(
      updateDoc(refCobro(como('admin'), A, '2026-10'), { estado: 'Pendiente', pagado_el: deleteField(), ...auditoria() }),
    )
  })

  test('NO cambia a qué unidad, condominio o período pertenece un cobro', async () => {
    const db = como('admin')
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { condominio_id: 'otro', ...auditoria() }))
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { codigo_unidad: B, ...auditoria() }))
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { periodo: '2026-12', ...auditoria() }))
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { unidad_etiqueta: 'Torre Z · 9', ...auditoria() }))
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { creado_por: 'otro', ...auditoria() }))
  })

  test('cada cambio queda firmado: sin quién y cuándo, no pasa', async () => {
    const db = como('admin')
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { monto: 47000 }))
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { monto: 47000, actualizado_por: 'comite', actualizado_en: serverTimestamp() }))
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { monto: 47000, actualizado_por: 'admin', actualizado_en: new Date('2020-01-01') }))
  })

  test('borra un cobro pendiente sin comprobante (una carga equivocada)', async () => {
    await assertSucceeds(deleteDoc(refCobro(como('admin'), A, '2026-11')))
  })

  test('NO borra un cobro pagado ni uno con comprobante: son registro contable', async () => {
    await assertFails(deleteDoc(refCobro(como('admin'), A, '2026-10')))
    await assertFails(deleteDoc(refCobro(como('admin'), B, '2026-11')))
  })

  test('lista los cobros de un período de SU condominio', async () => {
    await assertSucceeds(
      getDocs(query(collection(como('admin'), 'gastos_comunes'), where('condominio_id', '==', 'demo'), where('periodo', '==', '2026-11'))),
    )
  })

  test('lista los cobros que siguen pendientes de pago', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(como('admin'), 'gastos_comunes'),
          where('condominio_id', '==', 'demo'),
          where('estado', 'in', ['Pendiente', 'Comprobante enviado']),
        ),
      ),
    )
  })

  test('NO lista cobros sin acotar el condominio, ni los de otro', async () => {
    await assertFails(getDocs(collection(como('admin'), 'gastos_comunes')))
    await assertFails(getDocs(query(collection(como('admin'), 'gastos_comunes'), where('condominio_id', '==', 'otro'))))
  })

  test('el administrador de otro condominio no modifica ni borra los cobros ajenos', async () => {
    // Leer SÍ puede, si conoce el código: esa es la capacidad, y es igual para
    // cualquiera que tenga la ruta. Lo que no puede es escribir.
    const db = como('adminOtro')
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { estado: 'Pagado', pagado_el: '2026-11-12', ...auditoria('adminOtro') }))
    await assertFails(deleteDoc(refCobro(db, A, '2026-11')))
  })
})

// ============================================================================
// Comité y conserjería
// ============================================================================

describe('Gastos comunes: comité y conserjería', () => {
  test('el comité LEE los cobros del condominio: es su control cruzado', async () => {
    await assertSucceeds(
      getDocs(query(collection(como('comite'), 'gastos_comunes'), where('condominio_id', '==', 'demo'), where('periodo', '==', '2026-11'))),
    )
  })

  test('el comité NO escribe: ni crea, ni marca pagado, ni borra', async () => {
    const db = como('comite')
    await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { creado_por: 'comite' })))
    await assertFails(updateDoc(refCobro(db, A, '2026-11'), { estado: 'Pagado', pagado_el: '2026-11-12', ...auditoria('comite') }))
    await assertFails(deleteDoc(refCobro(db, A, '2026-11')))
  })

  test('la conserjería NO ve la morosidad: ni lista ni lee', async () => {
    const db = como('conserje')
    await assertFails(getDocs(query(collection(db, 'gastos_comunes'), where('condominio_id', '==', 'demo'))))
    await assertFails(getDocs(collection(db, 'cuentas_unidad')))
  })

  test('la conserjería NO escribe cobros ni unidades', async () => {
    const db = como('conserje')
    await assertFails(setDoc(refCobro(db, A, '2026-12'), cobroNuevo(A, '2026-12', 'Torre A · 101', { creado_por: 'conserje' })))
    await assertFails(updateDoc(doc(db, 'cuentas_unidad', A), { activa: false }))
  })
})

// ============================================================================
// Unidades y códigos
// ============================================================================

describe('Unidades y códigos de acceso', () => {
  const nuevaUnidad = (extra = {}) => ({
    condominio_id: 'demo',
    torre: 'Torre A',
    unidad: '103',
    etiqueta: 'Torre A · 103',
    activa: true,
    creada_en: serverTimestamp(),
    creada_por: 'admin',
    ...extra,
  })
  const codigoNuevo = 'QQQQQQQQQQQ2'

  test('el administrador crea la unidad con su código', async () => {
    await assertSucceeds(setDoc(doc(como('admin'), 'cuentas_unidad', codigoNuevo), nuevaUnidad()))
  })

  test('NO acepta un código con la forma equivocada', async () => {
    const db = como('admin')
    for (const malo of ['qqqqqqqqqqq2', 'QQQQQQQQQQQ', 'QQQQQQQQQQQQ2', 'QQQQQQQQQQQ0', 'QQQQQQQQQQQO', 'QQQQ-QQQQ-QQ', '101']) {
      await assertFails(setDoc(doc(db, 'cuentas_unidad', malo), nuevaUnidad()), malo)
    }
  })

  test('NO crea una unidad en un condominio ajeno', async () => {
    await assertFails(setDoc(doc(como('admin'), 'cuentas_unidad', codigoNuevo), nuevaUnidad({ condominio_id: 'otro' })))
  })

  test('la etiqueta tiene que decir lo mismo que la torre y la unidad', async () => {
    await assertFails(setDoc(doc(como('admin'), 'cuentas_unidad', codigoNuevo), nuevaUnidad({ etiqueta: 'Torre B · 999' })))
  })

  test('la unidad nace activa y firmada por quien la crea', async () => {
    const db = como('admin')
    await assertFails(setDoc(doc(db, 'cuentas_unidad', codigoNuevo), nuevaUnidad({ activa: false })))
    await assertFails(setDoc(doc(db, 'cuentas_unidad', codigoNuevo), nuevaUnidad({ creada_por: 'comite' })))
    await assertFails(setDoc(doc(db, 'cuentas_unidad', codigoNuevo), nuevaUnidad({ creada_en: new Date('2020-01-01') })))
  })

  test('NO acepta campos que no existen en el modelo (por ejemplo, el nombre del dueño)', async () => {
    await assertFails(setDoc(doc(como('admin'), 'cuentas_unidad', codigoNuevo), nuevaUnidad({ nombre_propietario: 'Ana Pérez' })))
  })

  test('un código ya usado NO se puede pisar: un choque casual no sobrescribe a otra unidad', async () => {
    // setDoc sobre un documento existente se evalúa como "update". El único
    // update permitido toca solo `activa`, así que reescribir la unidad falla.
    await assertFails(setDoc(doc(como('admin'), 'cuentas_unidad', A), nuevaUnidad({ unidad: '999', etiqueta: 'Torre A · 999' })))
  })

  test('desactiva y reactiva una unidad (así se revoca un código filtrado)', async () => {
    const ref = doc(como('admin'), 'cuentas_unidad', A)
    await assertSucceeds(updateDoc(ref, { activa: false }))
    await assertSucceeds(updateDoc(ref, { activa: true }))
  })

  test('desactivar una unidad corta el acceso del residente', async () => {
    await assertSucceeds(updateDoc(doc(como('admin'), 'cuentas_unidad', A), { activa: false }))
    await assertFails(getDoc(doc(comoResidente(), 'cuentas_unidad', A)))
    await assertFails(getDoc(refCobro(comoResidente(), A, '2026-11')))
  })

  test('NO cambia otra cosa que `activa`: ni la torre, ni el condominio, ni el valor por uno que no sea booleano', async () => {
    const ref = doc(como('admin'), 'cuentas_unidad', A)
    await assertFails(updateDoc(ref, { torre: 'Torre Z' }))
    await assertFails(updateDoc(ref, { condominio_id: 'otro' }))
    await assertFails(updateDoc(ref, { activa: 'sí' }))
  })

  test('NO se borra una unidad: dejaría cobros huérfanos; se desactiva', async () => {
    await assertFails(deleteDoc(doc(como('admin'), 'cuentas_unidad', A)))
  })

  test('el administrador de otro condominio no desactiva unidades ajenas', async () => {
    await assertFails(updateDoc(doc(como('adminOtro'), 'cuentas_unidad', A), { activa: false }))
  })

  test('el administrador lista las unidades de su condominio; el comité y la conserjería no', async () => {
    // Los códigos son credenciales: quien los ve puede abrir la cuenta de cada
    // hogar. El comité fiscaliza con los cobros, que sí lee; no necesita la llave.
    const consulta = (db) => getDocs(query(collection(db, 'cuentas_unidad'), where('condominio_id', '==', 'demo')))
    await assertSucceeds(consulta(como('admin')))
    await assertFails(consulta(como('comite')))
    await assertFails(consulta(como('conserje')))
  })

  test('el comité tampoco lee una unidad por id si está desactivada (no es el residente: no tiene el código)', async () => {
    await assertFails(getDoc(doc(como('comite'), 'cuentas_unidad', D)))
    await assertSucceeds(getDoc(doc(como('admin'), 'cuentas_unidad', D)))
  })

  test('NO lista las unidades de otro condominio', async () => {
    await assertFails(getDocs(query(collection(como('admin'), 'cuentas_unidad'), where('condominio_id', '==', 'otro'))))
  })

  test('el comité NO crea ni desactiva unidades', async () => {
    const db = como('comite')
    await assertFails(setDoc(doc(db, 'cuentas_unidad', codigoNuevo), nuevaUnidad({ creada_por: 'comite' })))
    await assertFails(updateDoc(doc(db, 'cuentas_unidad', A), { activa: false }))
  })
})

// ============================================================================
// Cargas masivas
// ============================================================================

describe('Cargas masivas', () => {
  // Cada escritura de un lote hace sus propias lecturas de reglas (perfil del
  // usuario, unidad). Firestore limita a 20 las lecturas de un mismo lote, así
  // que un lote grande de cobros se rechaza entero. Estas pruebas fijan el
  // tamaño de lote que el servicio puede usar sin que el administrador vea un
  // "permission denied" misterioso al generar los 144 cobros del mes.

  async function sembrarUnidades(cantidad) {
    await entorno.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      for (let i = 0; i < cantidad; i++) {
        await setDoc(doc(db, 'cuentas_unidad', codigoDe(i)), unidadBase(codigoDe(i), 'demo', 'Torre M', String(100 + i)))
      }
    })
  }

  function loteDeCobros(db, desde, cantidad) {
    const lote = writeBatch(db)
    for (let i = desde; i < desde + cantidad; i++) {
      const codigo = codigoDe(i)
      lote.set(refCobro(db, codigo, '2026-12'), cobroNuevo(codigo, '2026-12', `Torre M · ${100 + i}`))
    }
    return lote.commit()
  }

  // El tope real, medido contra el emulador: 18 escrituras por lote (20 lecturas
  // de reglas menos las 2 del perfil del usuario). El servicio usa 15 para tener
  // margen. Si estas dos pruebas cambian de resultado es porque las reglas
  // ganaron o perdieron una lectura: hay que ajustar TAMANO_LOTE en
  // gastosComunesService.js ANTES de publicar.
  test('un lote de 15 cobros pasa (el tamaño que usa el servicio)', async () => {
    await sembrarUnidades(15)
    await assertSucceeds(loteDeCobros(como('admin'), 0, 15))
  })

  test('el borde: 18 pasa y 19 no', async () => {
    await sembrarUnidades(19)
    await assertSucceeds(loteDeCobros(como('admin'), 0, 18))
    await entorno.clearFirestore()
    await sembrarUnidades(19)
    await assertFails(loteDeCobros(como('admin'), 0, 19))
  })

  test('un lote de 150 cobros NO pasa: por eso el servicio los parte en lotes', async () => {
    await sembrarUnidades(150)
    await assertFails(loteDeCobros(como('admin'), 0, 150))
  })

  test('las unidades NO tienen ese tope: 144 códigos caben en un solo lote', async () => {
    // Crear una unidad no lee otros documentos, así que el servicio puede
    // mandar cientos juntas (TAMANO_LOTE_UNIDADES = 400, bajo el máximo de 500).
    const db = como('admin')
    const lote = writeBatch(db)
    for (let i = 0; i < 144; i++) {
      const codigo = codigoDe(i)
      lote.set(doc(db, 'cuentas_unidad', codigo), {
        condominio_id: 'demo',
        torre: 'Torre M',
        unidad: String(100 + i),
        etiqueta: `Torre M · ${100 + i}`,
        activa: true,
        creada_en: serverTimestamp(),
        creada_por: 'admin',
      })
    }
    await assertSucceeds(lote.commit())
  })

  test('generar 144 cobros en lotes de 15 funciona completo', async () => {
    await sembrarUnidades(144)
    const db = como('admin')
    for (let desde = 0; desde < 144; desde += 15) {
      await assertSucceeds(loteDeCobros(db, desde, Math.min(15, 144 - desde)))
    }
    const lista = await getDocs(
      query(collection(db, 'gastos_comunes'), where('condominio_id', '==', 'demo'), where('periodo', '==', '2026-12')),
    )
    if (lista.size !== 144) throw new Error(`Se esperaban 144 cobros y hay ${lista.size}`)
  })
})
