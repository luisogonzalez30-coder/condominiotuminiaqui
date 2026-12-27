import { useEffect, useRef } from 'react'

// Fondo del hero: la escena arquitectónica (public/landing/escena-edificio-*), generada por
// scripts/generar-recursos-landing.mjs. AVIF primero, WebP después y JPG de respaldo.
//
// Va en una capa absoluta dentro de una sección de alto mínimo fijo: la imagen nunca empuja
// el contenido al cargar (CLS cero). Es el elemento más grande de la portada, así que se pide
// con prioridad alta y sin carga diferida.
//
// Parallax: la capa baja como máximo 40 px mientras el hero está en pantalla. Se actualiza en
// requestAnimationFrame, solo escribe una variable CSS y no corre si el sistema pidió menos
// movimiento.
const ANCHOS = [960, 1600, 2400]
const srcset = (formato) => ANCHOS.map((a) => `/landing/escena-edificio-${a}.${formato} ${a}w`).join(', ')

export default function HeroEscena() {
  const capa = useRef(null)

  useEffect(() => {
    const nodo = capa.current
    if (!nodo || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    let pendiente = false
    const actualizar = () => {
      pendiente = false
      const y = Math.min(window.scrollY, window.innerHeight)
      nodo.style.setProperty('--desplazamiento', `${(y * 0.08).toFixed(1)}px`)
    }
    const alDesplazar = () => {
      if (pendiente) return
      pendiente = true
      requestAnimationFrame(actualizar)
    }
    window.addEventListener('scroll', alDesplazar, { passive: true })
    return () => window.removeEventListener('scroll', alDesplazar)
  }, [])

  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden bg-noche">
      <div ref={capa} className="parallax absolute inset-0">
        <picture>
          <source type="image/avif" srcSet={srcset('avif')} sizes="100vw" />
          <source type="image/webp" srcSet={srcset('webp')} sizes="100vw" />
          <img
            src="/landing/escena-edificio-1600.jpg"
            alt=""
            width="1600"
            height="900"
            decoding="async"
            fetchpriority="high"
            className="h-full w-full object-cover object-[68%_center]"
          />
        </picture>
      </div>
      {/* Velo para el titular: oscurece el espacio negativo de la izquierda y el pie, donde
          se apoyan el texto y las maquetas. */}
      <div className="absolute inset-0 bg-gradient-to-r from-noche/85 via-noche/45 to-noche/0" />
      <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-noche via-noche/60 to-transparent" />
    </div>
  )
}
