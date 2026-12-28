// Genera los recursos gráficos de la portada (src/pages/LandingPage.jsx):
//
//   recursos/landing/escena-edificio.svg      fuente vectorial de la escena (fuera de public/: no se
//                                             publica ni entra al precache del Service Worker)
//   public/landing/escena-edificio-{960,1600,2400}.avif / .webp
//   public/landing/escena-edificio-1600.jpg   respaldo para navegadores sin AVIF ni WebP
//   public/landing/grano.png                  grano fotográfico en mosaico (256 px)
//
// La escena es una ilustración propia —no una foto de stock ni una imagen generada con IA—:
// un edificio residencial contemporáneo al atardecer con la cordillera detrás. Se dibuja en
// código para que sea reproducible, liviana y sin derechos de terceros. Si más adelante se
// encarga una foto o un render real, basta con reemplazar los archivos escena-edificio-* con
// el mismo nombre y proporción (16:9) y la portada los toma sin tocar código.
//
// Uso (sharp no es dependencia del proyecto: se instala solo para correr esto):
//   npm i --no-save sharp && node scripts/generar-recursos-landing.mjs
//
// Con una foto o render propio (por ejemplo, la imagen generada en Google Flow), en 16:9:
//   node scripts/generar-recursos-landing.mjs --foto ruta/a/la-imagen.webp
// Se recorta al centro a 16:9 y se exportan los mismos archivos escena-edificio-*. Si la foto es
// más angosta que 2400 px, la versión de 2400 se agranda (la portada siempre pide los tres
// anchos); conviene exportar desde Flow en la mayor resolución disponible.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const destino = join(raiz, 'public', 'landing')
mkdirSync(destino, { recursive: true })
const fuente = join(raiz, 'recursos', 'landing')
mkdirSync(fuente, { recursive: true })

// Congruencial lineal con semilla fija: la escena sale igual cada vez que se genera.
function generador(semilla) {
  let s = semilla
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}
const azar = generador(20261227)
const r1 = (n) => Math.round(n * 10) / 10

const ANCHO = 2400
const ALTO = 1350

// ---------- Fachadas ----------
// Cada piso: losa de hormigón + paños de vidrio. Una parte de los departamentos tiene la luz
// encendida (tono cálido, intensidad variable); el resto refleja el cielo.
function fachada({ x, y, ancho, alto, piso = 58, losa = 9, columnas, encendidas = 0.32, idReflejo, idLuz, opacidad = 1 }) {
  const partes = []
  const pisos = Math.floor(alto / piso)
  const paño = ancho / columnas
  for (let p = 0; p < pisos; p += 1) {
    const py = y + p * piso
    partes.push(`<rect x="${r1(x)}" y="${r1(py)}" width="${r1(ancho)}" height="${losa}" fill="url(#losa)"/>`)
    for (let c = 0; c < columnas; c += 1) {
      const vx = x + c * paño + 2
      const vy = py + losa
      const va = paño - 4
      const vh = piso - losa
      const luz = azar() < encendidas
      if (luz) {
        const intensidad = 0.55 + azar() * 0.45
        partes.push(`<rect x="${r1(vx)}" y="${r1(vy)}" width="${r1(va)}" height="${vh}" fill="url(#${idLuz})" opacity="${r1(intensidad * opacidad * 10) / 10}"/>`)
        // Cortina a medio cerrar en algunos: rompe la regularidad, se ve habitado.
        if (azar() < 0.35) {
          const cortina = vh * (0.25 + azar() * 0.4)
          partes.push(`<rect x="${r1(vx)}" y="${r1(vy)}" width="${r1(va)}" height="${r1(cortina)}" fill="#e7c9a2" opacity="${r1(0.35 * opacidad * 10) / 10}"/>`)
        }
      } else {
        partes.push(`<rect x="${r1(vx)}" y="${r1(vy)}" width="${r1(va)}" height="${vh}" fill="url(#${idReflejo})" opacity="${opacidad}"/>`)
      }
      // Montante vertical fino entre paños.
      partes.push(`<rect x="${r1(x + (c + 1) * paño - 1)}" y="${r1(vy)}" width="2" height="${vh}" fill="#16171c" opacity="0.85"/>`)
    }
    // Baranda de vidrio: una línea clara y translúcida sobre cada losa.
    partes.push(`<rect x="${r1(x)}" y="${r1(py + losa)}" width="${r1(ancho)}" height="1.5" fill="#f3dcc0" opacity="${r1(0.18 * opacidad * 100) / 100}"/>`)
  }
  return partes.join('')
}

// ---------- Cordillera ----------
function cordillera(base, amplitud, pasos, rugosidad) {
  let d = `M0 ${ALTO} L0 ${base}`
  for (let i = 0; i <= pasos; i += 1) {
    const x = (ANCHO / pasos) * i
    const onda = Math.sin(i * 0.55) * amplitud * 0.5 + Math.sin(i * 0.17 + 1.3) * amplitud
    const ruido = (azar() - 0.5) * rugosidad
    d += ` L${r1(x)} ${r1(base - Math.abs(onda) - ruido)}`
  }
  return `${d} L${ANCHO} ${ALTO} Z`
}

// ---------- Árboles del primer plano ----------
function copas(cantidad, yBase, escala) {
  const partes = []
  for (let i = 0; i < cantidad; i += 1) {
    const cx = (ANCHO / cantidad) * i + azar() * 120
    const rx = (60 + azar() * 90) * escala
    const ry = (70 + azar() * 110) * escala
    partes.push(`<ellipse cx="${r1(cx)}" cy="${r1(yBase - ry * 0.6)}" rx="${r1(rx)}" ry="${r1(ry)}"/>`)
  }
  return partes.join('')
}

const torre = { x: 1440, y: 190, ancho: 500, alto: 1100 }
const lateral = { x: 1975, y: 560, ancho: 425, alto: 760 }
const fondo = { x: 1010, y: 820, ancho: 360, alto: 480 }

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ANCHO} ${ALTO}" width="${ANCHO}" height="${ALTO}">
<defs>
  <linearGradient id="cielo" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#121826"/>
    <stop offset="0.38" stop-color="#2a2f44"/>
    <stop offset="0.62" stop-color="#5e5466"/>
    <stop offset="0.8" stop-color="#b98a6f"/>
    <stop offset="0.92" stop-color="#e2b38a"/>
    <stop offset="1" stop-color="#eac39b"/>
  </linearGradient>
  <radialGradient id="sol" cx="0.5" cy="0.5" r="0.5">
    <stop offset="0" stop-color="#ffd8a6" stop-opacity="0.75"/>
    <stop offset="0.35" stop-color="#f4b783" stop-opacity="0.32"/>
    <stop offset="1" stop-color="#f4b783" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="bruma" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#e9bf98" stop-opacity="0"/>
    <stop offset="0.55" stop-color="#d9a782" stop-opacity="0.38"/>
    <stop offset="1" stop-color="#7b5f5a" stop-opacity="0.2"/>
  </linearGradient>
  <linearGradient id="losa" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#5a5250"/>
    <stop offset="0.5" stop-color="#3a3638"/>
    <stop offset="1" stop-color="#262428"/>
  </linearGradient>
  <linearGradient id="reflejo" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#3c4357"/>
    <stop offset="0.6" stop-color="#55506a"/>
    <stop offset="1" stop-color="#8a6f6c"/>
  </linearGradient>
  <linearGradient id="reflejoOscuro" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#262a37"/>
    <stop offset="1" stop-color="#4a4250"/>
  </linearGradient>
  <linearGradient id="luz" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffd9a3"/>
    <stop offset="1" stop-color="#e59f5f"/>
  </linearGradient>
  <linearGradient id="luzSuave" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#f3c995"/>
    <stop offset="1" stop-color="#c98b58"/>
  </linearGradient>
  <linearGradient id="canto" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#f1c79c" stop-opacity="0.55"/>
    <stop offset="1" stop-color="#f1c79c" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="velo" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#9aa3c0" stop-opacity="0.16"/>
    <stop offset="0.55" stop-color="#9aa3c0" stop-opacity="0"/>
    <stop offset="1" stop-color="#f0b98a" stop-opacity="0.12"/>
  </linearGradient>
  <linearGradient id="suelo" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#1b1a20" stop-opacity="0"/>
    <stop offset="1" stop-color="#0d0d11"/>
  </linearGradient>
  <radialGradient id="viñeta" cx="0.55" cy="0.5" r="0.75">
    <stop offset="0.55" stop-color="#000" stop-opacity="0"/>
    <stop offset="1" stop-color="#000" stop-opacity="0.45"/>
  </radialGradient>
  <filter id="lejos" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="7"/></filter>
  <filter id="medio" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="3"/></filter>
  <filter id="cerca" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="9"/></filter>
    <filter id="grano" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" stitchTiles="stitch"/>
    <feColorMatrix type="matrix" values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.9 0"/>
  </filter>
</defs>

<rect width="${ANCHO}" height="${ALTO}" fill="url(#cielo)"/>
<ellipse cx="1220" cy="1080" rx="900" ry="520" fill="url(#sol)"/>

<g filter="url(#lejos)">
  <path d="${cordillera(1010, 120, 40, 60)}" fill="#8a7680" opacity="0.55"/>
</g>
<g filter="url(#medio)">
  <path d="${cordillera(1080, 70, 60, 34)}" fill="#5d5263" opacity="0.7"/>
</g>
<rect y="900" width="${ANCHO}" height="450" fill="url(#bruma)"/>

<!-- Bloque de fondo: menos contraste y algo desenfocado, da profundidad -->
<g filter="url(#lejos)" opacity="0.42">
  <rect x="${fondo.x}" y="${fondo.y}" width="${fondo.ancho}" height="${fondo.alto}" fill="#2d2a33"/>
  ${fachada({ ...fondo, piso: 34, losa: 6, columnas: 9, encendidas: 0.12, idReflejo: 'reflejoOscuro', idLuz: 'luzSuave', opacidad: 0.8 })}
</g>

<!-- Bloque lateral -->
<rect x="${lateral.x}" y="${lateral.y}" width="${lateral.ancho}" height="${lateral.alto}" fill="#1f1d23"/>
${fachada({ ...lateral, piso: 44, losa: 8, columnas: 10, encendidas: 0.1, idReflejo: 'reflejoOscuro', idLuz: 'luzSuave', opacidad: 0.9 })}

<!-- Torre principal -->
<g>
  <rect x="${torre.x}" y="${torre.y}" width="${torre.ancho}" height="${torre.alto}" fill="#24222a"/>
  ${fachada({ ...torre, piso: 46, losa: 8, columnas: 12, encendidas: 0.13, idReflejo: 'reflejo', idLuz: 'luz' })}
  <!-- Reflejo del cielo sobre el muro cortina: más frío arriba, tibio abajo -->
  <rect x="${torre.x}" y="${torre.y}" width="${torre.ancho}" height="${torre.alto}" fill="url(#velo)"/>
  <!-- Quiebravistas verticales: aletas finas cada dos paños -->
  ${Array.from({ length: 7 }, (_, i) => `<rect x="${r1(torre.x + (torre.ancho / 6) * i - 3)}" y="${torre.y}" width="6" height="${torre.alto}" fill="#3b3639"/><rect x="${r1(torre.x + (torre.ancho / 6) * i - 3)}" y="${torre.y}" width="1.5" height="${torre.alto}" fill="#f1cfaa" opacity="0.28"/>`).join('')}
  <!-- Canto poniente encendido por la última luz del día -->
  <rect x="${torre.x}" y="${torre.y}" width="26" height="${torre.alto}" fill="url(#canto)"/>
  <!-- Hall de acceso en doble altura, encendido -->
  <rect x="${torre.x + 8}" y="${torre.y + torre.alto - 44}" width="${torre.ancho - 16}" height="44" fill="url(#luz)" opacity="0.72"/>
  <rect x="${torre.x + 8}" y="${torre.y + torre.alto - 44}" width="${torre.ancho - 16}" height="44" fill="#2a1d14" opacity="0.25"/>
  <ellipse cx="${torre.x + torre.ancho / 2}" cy="${torre.y + torre.alto + 6}" rx="${torre.ancho * 0.7}" ry="34" fill="#f2b37a" opacity="0.22" filter="url(#medio)"/>
  <!-- Coronamiento -->
  <rect x="${torre.x - 14}" y="${torre.y - 22}" width="${torre.ancho + 28}" height="22" fill="#2e2b31"/>
  <rect x="${torre.x - 14}" y="${torre.y - 22}" width="${torre.ancho + 28}" height="2" fill="#f3d2ad" opacity="0.5"/>
</g>

<!-- Primer plano: árboles fuera de foco y suelo -->
<rect y="1180" width="${ANCHO}" height="170" fill="url(#suelo)"/>
<g fill="#121216" filter="url(#cerca)" opacity="0.95">${copas(26, 1395, 0.42)}<rect y="1300" width="${ANCHO}" height="60"/></g>

<rect width="${ANCHO}" height="${ALTO}" fill="url(#viñeta)"/>
<rect width="${ANCHO}" height="${ALTO}" filter="url(#grano)" opacity="0.06"/>
</svg>
`

writeFileSync(join(fuente, 'escena-edificio.svg'), svg)

// Grano en mosaico para fondos planos: ruido neutro casi transparente.
const grano = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160">
<filter id="g" x="0" y="0" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="11" stitchTiles="stitch"/>
  <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.5 0"/>
</filter>
<rect width="160" height="160" filter="url(#g)"/>
</svg>`

let sharp
try {
  sharp = (await import('sharp')).default
} catch {
  console.error('Falta sharp. Instálalo solo para esto: npm i --no-save sharp')
  process.exit(1)
}

const indiceFoto = process.argv.indexOf('--foto')
const foto = indiceFoto > -1 ? process.argv[indiceFoto + 1] : null
const base = foto ? sharp(foto) : sharp(Buffer.from(svg), { density: 72 })
const anchoOrigen = foto ? (await base.metadata()).width : ANCHO
if (foto) console.log(`Usando la foto ${foto} (${anchoOrigen} px de ancho) en vez de la ilustración.`)
for (const ancho of [960, 1600, 2400]) {
  const alto = Math.round((ancho * ALTO) / ANCHO)
  const lienzo = base.clone().resize(ancho, alto, { fit: 'cover', position: 'centre' })
  await lienzo.clone().avif({ quality: 52, effort: 6 }).toFile(join(destino, `escena-edificio-${ancho}.avif`))
  await lienzo.clone().webp({ quality: 74, effort: 6 }).toFile(join(destino, `escena-edificio-${ancho}.webp`))
  if (ancho === 1600) await lienzo.clone().jpeg({ quality: 76, mozjpeg: true, progressive: true }).toFile(join(destino, 'escena-edificio-1600.jpg'))
}
await sharp(Buffer.from(grano)).png({ compressionLevel: 9, palette: true }).toFile(join(destino, 'grano.png'))

console.log('Recursos generados en public/landing/')
