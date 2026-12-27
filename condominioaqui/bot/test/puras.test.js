const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const T = require('../src/textos')
const { etiquetaCategoria, existeCategoria, CATEGORIAS } = require('../src/catalogo')
const { PLANTILLAS } = require('../src/plantillas')
const R = require('../src/respuestas')
const { extraerNumeroTicket, pideSusReportes, firmaValida } = require('../src/webhook')
const crypto = require('crypto')

describe('textos', () => {
  it('limpiarParametro cumple las reglas de Meta (sin saltos, tabs ni espacios dobles, nunca vacío)', () => {
    assert.equal(T.limpiarParametro('a\nb\t c   d'), 'a b c d')
    assert.equal(T.limpiarParametro(''), '-')
    assert.equal(T.limpiarParametro(null), '-')
    assert.equal(T.limpiarParametro('x'.repeat(500)).length, 200)
  })

  it('formatearParaGraphApi: solo celulares chilenos válidos', () => {
    assert.equal(T.formatearParaGraphApi('+56912345678'), '56912345678')
    assert.equal(T.formatearParaGraphApi('912345678'), '56912345678')
    assert.equal(T.formatearParaGraphApi('56 9 1234 5678'), '56912345678')
    for (const malo of ['', null, undefined, '12345', '+56212345678', '+5691234567', '+1 415 555 0100', 'hola']) {
      assert.equal(T.formatearParaGraphApi(malo), null, String(malo))
    }
  })

  it('variantesDeContacto cubre cómo pudo guardarse el teléfono', () => {
    assert.deepEqual(T.variantesDeContacto('56912345678').sort(), ['+56912345678', '+56912345678', '56912345678', '912345678'].filter((v, i, a) => a.indexOf(v) === i).sort())
    assert.deepEqual(T.variantesDeContacto(''), [])
  })

  it('períodos, montos y fechas', () => {
    assert.equal(T.etiquetaPeriodo('2026-12'), 'diciembre de 2026')
    assert.equal(T.etiquetaPeriodo('2026-13'), '2026-13')
    assert.equal(T.formatearMonto(41500), '$41.500')
    assert.equal(T.formatearMonto(1234567), '$1.234.567')
    assert.equal(T.formatearMonto('x'), '-')
    assert.equal(T.formatearFechaISO('2026-12-18'), '18-12-2026')
    assert.equal(T.formatearNumeroTicket('482173'), '482 173')
    assert.equal(T.formatearNumeroTicket('INC-20260802-8BD7'), 'INC-20260802-8BD7')
  })

  it('hoyEnChile usa la hora de Chile, no la UTC', () => {
    // 01:00 UTC del 11-dic = 22:00 del 10-dic en Chile (verano, UTC-3)
    assert.equal(T.hoyEnChile(new Date('2026-12-11T01:00:00Z')), '2026-12-10')
    assert.equal(T.hoyEnChile(new Date('2026-12-11T12:00:00Z')), '2026-12-11')
  })

  it('avisoVencido: pasado el tope sí, dentro no, sin fecha no', () => {
    const ahora = Date.parse('2026-12-11T12:00:00Z')
    assert.equal(T.avisoVencido(new Date('2026-12-11T00:00:00Z'), ahora, 24).vencido, false)
    assert.equal(T.avisoVencido(new Date('2026-12-09T00:00:00Z'), ahora, 24).vencido, true)
    assert.equal(T.avisoVencido(null, ahora, 24).vencido, false)
    assert.equal(T.avisoVencido(new Date('2020-01-01'), ahora, 0).vencido, false, '0 desactiva el tope')
  })

  it('urls apuntan al condominio y escapan el slug', () => {
    const u = T.urls('https://edificia.web.app/', 'parque-demo')
    assert.equal(u.estado, 'https://edificia.web.app/parque-demo/estado')
    assert.equal(u.cuenta, 'https://edificia.web.app/parque-demo/cuenta')
    assert.equal(T.urls('https://x.cl', 'a/b ?').estado, 'https://x.cl/a%2Fb%20%3F/estado')
  })
})

describe('catálogo (generado desde la app)', () => {
  it('tiene las 84 categorías y resuelve etiquetas', () => {
    assert.equal(CATEGORIAS.length, 84)
    assert.equal(existeCategoria('Otro'), true)
    assert.equal(existeCategoria('constructor'), false, 'no debe confundirse con propiedades de Object')
    assert.equal(existeCategoria('Inventada'), false)
    assert.equal(etiquetaCategoria('Ascensor_detenido').length > 0, true)
    assert.equal(etiquetaCategoria('Rara_cosa'), 'Rara cosa')
  })
})

describe('plantillas de Meta', () => {
  for (const [id, p] of Object.entries(PLANTILLAS)) {
    it(`${id}: nombre válido, variables correlativas y ninguna al inicio ni al final`, () => {
      assert.match(p.nombre, /^[a-z0-9_]+$/)
      const vars = [...p.textoEnMeta.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]))
      assert.deepEqual(vars, vars.map((_, i) => i + 1), 'correlativas desde {{1}}')
      assert.equal(vars.length, p.variables.length, 'tantas variables como las declaradas')
      assert.ok(!/^\{\{/.test(p.textoEnMeta), 'Meta rechaza una variable al inicio')
      assert.ok(!/\}\}$/.test(p.textoEnMeta), 'Meta rechaza una variable al final')
      assert.ok(p.textoEnMeta.length <= 1024)
    })
  }
})

describe('respuestas al residente', () => {
  const t = { categoria: 'Ascensor_detenido', estado: 'En Proceso', fecha_creacion: new Date('2026-12-05T15:00:00Z') }

  it('estado de un ticket: lleva número, condominio, estado y enlace', () => {
    const r = R.armarRespuestaTicket('482173', t, { condominio: 'Parque Demo', urlEstado: 'https://x/estado' })
    assert.match(r, /482 173/)
    assert.match(r, /Parque Demo/)
    assert.match(r, /En proceso/)
    assert.match(r, /05-12-2026/)
    assert.match(r, /https:\/\/x\/estado/)
  })

  it('"Resuelto" muestra la fecha de cierre; los demás no', () => {
    const r = R.armarRespuestaTicket('482173', { ...t, estado: 'Resuelto', fecha_cierre: new Date('2026-12-08T15:00:00Z') }, { urlEstado: 'u' })
    assert.match(r, /Resuelto el 08-12-2026/)
    assert.doesNotMatch(R.armarRespuestaTicket('1', t, { urlEstado: 'u' }), /Resuelto el/)
  })

  it('un estado desconocido se muestra tal cual, nunca "undefined"', () => {
    assert.doesNotMatch(R.armarRespuestaTicket('1', { ...t, estado: undefined }, { urlEstado: 'u' }), /undefined/)
  })

  it('lista de reportes: vacía y con varios condominios', () => {
    assert.match(R.armarListaDeReportes([], { urlEstado: 'u' }), /No encontré reportes/)
    const l = R.armarListaDeReportes(
      [
        { numero_ticket: '111111', categoria: 'Otro', estado: 'Pendiente', condominio: 'A' },
        { numero_ticket: '222222', categoria: 'Otro', estado: 'Resuelto', condominio: 'B' },
      ],
      { urlEstado: 'u' },
    )
    assert.match(l, /111 111.*\(A\)/)
    assert.match(l, /222 222.*\(B\)/)
  })
})

describe('webhook: piezas puras', () => {
  it('extrae el número de ticket de una frase', () => {
    assert.equal(extraerNumeroTicket('hola, quiero saber del 482 173 por favor'), '482173')
    assert.equal(extraerNumeroTicket('482-173'), '482173')
    assert.equal(extraerNumeroTicket('mi ticket INC-20260802-8bd7'), 'INC-20260802-8BD7')
    assert.equal(extraerNumeroTicket('hola buenas tardes'), null)
    assert.equal(extraerNumeroTicket('el 12345 no alcanza'), null)
  })

  it('reconoce "mis reportes" con y sin tildes', () => {
    assert.equal(pideSusReportes('Mis reportes'), true)
    assert.equal(pideSusReportes('perdí mi número'), true)
    assert.equal(pideSusReportes('hola'), false)
  })

  it('la firma de Meta se verifica con HMAC-SHA256 sobre el cuerpo crudo', () => {
    const cuerpo = Buffer.from('{"a":1}')
    const firma = `sha256=${crypto.createHmac('sha256', 'secreto').update(cuerpo).digest('hex')}`
    assert.equal(firmaValida(cuerpo, firma, 'secreto'), true)
    assert.equal(firmaValida(cuerpo, firma, 'otro-secreto'), false)
    assert.equal(firmaValida(Buffer.from('{"a":2}'), firma, 'secreto'), false, 'cuerpo alterado')
    assert.equal(firmaValida(cuerpo, 'sha256=00', 'secreto'), false)
    assert.equal(firmaValida(cuerpo, undefined, 'secreto'), false)
    assert.equal(firmaValida(cuerpo, firma, ''), false, 'sin secreto configurado nunca valida')
    assert.equal(firmaValida(undefined, firma, 'secreto'), false)
  })
})

describe('sin infraestructura de proceso permanente ni de plan de pago', () => {
  const fs = require('fs')
  const path = require('path')
  const raiz = path.join(__dirname, '..')
  const codigo = (carpeta) =>
    fs.readdirSync(path.join(raiz, carpeta)).filter((f) => f.endsWith('.js')).map((f) => path.join(raiz, carpeta, f))

  it('el código no contiene auto-ping, temporizadores, escuchas permanentes ni Cloud Functions', () => {
    for (const a of [...codigo('src'), ...codigo('api')]) {
      const sinComentarios = fs.readFileSync(a, 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
      assert.doesNotMatch(sinComentarios, /setInterval|RENDER_EXTERNAL_URL|onSnapshot\(|firebase-functions/, path.basename(a))
    }
  })

  it('las únicas dependencias son firebase-admin y el SDK de Anthropic (nada de firebase-functions)', () => {
    const { dependencies } = JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8'))
    assert.deepEqual(Object.keys(dependencies).sort(), ['@anthropic-ai/sdk', 'firebase-admin'])
  })

  it('firebase.json de la app no declara funciones ni emuladores de funciones (el despliegue de Hosting sigue en plan Spark)', () => {
    const cfg = JSON.parse(fs.readFileSync(path.join(raiz, '..', 'firebase.json'), 'utf8'))
    assert.equal(cfg.functions, undefined)
    assert.equal(cfg.emulators.functions, undefined)
  })

  it('hay un archivo api/ por cada endpoint y vercel.json los reescribe', () => {
    assert.deepEqual(codigo('api').map((f) => path.basename(f)).sort(), ['barrido.js', 'comunidad.js', 'condominios.js', 'ia.js', 'mp-oauth.js', 'notificar.js', 'pagos.js', 'reservas.js', 'salud.js', 'webhook.js'])
    const v = JSON.parse(fs.readFileSync(path.join(raiz, 'vercel.json'), 'utf8'))
    assert.deepEqual(v.rewrites.map((r) => r.source).sort(), ['/ia/:ruta', '/salud', '/webhook'])
    assert.equal(v.crons[0].path, '/api/barrido')
  })
})
