"""Regenera los íconos de la PWA de CondominioAquí (public/icons/*.png).

Dibujo: dos edificios blancos con ventanas, sobre el verde de la marca. Es el
mismo motivo de la pantalla de carga de la app. Se dibuja al 4x y se reduce para
que los bordes salgan suavizados.

    python3 scripts/generar-iconos.py        (requiere Pillow)
"""
from PIL import Image, ImageDraw

VERDE = (15, 118, 110)       # #0F766E, igual que theme_color
BLANCO = (255, 255, 255)
BLANCO_SUAVE = (255, 255, 255, 170)
S = 4  # factor de supersampling


def edificios(tam, zona_segura):
    """Imagen cuadrada `tam` con el motivo ocupando `zona_segura` (0-1) del lado."""
    L = tam * S
    img = Image.new('RGBA', (L, L), VERDE + (255,))
    d = ImageDraw.Draw(img, 'RGBA')

    lado = L * zona_segura
    x0 = (L - lado) / 2
    y0 = (L - lado) / 2
    u = lado / 100  # unidad: 1% de la zona segura

    def rect(x, y, w, h, color, r=0):
        box = [x0 + x * u, y0 + y * u, x0 + (x + w) * u, y0 + (y + h) * u]
        d.rounded_rectangle(box, radius=r * u, fill=color)

    # Edificio alto (izquierda) y bajo (derecha), apoyados en la misma base.
    rect(8, 12, 50, 82, BLANCO, 5)
    rect(62, 40, 30, 54, BLANCO, 5)

    # Ventanas del alto: 3 columnas x 5 filas.
    for fila in range(5):
        for col in range(3):
            rect(15 + col * 14, 20 + fila * 13, 8, 8, VERDE + (255,), 1.5)
    # Ventanas del bajo: 2 columnas x 3 filas.
    for fila in range(3):
        for col in range(2):
            rect(68 + col * 13, 48 + fila * 13, 8, 8, VERDE + (255,), 1.5)

    return img.resize((tam, tam), Image.LANCZOS).convert('RGB')


def redondeado(img, radio_pct):
    """Esquinas redondeadas con fondo transparente (para los íconos 'any')."""
    tam = img.size[0]
    mascara = Image.new('L', (tam * S, tam * S), 0)
    ImageDraw.Draw(mascara).rounded_rectangle([0, 0, tam * S, tam * S], radius=tam * S * radio_pct, fill=255)
    mascara = mascara.resize((tam, tam), Image.LANCZOS)
    salida = img.convert('RGBA')
    salida.putalpha(mascara)
    return salida


if __name__ == '__main__':
    base = 'public/icons/'
    redondeado(edificios(512, 0.74), 0.22).save(base + 'icon-512.png', optimize=True)
    redondeado(edificios(192, 0.74), 0.22).save(base + 'icon-192.png', optimize=True)
    # Maskable: sin esquinas propias (el sistema recorta) y motivo dentro del 60%
    # central, la zona que Android garantiza no recortar.
    edificios(512, 0.58).save(base + 'maskable-icon-512.png', optimize=True)
    # iOS no admite transparencia: fondo lleno, el sistema pone las esquinas.
    edificios(180, 0.74).save(base + 'apple-touch-icon.png', optimize=True)
    redondeado(edificios(64, 0.80), 0.22).save(base + 'favicon.png', optimize=True)
    print('Íconos regenerados en', base)
