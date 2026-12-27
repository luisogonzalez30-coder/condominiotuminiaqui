# Recursos visuales de la portada

Identidad visual de la portada (`src/pages/LandingPage.jsx`), 27-dic-2026: lujo silencioso,
editorial y arquitectónico. Papel tibio `#f7f5f1`, tinta de noche `#0e1015` y bronce apagado
`#a8845c` (tokens en `src/index.css`, sección "Portada", y `papel` / `noche` / `bronce` en
`tailwind.config.js`). Solo la portada los usa; el panel no cambia.

## Archivos

| Archivo | Qué es | Dónde se usa |
|---|---|---|
| `public/landing/escena-edificio-{960,1600,2400}.avif` | Escena del hero (AVIF) | `HeroEscena.jsx`, fondo del hero |
| `public/landing/escena-edificio-{960,1600,2400}.webp` | Misma escena (WebP) | `HeroEscena.jsx`, si el navegador no lee AVIF |
| `public/landing/escena-edificio-1600.jpg` | Respaldo JPG | `HeroEscena.jsx`, navegadores antiguos |
| `public/landing/grano.png` | Grano fotográfico en mosaico (160 px) | clase `.grano`: sección Producto, bloque de precio y pie |
| `recursos/landing/escena-edificio.svg` | Fuente vectorial de la escena | No se publica; la regenera el script |
| `scripts/generar-recursos-landing.mjs` | Genera todo lo anterior | `npm i --no-save sharp && node scripts/generar-recursos-landing.mjs` |

Las maquetas del producto (panel con selector de edificio, pestaña Conciliar, recorrido de un
cobro con los avisos de WhatsApp) no son imágenes: son componentes HTML en
`src/components/landing/MaquetasProducto.jsx`, con los textos reales del panel y datos ficticios.

## Cambiar la escena por la foto de Google Flow

La escena actual es una ilustración propia, sin derechos de terceros. Para usar la imagen
generada en Google Flow (proyecto "Edificio en Santiago al atardecer" en la cuenta de Luis):

1. Descargarla desde Flow en la mayor resolución disponible.
2. `node scripts/generar-recursos-landing.mjs --foto ruta/a/la-imagen.webp`
3. Revisar el hero y publicar. No hay que tocar código: los nombres de archivo son los mismos.

El encuadre tiene que dejar el edificio en el tercio derecho: el titular va sobre el cielo de
la izquierda. Prompt usado:

> Imagen fotográfica 16:9, sin texto ni logos: edificio residencial contemporáneo de 20 pisos en
> Santiago de Chile al atardecer, fachada de hormigón claro con quiebravistas verticales finos y
> muro cortina de vidrio, algunos departamentos con luz cálida encendida, hall de acceso
> iluminado. El edificio ocupa el tercio derecho del encuadre; el lado izquierdo es cielo limpio
> que degrada de azul noche a ámbar suave sobre la silueta de la cordillera de los Andes, espacio
> negativo amplio para un titular. Luz cálida controlada, profundidad de campo sutil con árboles
> fuera de foco en primer plano, fotografía de arquitectura editorial, lente 35 mm, colores
> sobrios, grano fino, estilo revista de diseño, sin personas.

## Movimiento

- Aparición al scroll: `[data-revelar]` + clase `.revelar`, un solo IntersectionObserver en la
  portada.
- Parallax del hero: máximo ~40 px, en requestAnimationFrame (`HeroEscena.jsx`).
- Pestañas de rol: indicador que se desliza y fundido del panel (`SeccionRoles.jsx`).
- Borde que sigue al puntero en las tarjetas de funciones (`.brillo`, solo con mouse).

Con `prefers-reduced-motion: reduce` todo lo anterior se apaga y el contenido se muestra de
inmediato.
