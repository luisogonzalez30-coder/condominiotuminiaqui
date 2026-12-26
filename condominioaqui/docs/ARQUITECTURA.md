# CondominioAquí — arquitectura y plan

**Fecha:** 14 de septiembre de 2026
**Documento hermano:** `docs/ESTUDIO-MERCADO.md` (por qué se hace esto)

---

## 1. Qué es y qué no

Producto **independiente** para condominios y edificios chilenos. Comparte origen
con TuMuniAquí —el motor de reportes ciudadanos para municipalidades— pero es
otro código, otra base de datos y otro ciclo de vida.

El costo de esa separación es real y conviene tenerlo escrito: **un arreglo en el
flujo de reportes hay que hacerlo dos veces**. Se asumió a cambio de que cada
producto pueda moverse sin pedirle permiso al otro, y de que un error acá no
pueda tocar a un municipio que está en producción.

Lo que se ganó de inmediato al separar, y que en un motor compartido no se podía
hacer: **sacar los mapas**. En el producto municipal son el corazón; acá no
sirven, y quitarlos dejó la app ~200 kB más liviana y el panel más directo.

## 2. El dominio en tres archivos

Todo lo que define el producto vive en tres archivos. Si hay que entender el
sistema, se empieza por acá.

| Archivo | Qué define |
|---|---|
| `src/utils/categorias.js` | **El catálogo.** 84 categorías en 9 grupos. Cada una declara UNA sola vez su etiqueta, su grupo, su gravedad de triage y su área responsable; los mapas que consume el resto de la app se derivan de ahí |
| `src/utils/unidades.js` | **Dónde ocurre.** Torres, unidades y espacios comunes |
| `src/utils/mantenciones.js` | **Qué exige la ley.** Las 14 obligaciones de la Ley 21.442 |

El catálogo se declara una sola vez a propósito. La alternativa —catálogo,
triage y derivación en archivos separados— obliga a acordarse de tocar los tres
al agregar una categoría, y eso se olvida.

## 3. La ubicación: por qué no hay mapa

Un condominio entero cabe dentro del margen de error del GPS de un celular. El
pin no distingue el piso 3 del piso 12 ni el estacionamiento 40 del 41. Lo que el
conserje necesita saber es la torre y el número, y eso el residente lo tiene en
la cabeza: no hay que deducirlo de un mapa.

La estructura se declara en el documento del condominio:

```js
{
  torres: [
    { nombre: 'Torre A', pisos: 12, unidades_por_piso: 4 },   // genera 101 … 1204
    { nombre: 'Casas',  unidades: ['Casa 1', 'Casa 7B'] },    // lista explícita
  ],
  espacios_comunes: ['Hall de acceso', 'Piscina', 'Ascensor Torre A', ...],
  instalaciones: { tiene_ascensores: true, tiene_gas_comun: true, tiene_piscina: true },
}
```

Las dos formas de declarar unidades conviven porque los condominios chilenos son
las dos cosas: torres con numeración regular, y conjuntos de casas donde la
numeración no sigue ninguna regla y hay que escribirla a mano.

La solicitud guarda `ubicacion: { tipo, torre, unidad, espacio_comun, etiqueta }`.
No hay coordenadas en ninguna parte del modelo.

## 4. Privacidad: la unidad no sale

En un municipio la ubicación de un reporte no identifica a nadie. En un
condominio **la unidad identifica al hogar**.

- Torre y número **nunca** se copian a `tickets_condominio`, que es de lectura
  pública.
- Solo el espacio común viaja, en `ubicacion_publica`, porque ahí no hay a quién
  identificar.
- Por lo mismo, la agrupación de duplicados —el ascensor detenido que reportan 40
  personas en 10 minutos— **solo opera en espacios comunes**. Dentro de una
  unidad no se agrupa nunca. Es una decisión, no un pendiente.
- `detalles_adicionales` tampoco es público: es texto libre y puede nombrar
  personas.

## 5. Cumplimiento Ley 21.442

El diferenciador del producto. `src/utils/mantenciones.js` + `/panel/cumplimiento`.

14 obligaciones con periodicidad, responsable, evidencia exigida y referencia
legal, filtradas por lo que el condominio declara tener en `instalaciones`.
Estados: **vencida / sin registro / por vencer / al día**, con aviso 60 días
antes — tiempo real para cotizar, aprobar en comité y agendar al proveedor.

**Cómo está construido:**

- Cada registro vive en `condominios/{id}/mantenciones/{obligacionId}` — el ID
  del documento **es** el id de la obligación, así que no se puede duplicar el
  registro de la misma obligación por accidente.
- Guarda el último cumplimiento más el **historial** de los anteriores, en la
  misma escritura: ante el comité no se pregunta "¿está al día?" sino "muéstrame
  los certificados de los últimos años".
- La **periodicidad es editable por condominio** y solo se guarda si de verdad se
  cambió. Si se escribiera el default del catálogo, corregirlo en el código
  dejaría de propagarse a los condominios que nunca lo tocaron.
- Un registro **sin documento adjunto** se marca en la tarjeta: se ve "al día"
  pero no prueba nada ante una fiscalización ni ante la aseguradora.
- **El formulario exige solo la fecha.** Si exigiera el PDF, el administrador que
  tiene el certificado en papel sobre el escritorio no carga nada, y el sistema
  termina con menos información que el Excel que vino a reemplazar.
- El encabezado del panel lleva el **contador de obligaciones sin respaldo
  vigente**: una certificación vencida es lo único de esta app con multa
  asociada, no puede depender de que alguien se acuerde de entrar a mirarla.

> **Límite que no se cruza:** las periodicidades son valores por defecto
> editables. El sistema lleva el calendario que el administrador configura y
> avisa antes del vencimiento. **No es asesoría legal** y no se vende como tal.
> Está escrito así en el código y en la pantalla, no solo en el contrato.

> ⚠️ **Requisito de configuración para adjuntar PDF:** el preset "unsigned" de
> Cloudinary tiene que permitir `resource_type: auto` (o raw). Si no está
> habilitado, Cloudinary rechaza el PDF y `subirDocumento()` devuelve su mensaje
> tal cual — a propósito, porque es el dato que hace falta para ir a arreglarlo.
> Las fotos funcionan sin tocar nada.

## 6. Roles y permisos

Tres roles, y la diferencia entre dos de ellos es el corazón del producto:

| Rol | Quién es | Solicitudes | Cumplimiento 21.442 | Gastos comunes |
|---|---|---|---|---|
| `ADMINISTRADOR` | El administrador | Todo | Lee y **registra** | Genera cobros, registra pagos, emite códigos |
| `COMITE` | El Comité de Administración | Su área | **Solo lee** | **Solo lee** los cobros; no ve los códigos |
| `CONSERJERIA` | Conserjes y maestro | Lo asignado | — | — |

El comité no registra a propósito. Su rol bajo la Ley 21.442 es fiscalizar al
administrador —puede reclamar contra él, y esa reclamación prescribe en dos
años—. Si pudiera registrar cumplimientos, el panel dejaría de servir como
control cruzado. La restricción está en `firestore.rules`, no solo en la
pantalla.

El residente **no tiene cuenta**. Reporta y consulta con su número de ticket.

## 7. Qué falta — en orden

### Antes del primer condominio real

1. **Puesta en marcha completa: `DESPLEGAR.md`.** Crear el proyecto de Firebase,
   encender Firestore/Auth/Hosting, copiar la configuración, crear la clave de
   servicio, cargar los secretos en GitHub, desplegar las reglas, sembrar el demo
   y crear el usuario administrador. Es todo clics en la consola: no se puede
   hacer desde una sesión de Claude.
2. **Habilitar PDF en el preset de Cloudinary** (ver §5).
3. **Verificar `condominioaqui.cl`** en NIC Chile y la marca en INAPI.

### Para que sea vendible

6. **WhatsApp.** El aviso al residente cuando entra su solicitud y cuando se
   resuelve es lo que hace que la gente vuelva a usarlo. La integración con la
   Cloud API oficial de Meta existe en el producto municipal y hay que portarla:
   es trabajo de verdad, no un copiar y pegar, porque las plantillas de Meta se
   aprueban por texto y las de allá nombran a una municipalidad.
7. **Aviso de obligación por vencer** a los 60 días, por WhatsApp o correo. Hoy
   el aviso existe en pantalla y hay que entrar a verlo; el valor completo es que
   llegue solo.
8. **Informe de cumplimiento en PDF** para la rendición mensual al comité. El
   panel ya muestra todo lo que lleva; falta el documento imprimible.

### Después

9. Libro de novedades digital de conserjería (turnos, entrega de turno,
   encomiendas).
10. Portal del copropietario: ver el estado de lo suyo y las actas, sin cuenta. **El
    estado de cuenta de gastos comunes ya está hecho (§11); faltan las actas.**
11. Votaciones y asambleas.
12. Landing comercial.

## 8. Publicación automática

`.github/workflows/desplegar-condominioaqui.yml`. Es gemelo del de TuMuniAquí
pero apunta a otro producto y a otro proyecto de Firebase; conviven en el mismo
repositorio sin pisarse porque cada uno filtra por carpeta:

| Evento | Qué pasa |
|---|---|
| PR que toca `condominioaqui/**` | Vista previa en URL temporal, comentada en el PR (7 días) |
| Merge a `main` | Publica el sitio real |
| Cambio en TuMuniAquí | Este workflow **no corre** |
| Cambio solo en un `.md` de esta carpeta | Tampoco corre |

Tres decisiones del workflow que conviene no deshacer:

- **Comprueba los 8 secretos `VITE_*` ANTES de compilar** y falla nombrando el
  que falta. Vite no falla cuando falta uno: lo reemplaza por `undefined` y
  compila igual, el sitio se publica, y `firebase.js` revienta con
  `auth/invalid-api-key` al cargar. Build verde, app muerta — ya pasó en el otro
  producto.
- **Los secretos llevan sufijo `_CONDOMINIO`.** Si se llamaran igual que los de
  TuMuniAquí, un workflow compilaría con la configuración del otro y publicaría
  una app que escribe en la base de datos equivocada.
- **En un PR, la falta de credencial o de secretos avisa y termina en VERDE; en
  `main`, falla.** Que el proyecto de Firebase todavía no exista no es un error
  del código, y un rojo que miente entrena a ignorar la CI. En `main` sí importa:
  ahí significa que el sitio no se publicó.

Las reglas de Firestore **no** se despliegan solas, a propósito: una regla mal
escrita abre la base entera, y eso no debe salir sin que alguien lo mire. Van a
mano con `npm run desplegar:reglas`.

## 9. Los índices de Firestore

`firestore.indexes.json` **no se puede copiar del producto municipal**, y eso ya
costó un susto: la copia inicial traía cinco índices sobre `incidencias`,
`tickets_publicos` y `municipio_id` — tres nombres que en este producto no
existen. Desplegarla habría creado cinco índices inútiles y **ninguno** de los
que las consultas necesitan, así que cada panel habría fallado con "The query
requires an index" en el primer uso.

Los cinco que están ahora salen de leer las consultas reales de `src/services/`:

| Colección | Campos | Para qué |
|---|---|---|
| `solicitudes` | `condominio_id` + `fecha_creacion ↓` | Panel completo y el informe por período (el rango de fechas va sobre el mismo campo que ordena, así que este índice lo cubre) |
| `solicitudes` | `condominio_id` + `estado` + `fecha_creacion ↓` | Panel filtrado por estado |
| `tickets_condominio` | `condominio_id` + `fecha_creacion ↓` | "Últimos reportes" del residente |
| `tickets_condominio` | `condominio_id` + `estado` + `fecha_creacion ↓` | Tickets activos |
| `tickets_condominio` | `condominio_id` + `estado` + `categoria` + `fecha_creacion ↓` | Detección de duplicados |

Y uno más, de gastos comunes (§11):

| Colección | Campos | Para qué |
|---|---|---|
| `gastos_comunes` | `condominio_id` + `estado` | "Pendientes de meses anteriores": cobros sin pagar de cualquier mes |

**Este índice probablemente no haga falta, y no se pudo comprobar.** Esa consulta es
una igualdad más un `in` sin `orderBy`, que Firestore sirve combinando índices de
campo único. Pero el emulador **no valida índices**, así que no hay forma de
verlo funcionar sin producción, y el costo de equivocarse es exactamente el de
arriba: un panel que falla al abrirse. Un índice de más cuesta nada; uno que
falta, una pantalla rota. Si se confirma que sobra, se puede quitar.

Las consultas de solo igualdades (`personal` por `condominio_id` + `area`,
`usuarios_condominio` por `condominio_id`) **no llevan índice compuesto**:
Firestore las resuelve con los índices automáticos de campo único. Es el mismo
criterio que sigue el producto municipal, que lleva meses en producción sin
índice para ese caso.

Si se agrega una consulta con dos filtros distintos y un `orderBy`, hay que
agregar su índice acá **antes** de publicarla: en producción el error aparece
recién cuando alguien abre esa pantalla.

## 10. Lo que no se ha verificado

`npm run build` queda verde, el dominio está probado (catálogo, triage,
derivación, plan de cumplimiento y modelo de unidades) y los índices salen de las
consultas reales — pero **nada de esto se ha visto funcionando en un navegador**.
El proyecto de Firebase existe (`condominioaqui-7be45`) y todavía no se le han
desplegado las reglas ni sembrado datos, así que la app no ha hablado con una
base de datos real ni una sola vez.

Lo que falta para conectarla está en `DESPLEGAR.md`, y necesita credenciales que
solo tiene el usuario.

## 11. Gastos comunes

`/panel/gastos-comunes` (administración y comité) y `/:condominioSlug/cuenta`
(residente). Plan de las tres funciones nuevas en `PLAN-FUNCIONES.md`.

### El problema: dinero de un hogar, y el residente no tiene cuenta

Quién debe cuánto es información sensible de una familia. Las reglas de Firestore
normalmente se apoyan en la identidad de quien pide, y aquí no hay identidad. Lo
que separa la deuda de una unidad de la del vecino **no puede ser el número de
departamento**: "1204" lo adivina cualquiera, y con él se leería el estado de
cuenta de cualquier unidad.

### La solución: una capacidad en la ruta

Cada unidad tiene un **código aleatorio de 12 símbolos** (alfabeto de 31, sin
0/O/1/I/L: ~59 bits) y ese código es parte de la ruta del documento:

```
cuentas_unidad/{codigo}               la unidad
gastos_comunes/{codigo}_{periodo}     un cobro (K7M2XQ9P4R3T_2026-11)
```

Una regla no puede mirar el filtro de una consulta ni recibir un secreto. Lo que
sí distingue es **leer un documento por su ruta** (`get`) de **recorrer una
colección** (`list`):

| Operación | Quién |
|---|---|
| `get` de la unidad o de un cobro | Quien conozca la ruta entera. Conocer el código **es** la llave |
| `list` de cualquiera de las dos | Solo el personal del mismo condominio. **Un residente jamás puede enumerar** |

Esa asimetría es todo el modelo. Si el residente pudiera listar, no necesitaría
adivinar nada. Por eso hay pruebas que intentan listar de todas las formas
imaginables —sin filtro, filtrando por su propio código, por `activa`, por
condominio— y exigen que todas fallen.

El residente consulta pidiendo los últimos 12 meses por id, uno por uno (13
lecturas). Una consulta no se puede: ver arriba.

### Pagos en línea: la cuenta de cada edificio

El cobro en línea usa Checkout Pro con el token **del propio edificio**, obtenido por OAuth (ver `bot/LEEME.md`).
Tres decisiones: (1) los tokens viven cifrados en `mp_conexiones`, una colección con `allow read, write: if false`
para todo cliente; (2) la notificación llega a `/api/pagos?evento=mp&cid={edificio}` y el servidor consulta el pago
con el token de ese edificio y exige que `collector_id` sea la cuenta conectada; (3) un `refunded` o `charged_back`
reabre el cobro, y `pagos_mp.estado = 'devuelto'` impide que una notificación vieja de "aprobado" lo vuelva a pagar.

### Lo que el residente puede escribir

Una sola cosa: **adjuntar un comprobante a un cobro pendiente de su unidad.**
Tres campos (`estado`, `comprobante_url`, `comprobante_fecha`), una vez, con la
fecha puesta por el servidor y la URL obligatoriamente de Cloudinary. No puede
cambiar el monto, marcarse pagado, ni pisar un comprobante que ya está en revisión.
Si la administración lo rechaza, el cobro vuelve a Pendiente (con el motivo a la
vista) y puede subir otro.

### Estados

Se guardan tres: `Pendiente`, `Comprobante enviado`, `Pagado`. **"Vencido" no se
guarda, se calcula** al mostrar (vencimiento anterior a hoy y no pagado): sin
Cloud Functions, nadie actualizaría un estado guardado al pasar el día, y se
quedaría mintiendo. Las reglas fijan las invariantes sobre el documento
**resultante**, sea quien sea el que escribe:

- Pendiente → sin comprobante
- Comprobante enviado → con comprobante de Cloudinary y su fecha
- Pagado → con la fecha en que se pagó

### Quién ve y quién escribe

| | Cobros | Unidades y códigos |
|---|---|---|
| `ADMINISTRADOR` | Lee y escribe | Lee, crea y activa/desactiva |
| `COMITE` | Solo lee (control cruzado) | **Nada**: los códigos son credenciales |
| `CONSERJERIA` | Nada | Nada |

Todo cambio del personal lleva `actualizado_por` y `actualizado_en`; las reglas lo
exigen. Un cobro **pagado no se borra**, y su monto no se corrige sin reabrirlo
antes (queda firmado). Una unidad **no se borra, se desactiva**: borrarla dejaría
cobros huérfanos y sin forma de revocar el acceso.

### Revocar un código

`activa: false` en la unidad corta de inmediato el acceso a la unidad y a todos
sus cobros. Generar los códigos faltantes después emite uno nuevo para esa unidad.

### Cargas masivas y el límite de 20 lecturas

Cada escritura de un lote hace lecturas de reglas, y Firestore corta un lote en
20. Medido contra el emulador: **18 cobros por lote** pasan y 19 no. El servicio
usa **15** (`TAMANO_LOTE_COBROS`) y las pruebas fijan el borde exacto: si las
reglas ganan una lectura, el aviso salta en `npm run probar:reglas` y no en
producción con un "permission denied" misterioso al generar los 144 cobros del
mes. Generar 144 cobros son 10 lotes; cada uno es atómico, la carga completa no,
y reintentar es seguro porque los ya creados se saltan.

### Límites aceptados

Escritos aquí para que nadie los descubra después:

- **Un código filtrado abre esa cuenta** hasta que se desactive. Es una
  contraseña: la pantalla de unidades lo dice, y el enlace sale de la barra de
  direcciones apenas se lee.
- **Cambiar un código no traslada la deuda.** Los cobros viejos quedan bajo el
  código anterior; la administración los sigue viendo, el residente con código
  nuevo no. Falta una acción "migrar pendientes".
- **Adivinar códigos no tiene límite de intentos**: Firestore no limita lecturas
  por cliente. 59 bits lo hacen impracticable, pero la defensa de fondo es
  Firebase App Check, que no está configurado (el mismo límite de §28 en TuMuniAquí).
- **Los comprobantes son públicos por URL.** El preset de Cloudinary es
  "unsigned", igual que las fotos. La URL no contiene el código de la unidad (la
  carpeta lleva condominio y mes), pero un comprobante puede mostrar datos
  bancarios. Cerrarlo del todo exige subidas firmadas, es decir, un backend.
- **Un cobro por unidad y mes.** Multas, intereses por mora y gastos
  extraordinarios no son cobros separados todavía.
- **El estado de cuenta del residente conoce los últimos 12 meses** y "ver meses
  anteriores" retrocede de a 12. Mientras no haya cargado todo, dice "al día en los
  últimos 12 meses" y no "al día". La administración ve toda la morosidad.
- **La conciliación bancaria es manual, por cartola CSV** (pestaña "Conciliar", solo
  ADMINISTRADOR; `utils/conciliacion.js`, `PanelConciliacion.jsx`). No hay conexión con
  el banco. Solo cuenta abonos; un cobro se propone si el monto calza exacto, y viene
  preseleccionado solo si además la glosa nombra la unidad (torre + número, o el código).
  Un abono que nombra una unidad con otro monto (pago parcial o doble) se informa y
  **no** se marca. Marcar pagado reutiliza `marcarPagado` con la fecha del abono: no hay
  campo nuevo en el cobro ni cambio en `firestore.rules`. Subir de nuevo la misma
  cartola es seguro: el abono se reconoce porque ya hay un cobro Pagado con esa fecha y
  monto. Límite: dos abonos idénticos el mismo día, uno ya aplicado y otro nuevo, son
  indistinguibles sin un campo de origen.

### Cómo se verificó

| Qué | Cómo | Resultado |
|---|---|---|
| Lógica pura (períodos, montos, código, planilla) | `npm run probar:logica` | 31 pruebas |
| Reglas | `npm run probar:reglas` contra el emulador | 98 pruebas |
| Que las pruebas de reglas muerdan | **Mutación**: se rompió una defensa a la vez, 27 veces | Las 27 detectadas |
| Flujo completo | Navegador real contra los emuladores: residente en celular, administrador, comité, conserjería | 17 de 17 pasos, sin errores de consola |

La prueba de mutación importa más de lo que parece: las pruebas de reglas
"negativas" (no puede X) pasan también con unas reglas que no dejan hacer
nada, así que cada una tiene su gemela positiva, y la mutación comprueba que ninguna
defensa quedó sin una prueba que falle cuando se la quita.

**No se verificó:** nada contra el proyecto de Firebase real (las reglas y el
índice nuevo hay que publicarlos), ni la subida a Cloudinary (en la prueba de
navegador esa llamada se interceptó, porque desde ahí no hay red externa), ni el
preset de Cloudinary con PDF.

## 12. Asistente de reglamento y Ley 21.442

Ruta del residente: `/:condominioSlug/reglamento` (sin login). Carga del administrador: `/panel/reglamento`.

### La decisión que define todo: no hay IA generativa

Un asistente que cita artículos puede equivocarse de una forma grave: **inventar una cita**
("Artículo 23 prohíbe…" cuando no existe o dice otra cosa). Un residente que la repite a su
vecino tiene un respaldo falso. Por eso el asistente **busca, no redacta**: devuelve el texto
del artículo copiado tal cual, con su número, o dice "no encontré nada". Puede fallar por
omisión; no puede fallar por invención.

Esa propiedad se comprueba, no se supone: `verificarArticulos()` exige que cada artículo sea
un fragmento literal del texto de origen. La usan las pruebas (cada resultado de 16 preguntas
reales), la vista previa del administrador (bloquea guardar si falla) y el importador de la ley.

### Cómo funciona

- `utils/reglamento.js` (sin imports, probado con Node): parte el texto en artículos
  (`Artículo 12°.-`, `Art. 12`, `ARTÍCULO DUODÉCIMO`, `Artículo 12 bis`, transitorios), agrega
  la sección (Título/Párrafo) y busca con BM25 sobre raíces de palabras, más un diccionario de
  sinónimos del dominio (perro → mascota, multa → sanción…) con tope de peso para que un
  artículo que acumula términos vecinos no le gane a uno que contiene lo preguntado.
- Un encabezado exige separador tras el número (`.-`, `:`, `°`, fin de línea): así
  "Artículo 12 establece que…" al inicio de una línea queda dentro del artículo anterior.
- La vista previa del administrador muestra advertencias cuando la numeración se salta o
  retrocede, que casi siempre significa un encabezado no reconocido.
- Umbral de relevancia: bajo él no hay respuesta (callar es mejor que mostrar algo que no tiene que ver).

### Dónde vive cada texto

| Texto | Dónde | Lecturas de Firestore |
|---|---|---|
| Reglamento del condominio | `condominios/{id}/documentos/reglamento` — **un documento** con todos los artículos | 1 por visita |
| Ley 21.442 | `public/ley-21442.json`, archivo estático del sitio | 0 |

Un documento y no uno por artículo: un reglamento de 100 artículos pesa ~150 kB y cabe en el
límite de 1 MB; uno por artículo serían cientos de lecturas por consulta.

### Reglas

`condominios/{id}/documentos/{docId}`:

- **get**: el personal del condominio, o cualquiera **si `publico == true`**. El residente no
  tiene cuenta, así que esa es la única forma de que lo lea. Nace **privado**; el administrador
  decide, y la pantalla le explica que el reglamento se inscribe en el Conservador pero que
  puede preferir mantenerlo interno. Privado e inexistente dan el mismo `permission-denied`.
- **list**: nadie.
- **create / update / delete**: solo `ADMINISTRADOR` del condominio y solo el id `reglamento`.
  `version` sube de a uno, así que dos administradores no se pisan sin enterarse. Fecha y autor
  los pone el servidor.
- Las reglas no pueden recorrer la lista de artículos: validan la forma y el tope (400), y la
  integridad de cada artículo la verifica la pantalla de carga. Es una defensa de aplicación,
  no de reglas, y está dicho así a propósito.

**No se registran las preguntas.** Un residente puede escribir "mi vecino del 502 tiene un
perro que ladra": dato personal de un tercero. La búsqueda ocurre en el teléfono y no sale de él.
(El diseño original contemplaba contar temas sin respuesta; se descartó por no necesitar
una colección nueva ni reglas de escritura abiertas al público.)

### La ley no se escribe de memoria

`scripts/importar-ley-21442.mjs` baja el texto de la BCN (LeyChile, `idNorma 1174663`), lo parte
con el mismo motor, verifica que cada artículo es literal y guarda fecha de consulta y huella
SHA-256. **Se niega a escribir** si hay menos de 20 artículos, si un artículo no es literal o si
el texto no parece la ley. Mientras `public/ley-21442.json` diga `cargada: false`, el asistente
avisa "la Ley 21.442 aún no está cargada" y no responde sobre ella.

Las sesiones de Claude no alcanzan los dominios de la BCN (proxy 401), así que se corre desde
GitHub: Actions → **Importar Ley 21.442** → deja la rama `importar/ley-21442` para revisar el
diff antes de fusionar. Ver `DESPLEGAR.md`.

### Cómo se verificó

| Qué | Cómo | Resultado |
|---|---|---|
| Partir, buscar, citar, importar | `npm run probar:logica` | 46 pruebas nuevas (77 en total) |
| Reglas | `npm run probar:reglas` | 23 nuevas (121 en total) |
| Que las reglas muerdan | Mutación: 19 defensas rotas de a una | 18 detectadas; 1 equivalente (`hasAll` es redundante porque cada campo se lee en otra condición) |
| Navegador real contra emuladores | Admin carga y publica, residente busca, cita textual comparada palabra por palabra | Todos los pasos, sin errores de consola |

La mutación encontró un hueco en las **pruebas**: los intentos de comité/conserjería/otro
administrador llevaban una firma falsa, así que fallaban por la firma y no por el permiso.
Corregido: cada intento negativo es perfecto salvo por el rol.

**Primera importación real (10-dic-2026).** El workflow bajó la ley de la BCN (el formato XML se
parseó bien) y la revisión humana atrapó dos defectos antes de fusionar: (1) el texto viene cortado
a ~60 columnas y una referencia ("…conforme al\nartículo 44") quedaba al inicio de una línea y se
tomaba por un encabezado, partiendo artículos y rompiendo la numeración; (2) el Artículo 15 trae una
imagen incrustada en base64 que inflaba el artículo a 328 mil caracteres. Corregido: el encabezado
exige mayúscula inicial, las líneas base64 se quitan (con advertencia) y el importador se niega si un
artículo pasa de 40.000 caracteres. Con los datos reales reconstruidos salen los artículos 1 a 102 en
orden (más el 43 bis) y ninguno pasa de 7.000 caracteres.

**No se verificó:** la calidad del texto importado artículo por artículo (hay que compararlo con la BCN), la calidad del buscador con un
reglamento real largo, ni nada contra el proyecto de Firebase de producción.

**Límites conocidos:** el buscador no entiende negaciones ni contexto ("¿puedo NO pagar…?"
encuentra lo mismo que sin el NO); sinónimos fuera del diccionario no se encuentran; solo
acepta texto pegado o `.txt` (un PDF hay que copiarlo).

## 13. "Ver por dentro": recorrido demo en memoria

Ruta: `/ver-por-dentro` (`/demo` ya es el slug del condominio de demostración). Enlace en la
página de inicio.

**Cero Firebase.** Los datos (24 unidades, 3 meses de cobros) se generan en memoria
(`data/demoDatos.js`, determinista) y cada acción —subir comprobante, aprobar, rechazar— es un
`useState`. Mostrarlo a cien personas no gasta ni una lectura de la cuota de producción, y nada
queda guardado. Reiniciar o recargar vuelve al comienzo.

Esto **reemplaza** el diseño original (un proyecto de Firebase aparte para el demo): el
recorrido en memoria no necesita proyecto, credenciales, reglas ni sembrado, y no puede fallar
por cuota. El costo: no demuestra el sistema real conectado, solo su comportamiento.

- Reutiliza los componentes de presentación reales (`FilaCobro`, `TarjetaCobro`,
  `ResumenGastos`, `BuscadorReglamento`), de modo que lo que se ve es lo que se vende. El
  detalle del cobro tiene versión propia (`DetalleCobroDemo`) porque el real importa servicios.
- Recorrido de 8 pasos que cambian de vista solos y esperan que se haga la acción: el residente
  paga en línea (simulado) o sube un comprobante → la administración lo aprueba → el residente
  reporta un problema → la administración lo asigna y lo resuelve → el residente ve el aviso de
  WhatsApp → se registra la obligación vencida de la Ley 21.442 → el reglamento cita el artículo
  exacto. "Explorar por mi cuenta" lo desactiva.
- Reportes y Ley 21.442 de la demo salen de `crearReportesDemo` y `crearRegistrosMantencionDemo`
  (en `data/demoDatos.js`), relativos a hoy: el semáforo muestra siempre sus cuatro estados (hay
  una prueba que lo recorre día por día). El reglamento es ficticio (`data/reglamentoDemo.js`).
- Nada aparece "Vencido" en la demo, sea cual sea el día en que se abra: el cobro del mes vence siempre una semana después de hoy, y el residente de muestra no arrastra deuda. Hay siempre algunos comprobantes por revisar para que el panel de administración no se vea vacío. Una prueba recorre los 366 días de un año para garantizarlo.
- Botón final "Quiero esto en mi condominio": abre el WhatsApp de ventas de `utils/contacto.js`.

**Verificado en navegador real:** recorrido completo en celular (390 px) y escritorio, y
**0 peticiones a Firestore o Auth durante todo el recorrido** (se interceptó la red).
Encontró y se corrigió un desborde horizontal de la barra de pestañas en celular.

**Límite:** `AuthProvider` envuelve toda la app, así que un administrador con sesión abierta
que visite la demo hace su lectura habitual de perfil (1 documento). Un visitante sin sesión, ninguna.

## 14. WhatsApp: Vercel, sin Blaze

Detalle operativo y variables en `bot/LEEME.md`. Esto es el porqué.

**Por qué no el bot de Render.** Era un proceso encendido las 24 horas escuchando Firestore, con un
auto-ping cada 10 minutos, atado a TuMuniAquí (otra colección, otro proyecto de Firebase, plantillas
de "Municipalidad de Licantén"). Su suspensión del 11-sep dejó a un cliente real sin avisos.

**Por qué no Cloud Functions.** Se construyó así primero (PR #35) y funciona, pero exige el plan
Blaze. La decisión es mantener Firebase 100 % en Spark; el bot son funciones serverless de Vercel.

**El costo de Spark: no hay disparadores de Firestore.** Nadie se entera solo de que se creó un
reporte. Dos mecanismos lo reemplazan:
1. La app llama `POST /api/notificar` tras cada escritura relevante (sin esperar la respuesta; un
   aviso fallido nunca rompe la operación).
2. `/api/barrido` recorre los últimos documentos y manda lo que el libro no tenga. Es la red de
   seguridad de las llamadas perdidas (pestaña cerrada, sin señal, función caída).

**`/api/notificar` es un endpoint abierto a internet, y se diseñó para ello.** Solo acepta un tipo
y un ID, jamás un teléfono ni un texto; todo se lee de Firestore. Los avisos del personal exigen ID
token de Firebase + perfil del mismo condominio, los de cobranza rol ADMINISTRADOR, y el estado que
afirma el navegador se contrasta con el documento. El único aviso sin sesión (`reporte_creado`) es
idempotente por el libro. Límite que no se puede cerrar: quien reporta puede escribir cualquier
teléfono, y ese número recibirá "recibimos tu reporte"; lo acotan el cooldown de las reglas y el
tope por IP.

**El libro.** Cada aviso se RESERVA en `avisos_whatsapp/{clave}` dentro de una transacción antes de
enviarse: idempotencia (la llamada de la app y el barrido pueden coincidir), reintentos acotados a
4 y observabilidad (`/salud` lee el libro). Es lo que permite tener dos vías sin duplicar mensajes.

**Qué cambia por ser serverless.** El gasto de IA se escribe y se ESPERA en cada llamada (lo no
esperado se congela al responder); deduplicación, ritmo y memoria de conversación viven en
Firestore (dos mensajes seguidos pueden caer en instancias distintas). La firma de Meta se calcula
sobre el cuerpo CRUDO: el adaptador lo lee del stream sin tocar `req.body`.

**Se decidió NO hacer.** El aviso de cobro no lleva el código de la unidad (es la credencial). No se
usa un `rewrite` de Firebase Hosting hacia el bot: la app habla con Vercel directo (`VITE_URL_BOT`).

**Cambios de reglas** (`firestore.rules`): `cuentas_unidad.contacto_whatsapp` opcional con formato
`+569XXXXXXXX`; `avisos_whatsapp` legible por el administrador de su condominio y no escribible
desde un navegador; `webhook_vistos`, `limites`, `conversaciones_whatsapp` y `configuracion` sin
`match` (cerradas; solo las usa el servidor).

### Cómo se verificó

| Qué | Cómo | Resultado |
|---|---|---|
| Lógica y flujos | `npm run probar:bot`, emulador de Firestore | 143 pruebas |
| Cableado completo | `npm run probar:bot:e2e`: los `api/*.js` reales por HTTP, emuladores de Firestore y Auth (ID tokens reales), Meta falso | 11 de 11 pasos |
| Armado de peticiones de la app | `pruebas/notificar.utils.test.mjs` | 7 pruebas |
| Reglas | `npm run probar:reglas` | ver RETOMAR-AQUI |

**No se verificó:** el entorno real de Vercel (cuerpo crudo, reescrituras, cron), Meta real,
Firebase de producción, ni la respuesta real de Claude (las pruebas usan un cliente falso: `strict:
true` y el modelo por defecto no se han ejercitado).

## 15. Varios edificios por administrador

Un administrador de condominios maneja entre 5 y 15 comunidades. Hasta ahora un perfil
(`usuarios_condominio/{uid}`) tenía UN `condominio_id`, así que habría necesitado una cuenta por edificio.

**El modelo.** El perfil gana un campo opcional `condominios_ids` (lista de edificios, que incluye su
`condominio_id`). Sin ese campo todo funciona como antes: Comité, Conserjería y los administradores
anteriores no cambian. El rol sigue siendo del perfil: un administrador lo es en todos sus edificios.

**Una sola función decide pertenencia.** `esDelMismoCondominio()` de `firestore.rules` ahora pregunta
"¿este edificio está en `condominiosDelUsuario()`?". Las demás reglas ya pasaban por ella; las cuatro
que comparaban directo contra `perfilUsuario().condominio_id` (crear usuario, personal, unidad y cobro)
se cambiaron para usarla. Lo mismo hace el servidor: `bot/src/acceso.js` espeja la función, y
`/api/notificar` la usa en vez de comparar con el edificio de origen.

**La lista es la llave, así que ningún navegador la escribe.** Si un cliente pudiera tocar
`condominios_ids`, un administrador podría darse la comunidad de otro cliente, o crear un Comité con
esa lista, iniciar sesión con la clave que él puso y leerla. Por eso:
- crear un perfil exige `hasOnly([...campos conocidos])` (sin `condominios_ids`);
- editar un perfil solo admite `nombre`, `area` y `telefono` (antes admitía cualquier campo, incluidos
  `rol` y `condominio_id`);
- `condominios` sigue sin escritura desde un cliente.

**Alta de un edificio: `POST /api/condominios`** (`bot/src/condominios.js`). Verifica el token de
Firebase, exige rol ADMINISTRADOR, valida y arma el documento (no copia campos que no conoce) y, en
UNA transacción, crea `condominios/{id}` (falla si ya existe: nunca pisa) y agrega el id a la lista del
perfil. Topes: 30 edificios por administrador, 10 altas por hora por administrador, 30 llamadas por
hora por IP, 3.000 unidades por edificio. El script `npm run alta` hace lo mismo por consola y ahora
suma el edificio a un administrador que ya tenía otros.

**La app.** `AuthContext` expone `perfil.condominio_id` = el edificio ACTIVO (se recuerda en
localStorage solo como preferencia y se descarta si ya no es suyo), así que todas las pantallas
existentes trabajan sobre el edificio elegido sin cambios. `RutaProtegida` remonta la pantalla al
cambiar de edificio (nada del anterior queda en memoria). `SelectorCondominio` va en la cabecera de las
4 pantallas del administrador, con "Agregar edificio" (`ModalNuevoEdificio`).

### Cómo se verificó

| Qué | Cómo | Resultado |
|---|---|---|
| Reglas | `npm run probar:reglas` (`pruebas/multi-edificio.test.mjs`) | 22 nuevas, 160 en total |
| Que las reglas muerdan | 4 mutaciones (sin `hasOnly`, update sin límite, ignorar la lista, pertenencia siempre cierta) | 4 de 4 detectadas |
| Servidor | `npm run probar:bot` (`condominios.test.js`, 4 casos nuevos en `notificar.test.js`) | 174 pruebas |
| Que el servidor muerda | 5 mutaciones (acceso, notificar, rol, pisar edificio, lista) | 5 de 5 detectadas |
| Interfaz | `npm run probar:ui`: emuladores con las reglas reales + endpoint real + navegador | 9 de 9 pasos |

La prueba de interfaz encontró un error real que las demás no veían: tras crear un edificio, la app
validaba el cambio contra la lista vieja y no pasaba al nuevo.

**Límites.** El rol es global del perfil (no hay "administrador del edificio A y solo Comité del B").
Comité y Conserjería siguen con un edificio. No hay vista consolidada de los N edificios (cada uno se
mira por separado). El alta requiere `VITE_URL_BOT`; sin él, el botón no aparece. Cambiar de edificio
no verifica que el edificio siga existiendo hasta que carga su documento.

## 16. Carga masiva de teléfonos de las unidades

Los avisos de cobranza salen solo si la unidad tiene `cuentas_unidad/{código}.contacto_whatsapp`, y hasta
ahora no había ninguna pantalla para cargarlo (la regla de Firestore lo permitía, la app no lo usaba).

**Qué se carga: solo el teléfono.** Ni nombres ni RUT: Edificia no guarda datos personales que no necesite.
Cada unidad tiene UN contacto.

**Flujo** (`PanelUnidades` → "Cargar teléfonos", `ModalCargaResidentes`):
1. *Descargar planilla*: CSV con todas las unidades con código activo (Torre, Unidad, Teléfono) y el
   teléfono actual. El teléfono va en formato nacional ("9 1234 5678") a propósito: con "+" delante,
   `armarCsv` lo protege con un apóstrofe contra fórmulas y Excel lo mostraría.
2. Se completa en Excel y se sube (o se pega). Se acepta `;` (Excel en español), `,` y tabulación; UTF-8
   con o sin BOM, y windows-1252 (el "CSV" de Excel en Windows) para no romper tildes ni la ñ.
3. *Revisión*: nada se escribe todavía. Muestra nuevos / cambian / sin cambios / con error (con la línea
   del archivo y el motivo), avisos, y ejemplos de lo que se guardará.
4. Exige confirmar que los residentes aceptaron recibir avisos por WhatsApp (el consentimiento es de quien
   sube la lista; **no se guarda registro de esa confirmación**: habría que cambiar las reglas).
5. Guarda por lotes de 400, atómicos; si falla uno, el error dice cuántos quedaron y repetir es seguro.

**Reglas de interpretación** (`src/utils/cargaResidentes.js`, lógica pura): la unidad se busca por
torre + unidad sin tildes ni mayúsculas ("A" = "Torre A", "Depto 101" = "101"), o por una columna
"etiqueta". Una fila que no calza con UNA sola unidad con código activo es un error de esa fila: nunca se
adivina (una unidad que está en dos torres sin indicar la torre es error). La misma unidad con dos
teléfonos distintos deja ambas filas en error. Un teléfono se acepta si es un celular chileno
(9 dígitos que empiezan con 9, con o sin 56). Dos números en una celda es error. "borrar" limpia el
teléfono. Un mismo teléfono en más de 5 unidades da un aviso (suele ser una columna corrida).

**Sin cambios de reglas**: `firestore.rules` ya admitía `contacto_whatsapp` en el `update` de una unidad,
con formato `+569XXXXXXXX` o vacío. No hay que republicarlas. `pruebas/carga-residentes.test.mjs` fija que
un lote de 400 actualizaciones pasa el tope de accesos de las reglas y que un lote con una sola unidad ajena
falla entero.

### Cómo se verificó

| Qué | Cómo | Resultado |
|---|---|---|
| Lógica de la carga | `pruebas/carga-residentes.utils.test.mjs` | 26 pruebas |
| Que las pruebas muerdan | 5 mutaciones (apóstrofe, unidad ambigua, unidades desactivadas, teléfonos en conflicto, validación del número) | 5 de 5 detectadas |
| Reglas | `pruebas/carga-residentes.test.mjs` (lote de 400, atomicidad, roles, otros campos) | 6 pruebas |
| Interfaz | `npm run probar:ui`: crea los códigos, descarga la planilla, la completa y la sube guardada en ANSI | 14 de 14 pasos (5 de carga) |

**Límites.** Una fila por unidad: dos teléfonos para un mismo hogar no se pueden cargar. Solo CSV/texto pegado
(no `.xlsx`: leerlo exigiría una librería con avisos de seguridad conocidos). No crea unidades que no estén
en la estructura del edificio. No importa nombres, así que "mis reportes" por teléfono sigue funcionando solo
con lo que el residente escribió al reportar.

