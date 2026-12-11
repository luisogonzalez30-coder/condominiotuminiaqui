// Adaptador entre el objeto de petición de Vercel (un IncomingMessage de Node) y la forma
// plana con la que trabaja el resto del código: { method, path, query, headers, rawBody, body }.
//
// Los manejadores no tocan req/res: reciben una petición plana y devuelven
// { codigo, cuerpo, cabeceras }. Así se prueban sin un servidor y no dependen de los ayudantes
// (res.status().json()) de ninguna plataforma.
//
// El CUERPO CRUDO importa: la firma de Meta es un HMAC de los bytes exactos que mandó. Si el
// cuerpo se parsea y se vuelve a serializar, la firma ya no calza. Por eso se lee el flujo
// directamente y nunca se toca req.body antes (Vercel lo parsea de forma perezosa al
// accederlo). Si el flujo ya se consumió, se usa req.body solo cuando es Buffer o texto; un
// objeto ya parseado NO sirve para verificar la firma, y el webhook lo rechazará (falla seguro).

function leerFlujo(req) {
  return new Promise((resolver, rechazar) => {
    const trozos = []
    req.on('data', (t) => trozos.push(Buffer.isBuffer(t) ? t : Buffer.from(t)))
    req.on('end', () => resolver(Buffer.concat(trozos)))
    req.on('error', rechazar)
  })
}

async function leerCrudo(req) {
  if (req.readable && !req.readableEnded && typeof req.on === 'function') return leerFlujo(req)
  if (Buffer.isBuffer(req.body)) return req.body
  if (typeof req.body === 'string') return Buffer.from(req.body)
  return Buffer.alloc(0)
}

function ipDe(headers, req) {
  const reenviada = String(headers['x-forwarded-for'] || headers['x-real-ip'] || '').split(',')[0].trim()
  return reenviada || req.socket?.remoteAddress || 'sin-ip'
}

async function aPeticion(req) {
  const headers = Object.fromEntries(Object.entries(req.headers || {}).map(([k, v]) => [k.toLowerCase(), v]))
  const url = new URL(req.url || '/', 'http://local')
  const rawBody = ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? Buffer.alloc(0) : await leerCrudo(req)

  let body
  if (rawBody.length > 0 && String(headers['content-type'] || '').includes('json')) {
    try {
      body = JSON.parse(rawBody.toString('utf8'))
    } catch {
      body = undefined // cuerpo ilegible: cada manejador valida lo que necesita
    }
  }

  return {
    method: req.method,
    path: url.pathname,
    query: { ...Object.fromEntries(url.searchParams), ...(req.query && typeof req.query === 'object' ? req.query : {}) },
    headers,
    rawBody,
    body,
    ip: ipDe(headers, req),
    get: (nombre) => headers[String(nombre).toLowerCase()],
  }
}

function responder(res, { codigo = 200, cuerpo = '', cabeceras = {} }) {
  res.statusCode = codigo
  for (const [k, v] of Object.entries(cabeceras)) res.setHeader(k, v)
  if (cuerpo !== null && typeof cuerpo === 'object') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(cuerpo))
  } else {
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.end(String(cuerpo))
  }
}

const json = (codigo, cuerpo, cabeceras = {}) => ({ codigo, cuerpo, cabeceras })

module.exports = { aPeticion, responder, leerCrudo, json }
