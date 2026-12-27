const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const Anthropic = require('@anthropic-ai/sdk')
const { crearIa, PRECIOS } = require('../src/ia')
const { crearManejadorIa, origenesPermitidos, LLAMADAS_POR_MINUTO_POR_IP, MAX_FOTO_BASE64 } = require('../src/rutas-ia')
const { diagnostico } = require('../src/salud')
const { iniciarDb, limpiar, silencio } = require('./ayudas')

const { db, projectId } = iniciarDb('ia')
beforeEach(() => limpiar(projectId))

const AHORA = new Date('2026-12-11T15:00:00Z')

// Cliente de Anthropic falso: devuelve respuestas guiadas y cuenta las llamadas.
function clienteFalso(respuestas) {
  const llamadas = []
  const cola = [...respuestas]
  return {
    llamadas,
    cliente: {
      messages: {
        create: async (parametros) => {
          llamadas.push(parametros)
          const siguiente = cola.length > 1 ? cola.shift() : cola[0]
          if (siguiente instanceof Error) throw siguiente
          return siguiente
        },
      },
    },
  }
}

const usoChico = { input_tokens: 1000, output_tokens: 100 }
const conTool = (nombre, input, uso = usoChico) => ({ content: [{ type: 'tool_use', id: 't1', name: nombre, input }], stop_reason: 'tool_use', usage: uso })
const conTexto = (texto, uso = usoChico) => ({ content: [{ type: 'text', text: texto }], stop_reason: 'end_turn', usage: uso })

function montarIa({ respuestas, clave = 'sk-ant-prueba', topeUsd = 0, modelo = 'claude-haiku-5-5' } = {}) {
  const f = clienteFalso(respuestas || [conTexto('hola')])
  const ia = crearIa({ db, clave, modelo, topeUsd, maxTurnos: 6, crearCliente: () => f.cliente, ahora: () => AHORA, registro: silencio })
  return { ia, ...f }
}

const gastoGuardado = async () => (await db.collection('configuracion').doc('ia_gasto').get()).data()?.['2026-12'] || 0

describe('IA: apagada o sin clave, todo degrada a null y no se llama a la API', () => {
  for (const clave of ['', 'apagada', 'APAGADA', null, '  ']) {
    it(`clave ${JSON.stringify(clave)}`, async () => {
      const { ia, llamadas } = montarIa({ clave })
      assert.equal(await ia.iaDisponible(), false)
      assert.equal(await ia.clasificarReporte({ descripcion: 'se rompió el ascensor' }), null)
      assert.equal(await ia.sonElMismoProblema({ nuevo: {}, existente: {} }), null)
      assert.equal(await ia.resumir({ a: 1 }), null)
      assert.equal(await ia.responderConversacion({ historial: [{ rol: 'user', texto: 'hola' }], herramientas: [] }), null)
      assert.equal(llamadas.length, 0)
      assert.equal((await ia.estado()).activa, false)
    })
  }
})

describe('IA: clasificar contra el catálogo real', () => {
  it('devuelve la categoría con área y gravedad TOMADAS DEL CATÁLOGO, ignorando lo que invente el modelo', async () => {
    const { ia } = montarIa({
      respuestas: [conTool('clasificar', { categoria: 'Ascensor_detenido', confianza: 'alta', motivo: 'Se ve el ascensor con la puerta abierta', area: 'Cualquiera', gravedad: 'Crítica' })],
    })
    const r = await ia.clasificarReporte({ descripcion: 'ascensor parado' })
    assert.equal(r.categoria, 'Ascensor_detenido')
    assert.equal(r.area, 'Proveedor Externo')
    assert.notEqual(r.gravedad, 'Crítica')
    assert.ok(['Alta', 'Media', 'Baja'].includes(r.gravedad))
  })

  it('una categoría que no existe en el catálogo se descarta', async () => {
    const { ia } = montarIa({ respuestas: [conTool('clasificar', { categoria: 'Inventada_por_el_modelo', confianza: 'alta', motivo: 'x' })] })
    assert.equal(await ia.clasificarReporte({ descripcion: 'algo' }), null)
  })

  it('"constructor" y otros nombres de Object tampoco pasan por categoría', async () => {
    const { ia } = montarIa({ respuestas: [conTool('clasificar', { categoria: 'constructor', confianza: 'alta', motivo: 'x' })] })
    assert.equal(await ia.clasificarReporte({ descripcion: 'algo' }), null)
  })

  it('el esquema que se le pasa al modelo restringe a las 84 categorías reales', async () => {
    const { ia, llamadas } = montarIa({ respuestas: [conTool('clasificar', { categoria: 'Otro', confianza: 'baja', motivo: 'x' })] })
    await ia.clasificarReporte({ descripcion: 'algo' })
    assert.equal(llamadas[0].tools[0].input_schema.properties.categoria.enum.length, 84)
  })

  it('una confianza fuera de rango se rebaja a "baja"', async () => {
    const { ia } = montarIa({ respuestas: [conTool('clasificar', { categoria: 'Otro', confianza: 'segurísima', motivo: 'x' })] })
    assert.equal((await ia.clasificarReporte({ descripcion: 'algo' })).confianza, 'baja')
  })

  it('sin foto ni texto no llama a la API', async () => {
    const { ia, llamadas } = montarIa()
    assert.equal(await ia.clasificarReporte({}), null)
    assert.equal(llamadas.length, 0)
  })

  it('un error de la API devuelve null, no lanza', async () => {
    const { ia } = montarIa({ respuestas: [new Error('503')] })
    assert.equal(await ia.clasificarReporte({ descripcion: 'algo' }), null)
  })
})

describe('IA: tope de gasto mensual persistente', () => {
  it('cada llamada suma su costo estimado a Firestore (se ESPERA la escritura)', async () => {
    const { ia } = montarIa({ respuestas: [conTool('clasificar', { categoria: 'Otro', confianza: 'baja', motivo: 'x' }, { input_tokens: 1_000_000, output_tokens: 1_000_000 })] })
    await ia.clasificarReporte({ descripcion: 'algo' })
    // modelo desconocido → tarifa de Opus: 5 + 25 = US$30 por 1M + 1M
    assert.equal(await gastoGuardado(), PRECIOS['claude-opus-5'].entrada + PRECIOS['claude-opus-5'].salida)
  })

  it('al alcanzar el tope la IA se apaga y se deja de llamar a la API', async () => {
    const caro = conTool('clasificar', { categoria: 'Otro', confianza: 'baja', motivo: 'x' }, { input_tokens: 1_000_000, output_tokens: 0 })
    const { ia, llamadas } = montarIa({ respuestas: [caro], topeUsd: 3 })
    assert.equal(await ia.iaDisponible(), true)
    assert.ok(await ia.clasificarReporte({ descripcion: 'uno' }))
    assert.equal(await ia.iaDisponible(), false)
    assert.equal(await ia.clasificarReporte({ descripcion: 'dos' }), null)
    assert.equal(llamadas.length, 1, 'la segunda no llegó a la API')
    const e = await ia.estado()
    assert.equal(e.tope_alcanzado, true)
    assert.equal(e.activa, false)
  })

  it('el gasto sobrevive entre instancias: una instancia nueva ve el tope ya alcanzado', async () => {
    const caro = conTool('clasificar', { categoria: 'Otro', confianza: 'baja', motivo: 'x' }, { input_tokens: 1_000_000, output_tokens: 0 })
    await montarIa({ respuestas: [caro], topeUsd: 3 }).ia.clasificarReporte({ descripcion: 'uno' })
    const otra = montarIa({ topeUsd: 3 })
    assert.equal(await otra.ia.iaDisponible(), false)
  })

  it('con el tope en 0 no hay tope', async () => {
    const caro = conTool('clasificar', { categoria: 'Otro', confianza: 'baja', motivo: 'x' }, { input_tokens: 5_000_000, output_tokens: 0 })
    const { ia } = montarIa({ respuestas: [caro], topeUsd: 0 })
    await ia.clasificarReporte({ descripcion: 'uno' })
    assert.equal(await ia.iaDisponible(), true)
  })
})

describe('IA: conversación con herramientas', () => {
  const herramienta = (resultado) => ({ definicion: { name: 'buscar_ticket' }, ejecutar: async () => resultado })

  it('ejecuta la herramienta que pide el modelo y devuelve la respuesta final', async () => {
    const { ia, llamadas } = montarIa({ respuestas: [conTool('buscar_ticket', { numero_ticket: '482173' }), conTexto('Tu reporte está en proceso')] })
    const r = await ia.responderConversacion({ historial: [{ rol: 'user', texto: 'cómo va el 482173' }], herramientas: [herramienta('estado: En proceso')] })
    assert.equal(r, 'Tu reporte está en proceso')
    assert.equal(llamadas.length, 2)
    const resultado = llamadas[1].messages.at(-1).content[0]
    assert.equal(resultado.type, 'tool_result')
    assert.equal(resultado.content, 'estado: En proceso')
  })

  it('una herramienta inexistente o que falla no rompe: se informa al modelo', async () => {
    const { ia, llamadas } = montarIa({ respuestas: [conTool('no_existe', {}), conTexto('ok')] })
    assert.equal(await ia.responderConversacion({ historial: [{ rol: 'user', texto: 'x' }], herramientas: [] }), 'ok')
    assert.equal(llamadas[1].messages.at(-1).content[0].is_error, true)
    const falla = montarIa({ respuestas: [conTool('buscar_ticket', {}), conTexto('lo siento')] })
    const h = { definicion: { name: 'buscar_ticket' }, ejecutar: async () => { throw new Error('firestore caído') } }
    assert.equal(await falla.ia.responderConversacion({ historial: [{ rol: 'user', texto: 'x' }], herramientas: [h] }), 'lo siento')
  })

  it('un modelo que pide herramientas sin parar se corta en 4 vueltas (no hay costo sin techo)', async () => {
    const { ia, llamadas } = montarIa({ respuestas: [conTool('buscar_ticket', {})] })
    assert.equal(await ia.responderConversacion({ historial: [{ rol: 'user', texto: 'x' }], herramientas: [herramienta('r')] }), null)
    assert.equal(llamadas.length, 4)
  })

  it('el prompt prohíbe inventar plazos, montos y artículos', async () => {
    const { ia, llamadas } = montarIa()
    await ia.responderConversacion({ historial: [{ rol: 'user', texto: 'hola' }], herramientas: [] })
    const s = llamadas[0].system[0].text
    assert.match(s, /NUNCA inventes/)
    assert.match(s, /NUNCA inventes montos, deudas, artículos ni reglas/)
    assert.match(s, /\[\[R1\]\]/)
    assert.match(s, /SOLO salen de mi_saldo/)
    assert.match(s, /132/)
  })
})

describe('/ia: endpoint público con defensas', () => {
  const PERMITIDOS = origenesPermitidos('https://edificia.web.app')
  const req = ({ metodo = 'POST', ruta = '/ia/clasificar', query = {}, body = {}, origen, ip = '1.2.3.4' }) => {
    const headers = origen ? { origin: origen } : {}
    return { method: metodo, path: ruta, query, body, ip, headers, get: (h) => headers[h.toLowerCase()] }
  }
  const montar = (ia) => crearManejadorIa({ db, ia, permitidos: PERMITIDOS, registro: silencio, ahora: () => AHORA.getTime() })
  const iaFalsa = { estado: async () => ({ activa: true, gasto_mes_usd: 9.99, tope_usd_mes: 10 }), clasificarReporte: async () => ({ categoria: 'Otro' }), sonElMismoProblema: async () => ({ esElMismo: true }), resumir: async () => 'resumen' }

  it('CORS: solo los orígenes de la app reciben permiso; OPTIONS responde 204', async () => {
    const ok = await montar(iaFalsa)(req({ metodo: 'OPTIONS', origen: 'https://edificia.web.app' }))
    assert.equal(ok.codigo, 204)
    assert.equal(ok.cabeceras['Access-Control-Allow-Origin'], 'https://edificia.web.app')
    const mal = await montar(iaFalsa)(req({ metodo: 'OPTIONS', origen: 'https://sitio-malicioso.cl' }))
    assert.equal(mal.cabeceras['Access-Control-Allow-Origin'], undefined)
  })

  it('/estado es público pero NO expone el gasto ni el tope', async () => {
    const r = await montar(iaFalsa)(req({ metodo: 'GET', ruta: '/ia/estado' }))
    assert.deepEqual(r.cuerpo, { activa: true })
  })

  it('la ruta se reconoce venga como /ia/x, como ?ruta=x (reescritura de Vercel) o como /api/ia?ruta=x', async () => {
    const m = montar(iaFalsa)
    for (const [ruta, query] of [['/ia/estado', {}], ['/api/ia', { ruta: 'estado' }], ['/ia/estado', { ruta: 'estado' }]]) {
      const r = await m(req({ metodo: 'GET', ruta, query }))
      assert.deepEqual(r.cuerpo, { activa: true }, `${ruta} ${JSON.stringify(query)}`)
    }
  })

  it('clasificar: acepta una foto válida; rechaza tipo raro y tamaño excesivo', async () => {
    const m = montar(iaFalsa)
    const ok = await m(req({ body: { descripcion: 'x', foto: { base64: 'AAAA', tipo: 'image/jpeg' } } }))
    assert.equal(ok.codigo, 200)
    assert.deepEqual(ok.cuerpo.sugerencia, { categoria: 'Otro' })
    for (const foto of [{ base64: 'AAAA', tipo: 'application/pdf' }, { base64: 'A'.repeat(MAX_FOTO_BASE64 + 1), tipo: 'image/png' }, { base64: 5, tipo: 'image/png' }]) {
      const r = await m(req({ body: { foto }, ip: '9.9.9.9' }))
      assert.equal(r.codigo, 400)
    }
  })

  it('tope por IP: pasados los 12 por minuto responde 429; otra IP no se afecta; la IP no se guarda en claro', async () => {
    const m = montar(iaFalsa)
    const codigos = []
    for (let i = 0; i < LLAMADAS_POR_MINUTO_POR_IP + 3; i += 1) codigos.push((await m(req({ body: { descripcion: 'x' }, ip: '5.5.5.5' }))).codigo)
    assert.equal(codigos.filter((c) => c === 200).length, LLAMADAS_POR_MINUTO_POR_IP)
    assert.equal(codigos.filter((c) => c === 429).length, 3)
    assert.equal((await m(req({ body: { descripcion: 'x' }, ip: '6.6.6.6' }))).codigo, 200)
    const ids = (await db.collection('limites').get()).docs.map((d) => d.id).join(',')
    assert.ok(!ids.includes('5.5.5.5'))
  })

  it('duplicado y resumen validan su entrada; una ruta desconocida da 404; si la IA lanza, "sin sugerencia"', async () => {
    const m = montar(iaFalsa)
    for (const [ruta, body, codigo] of [['/ia/duplicado', {}, 400], ['/ia/resumen', {}, 400], ['/ia/otra', {}, 404]]) {
      const r = await m(req({ ruta, body, ip: `7.7.7.${codigo}` }))
      assert.equal(r.codigo, codigo, ruta)
    }
    const rota = montar({ ...iaFalsa, clasificarReporte: async () => { throw new Error('boom') } })
    const r = await rota(req({ body: { descripcion: 'x' }, ip: '8.8.8.8' }))
    assert.equal(r.codigo, 200)
    assert.equal(r.cuerpo.sugerencia, null)
  })
})

describe('/salud: estado calculado desde el libro, sin contadores en memoria', () => {
  const ahora = Date.parse('2026-12-11T15:00:00Z')
  const aviso = (id, estado, minutosAtras) => db.collection('avisos_whatsapp').doc(id).set({ estado, actualizado_en: require('firebase-admin/firestore').Timestamp.fromMillis(ahora - minutosAtras * 60_000) })

  it('sin actividad: ok', async () => {
    const d = await diagnostico(db, ahora)
    assert.equal(d.ok, true)
    assert.equal(d.minutos_desde_ultimo_envio, null)
  })

  it('envíos normales: ok y cuenta los minutos desde el último', async () => {
    await aviso('a', 'enviado', 30)
    await aviso('b', 'enviado', 10)
    await aviso('c', 'omitido', 5)
    const d = await diagnostico(db, ahora)
    assert.equal(d.ok, true)
    assert.equal(d.minutos_desde_ultimo_envio, 10)
    assert.equal(d.conteo.enviado, 2)
  })

  it('un aviso atascado más de 45 min es un problema', async () => {
    await aviso('a', 'enviado', 10)
    await aviso('x', 'enviando', 50)
    const d = await diagnostico(db, ahora)
    assert.equal(d.ok, false)
    assert.match(d.problemas[0], /atascados/)
  })

  it('solo fallos y ningún envío exitoso es un problema (lo que pasó el 9-ago en TuMuniAquí); un fallo suelto entre éxitos no', async () => {
    await aviso('f1', 'fallido', 20)
    assert.equal((await diagnostico(db, ahora)).ok, false)
    await aviso('ok1', 'enviado', 5)
    assert.equal((await diagnostico(db, ahora)).ok, true)
  })

  it('no incluye teléfonos ni datos personales', async () => {
    await db.collection('avisos_whatsapp').doc('p').set({ estado: 'enviado', para_fin: '5678', actualizado_en: require('firebase-admin/firestore').Timestamp.fromMillis(ahora) })
    assert.ok(!JSON.stringify(await diagnostico(db, ahora)).includes('5678'))
  })
})
