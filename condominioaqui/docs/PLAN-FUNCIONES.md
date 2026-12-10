# Plan de tres funciones nuevas — gastos comunes, asistente de reglamento, demo

**Fecha:** 10 de diciembre de 2026
**Estado:** las tres etapas implementadas y verificadas (1 y 2 contra emuladores, 3 en navegador). Detalle en `ARQUITECTURA.md` §11–§13.

Las tres funciones comparten una restricción que condiciona todo el diseño y que
conviene tener presente antes de leerlas: **el residente no tiene cuenta.**
Las reglas de Firestore no pueden apoyarse en su identidad, así que lo que
proteja datos de un hogar tiene que ser otra cosa (un secreto en la ruta) o no
proteger nada (datos públicos por decisión del administrador). Cada etapa dice
cuál de las dos es y por qué.

| Etapa | Qué | Colecciones nuevas | Quién escribe | Estado |
|---|---|---|---|---|
| 1 | Gastos comunes | `cuentas_unidad`, `gastos_comunes` | Administrador (y el residente solo adjunta comprobante) | **Hecha** |
| 2 | Asistente de reglamento y Ley 21.442 | `condominios/{id}/documentos/reglamento` | Administrador | **Hecha** |
| 3 | "Ver demo por dentro" | Ninguna: todo en memoria del navegador | — | **Hecha** (cambió el diseño, ver abajo) |

---

## Etapa 1 — Gastos comunes (hecha)

Detalle técnico en `ARQUITECTURA.md` §11. Resumen de lo que se agregó:

**Colecciones**

| Colección | Id del documento | Qué guarda |
|---|---|---|
| `cuentas_unidad` | el código de acceso (12 símbolos aleatorios) | torre, unidad, etiqueta, `activa`, quién y cuándo la creó |
| `gastos_comunes` | `{código}_{período}`, p. ej. `K7M2XQ9P4R3T_2026-11` | un cobro: monto, vencimiento, estado, link e instrucciones de pago, comprobante, quién tocó qué |

**Reglas** (`firestore.rules`, bloque "GASTOS COMUNES"): lectura individual abierta
a quien conozca la ruta completa; listado solo para el personal; el residente solo
puede adjuntar un comprobante a un cobro pendiente de SU unidad. 98 pruebas contra
el emulador, y 27 mutaciones de las reglas, todas detectadas.

**Índice nuevo:** `gastos_comunes` (`condominio_id` + `estado`). Ver §9 de
`ARQUITECTURA.md` por qué se declara aunque probablemente no haga falta.

---

## Etapa 2 — Asistente de reglamento y Ley 21.442 (hecha; ver ARQUITECTURA §12)

> Cambios respecto del diseño: no se registran las preguntas (ni siquiera el tema), y
> `reglamento_publico` no vive en `condominios/{id}` (que no es escribible) sino como campo
> `publico` del propio documento del reglamento. La Ley 21.442 viaja como archivo estático y se
> importa con un workflow de GitHub porque las sesiones de Claude no alcanzan la BCN.

### El riesgo que define el diseño

Un asistente que responde sobre multas, ruidos o mascotas y **cita un artículo**
puede equivocarse de una forma que aquí es grave: **inventar una cita**. Un
residente que recibe "Artículo 23: prohíbe mascotas" cuando ese artículo no
existe, o dice otra cosa, puede reclamar a su vecino o a la administración con
un respaldo falso. Un modelo de lenguaje, solo, genera citas verosímiles que no
son verdaderas.

Por eso la primera versión **no usa un modelo de lenguaje para responder**.

### Cómo funciona

1. El administrador carga el reglamento: pega el texto, el sistema lo parte por
   artículos (`Artículo 12°`, `Art. 12`, `ARTÍCULO DUODÉCIMO`…), le muestra la
   vista previa de cómo lo entendió y recién ahí lo guarda.
2. El residente escribe su duda. Se busca por relevancia (BM25) con un
   diccionario de sinónimos del dominio: *mascotas → perros, gatos, animales,
   tenencia responsable*; *ruidos → ruidos molestos, horario, silencio*; *visitas →
   visitantes, ingreso, estacionamiento de visitas*; *multas → sanciones,
   infracciones, mora, interés*.
3. La respuesta es **el texto textual del artículo** y su número, nunca una
   paráfrasis. Si nada supera el umbral de relevancia, dice "no encontré nada
   sobre eso en el reglamento" y ofrece reportar la duda a la administración.
4. Siempre con la leyenda "orientación; no es asesoría legal", como el resto de
   la app.

Una capa de lenguaje natural ("en palabras simples…") es posible después, con una
restricción dura: la salida se valida contra los artículos recuperados y se
descarta cualquier frase que no cite uno. Queda fuera de la primera versión.

### La Ley 21.442

**No se escribe de memoria.** El texto de la ley se importa desde la Biblioteca
del Congreso Nacional con un script (`scripts/importar-ley-21442.mjs`) que guarda
cada artículo textual, la fecha de consulta y una huella del contenido; una
persona lo revisa antes de publicarlo. Mientras no esté cargado, el asistente
dice que no tiene la ley y **no** responde sobre ella.

### Colecciones y reglas

| Colección | Qué guarda | Lectura | Escritura |
|---|---|---|---|
| `condominios/{id}/documentos/reglamento` | **un solo documento** con la lista de artículos, `version`, `actualizado_en`, `actualizado_por` | Según `reglamento_publico` del condominio (ver abajo) | Solo `ADMINISTRADOR` del condominio |
| `condominios/{id}` | se agrega el campo `reglamento_publico` (booleano) | ya es público | Solo ese campo, solo el administrador |

**Un documento y no un artículo por documento.** Un reglamento de 100 artículos
pesa ~150 kB y cabe en un documento (límite 1 MB): el residente lo lee con **una**
lectura y busca en su teléfono. Un documento por artículo serían 100 lecturas por
consulta y agotaría la cuota gratuita con pocos usuarios.

**La decisión que no es técnica.** El reglamento de copropiedad se inscribe en el
Conservador de Bienes Raíces: en la práctica es un documento público. Pero hay
administradores que lo consideran interno. Como el residente no tiene cuenta, la
única forma de que lo lea es que sea legible por quien conozca el link del
condominio. Por eso el administrador lo decide con `reglamento_publico` (por
defecto **falso**), y la pantalla se lo explica antes de activarlo.

**Lo que NO se guarda:** el texto de las preguntas. Un residente puede escribir
"mi vecino del 502 tiene un perro que ladra" y eso es un dato personal de un
tercero. Solo se registra el tema y si hubo respuesta, para que el administrador
vea qué se pregunta sin respuesta — sin guardar quién ni cómo lo dijo.

### Pruebas que irán con la etapa

Mismo estándar de la etapa 1: reglas contra el emulador y mutaciones; y una
batería de preguntas reales (mascotas, ruidos, visitas, multas) contra un
reglamento de ejemplo, que verifica que **cada cita devuelta existe y coincide
palabra por palabra** con el texto cargado.

---

## Etapa 3 — "Ver demo por dentro" (hecha; ver ARQUITECTURA §13)

> **Decisión tomada:** en vez de un proyecto de Firebase aparte, el recorrido corre
> íntegramente en memoria del navegador. Lo que sigue es el diseño original, conservado
> porque explica el problema de la cuota compartida.

### La alternativa obvia, y por qué no

Dejar un usuario de demostración con credenciales públicas en el proyecto real.
**No**, por una razón de cuota y no de seguridad de datos: el plan Spark tiene
50.000 lecturas diarias **compartidas por todo el proyecto**, y una visita al
panel de gastos comunes del demo cuesta 300–500 lecturas. Un centenar de visitas
curiosas en un día agotarían la cuota y dejarían sin servicio a un condominio
real. El demo no puede compartir presupuesto con producción.

### Lo que se propone

**Un proyecto de Firebase aparte para el demo** (gratis, ~5 minutos de clics en la
consola), con el mismo código y otra configuración:

- Reglas propias de solo lectura: ninguna escritura, de nadie.
- Tres usuarios de demostración (administrador, comité, conserjería) y un enlace
  de residente de muestra, todos sobre el condominio ficticio que ya siembra
  `scripts/crear-demo.mjs`.
- Una variable de build (`VITE_MODO_DEMO=true`) que inicia sesión sola y muestra
  el recorrido.
- Un componente de **recorrido guiado** (`TourDemo`) que resalta cada pantalla con
  una explicación: "así ve el administrador los comprobantes por revisar", "así
  llega el reporte de una filtración", etc.
- Las acciones que escriben (aprobar un pago) se **simulan en la pantalla**: el
  botón responde, el estado cambia a la vista, y no se guarda nada.

El botón "Ver demo por dentro" de la landing abre ese sitio.

### Qué hay que decidir antes de empezar

¿Crear el proyecto de Firebase del demo (recomendado), o aceptar el riesgo de
cuota y usar el de producción? Es lo único de las tres etapas que **no se puede
decidir desde el código**.

### Colecciones y reglas

Ninguna nueva en producción. En el proyecto del demo, `firestore.rules` reducido a
lecturas sobre el condominio `demo` y `allow write: if false`.

---

## Orden recomendado

1. **Etapa 1** (hecha) — es la que genera valor operativo para los administradores
   y le da sentido a las otras dos.
2. **Etapa 3** — antes que la 2, porque es lo que se usa en las reuniones de venta
   y porque demuestra la etapa 1. Pide la decisión del proyecto de Firebase.
3. **Etapa 2** — la más delicada. Conviene hacerla con la ley importada y
   revisada, no con texto de ejemplo.
