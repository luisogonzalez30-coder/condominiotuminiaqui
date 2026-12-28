# Bot de WhatsApp de CondominioAquí (Vercel, Firebase en plan Spark)

Reemplaza al bot de Render (`whatsapp-api-oficial/`, de TuMuniAquí). **Firebase sigue en el plan
gratuito Spark**: nada de esto usa Cloud Functions, Secret Manager ni Eventarc (todo eso exige
Blaze). El bot son funciones serverless de Vercel que hablan con Firestore por el Admin SDK.

La diferencia de fondo con la versión en Cloud Functions: **Spark no tiene disparadores de
Firestore**, así que nadie se entera solo de que se creó un reporte. Ahora la app avisa
(`POST /api/notificar`) después de cada escritura, y un barrido (`/api/barrido`) recupera lo que esa
llamada haya perdido.

| Ruta pública | Archivo | Qué hace |
|---|---|---|
| `/api/webhook` (también `/webhook`) | `api/webhook.js` | Meta: el residente escribe y recibe estado por ticket, "mis reportes", IA o menú de botones |
| `/api/notificar` | `api/notificar.js` | La app lo llama tras crear/resolver un reporte, emitir cobros, revisar un comprobante |
| `/api/barrido` | `api/barrido.js` | Red de seguridad: recorre lo reciente y manda lo que faltó. Requiere `CRON_SECRET` |
| `/api/condominios` | `api/condominios.js` | Un administrador da de alta un edificio y se lo agrega a su lista (`condominios_ids`). Requiere ID token y rol ADMINISTRADOR. No usa WhatsApp |
| `/api/ia` (`/ia/estado`, `/ia/clasificar`, `/ia/duplicado`, `/ia/resumen`) | `api/ia.js` | IA para el formulario de la app |
| `/api/comunidad` | `api/comunidad.js` | El residente, con el código de su unidad: autorizar, listar y anular visitas para conserjería, ver sus encomiendas, ver las asambleas y votar. La visita guarda la huella del código, nunca el código; el voto queda a nombre de la unidad (etiqueta), como en la sala |
| `/api/salud` (también `/salud`) | `api/salud.js` | Estado de los envíos, calculado desde el libro. 503 si algo anda mal |

## Cómo está armado

```
api/*.js            una línea cada uno: require('../src/app').servir('<nombre>')
src/app.js          arma las dependencias (1.ª invocación) y entrega el manejador de cada ruta
src/config.js       variables de entorno, con sus valores por defecto y cuáles son obligatorias
src/firebase.js     Admin SDK desde FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI (JSON o base64)
src/http.js         adaptador Node req/res ↔ { codigo, cuerpo, cabeceras } (cuerpo CRUDO para la firma)
src/avisos.js       DECISIONES puras (¿se avisa?) + una sola función de ENTREGA para los 5 avisos
src/notificar.js    /api/notificar: autenticación, pertenencia al condominio, estado real del documento
src/acceso.js       qué edificios tiene un perfil (espejo de las reglas de Firestore)
src/condominios.js  /api/condominios: validación y alta transaccional de un edificio
src/barrido.js      /api/barrido: ventana de tiempo, reusa el libro para no duplicar
src/libro.js        avisos_whatsapp/{clave}: idempotencia, reintentos acotados y observabilidad
src/limites.js      deduplicación de webhooks y topes de ritmo, en Firestore
src/webhook.js      firma de Meta, ticket → "mis reportes" → IA → menú de botones
src/ia.js           Claude: clasificar, duplicados, resumen, conversación. Gasto mensual en Firestore
src/conserje.js     conserje IA: quién escribe (unidad registrada), saldo, búsqueda en reglamento y Ley 21.442
src/acciones.js     trámites del conserje: propone, el vecino confirma con un botón, recién ahí se ejecuta
src/citas.js        verificación de la respuesta de la IA: citas literales y montos que salieron de una herramienta
src/reglamento-motor.js  COPIA GENERADA del buscador de la web (node scripts/generar-reglamento-bot.mjs)
src/rutas-ia.js     CORS, tope por IP, tope de tamaño de foto
catalogo.json       COPIA GENERADA del catálogo de la app (node scripts/generar-catalogo-bot.mjs)
```

## Conserje IA (qué contesta el bot cuando el vecino escribe libre)

El vecino escribe "¿cuánto debo?" o "¿puedo tener perro?" y la IA contesta usando herramientas:

| Herramienta | Qué entrega | De dónde |
|---|---|---|
| `mi_unidad` | A qué unidad está registrado el número | `cuentas_unidad.contacto_whatsapp` |
| `mi_saldo` | Total por pagar, lo vencido y cada cobro abierto | `gastos_comunes` de esa unidad, calculado en `conserje.js` |
| `buscar_reglamento` | Los artículos que responden la pregunta, con referencia `[[R1]]` | Reglamento publicado del edificio y `ley-21442.json` del sitio |
| `buscar_ticket`, `mis_reportes`, `enlaces` | Lo de antes | |

**Quién es el vecino.** Un número ve el saldo de una unidad solo si la administración lo registró en esa
unidad (campo WhatsApp de la unidad en Gastos comunes). El número lo garantiza Meta (webhook firmado):
no se pide RUT ni el código de la unidad por chat, y el código nunca se escribe en el chat. Una unidad
desactivada deja de responder al instante.

**Citas verificadas.** La IA no escribe el texto de un artículo: escribe `[[R1]]` y el código lo
reemplaza por el texto literal guardado (el mismo que muestra la web, verificado al cargarlo). Antes de
mandar, `citas.js` revisa que (1) cada referencia exista, (2) todo "artículo N" nombrado sea uno que el
buscador devolvió y (3) todo monto en pesos haya salido de una herramienta. Si algo no cuadra, se descarta
la respuesta y se manda lo que dijeron las herramientas, tal cual. Un reglamento marcado como privado no
se lee (tampoco se ve en la web); entonces se contesta solo con la Ley 21.442.

**Trámites con confirmación.** El conserje también hace cosas por el vecino registrado:

| Trámite | Herramientas | Qué ejecuta al confirmar |
|---|---|---|
| Reporte | `preparar_reporte` | Solicitud + ticket público, igual que la web (la unidad no va al ticket público). Tope 3 al día por número |
| Link de pago | `preparar_link_pago` | Preferencia de Mercado Pago por el monto de Firestore (solo con MP configurado y `pagos_en_linea` en el edificio) |
| Reserva | `espacios_reservables`, `disponibilidad`, `preparar_reserva` | La misma reserva de `/api/reservas` |
| Cancelar reserva | `mis_reservas`, `preparar_cancelacion_reserva` | La misma cancelación de `/api/reservas` |

Las `preparar_*` no ejecutan: guardan la propuesta en `acciones_whatsapp/{id}` (vence en 15 min) y el bot
manda el resumen —escrito por el código, no por la IA— con botones **Confirmar / Cancelar**. Solo el toque
de Confirmar, desde el mismo número, ejecuta, y una sola vez. Una propuesta nueva anula la anterior. Si la
IA escribe "listo" o "ya quedó" antes del botón, ese texto se reemplaza.

**Costo.** Cada mensaje libre es una conversación con Claude (Haiku por defecto) y suma al tope
`IA_TOPE_USD_MES`. Con la IA apagada o sin saldo, el vecino recibe el menú de botones, como antes.

## Seguridad de `/api/notificar`

- **Nunca acepta un teléfono ni un texto del navegador**: solo un tipo y un ID. El teléfono y los
  datos se leen de Firestore. Un navegador manipulado no puede usarlo para escribirle a un número cualquiera.
- `reporte_creado` es el único aviso sin sesión (el residente no tiene cuenta). Reenviarlo es
  inocuo: el libro lo deja pasar una sola vez.
- `reporte_resuelto`, `cobros_emitidos`, `comprobante_revisado` exigen un **ID token de Firebase**
  y un perfil en `usuarios_condominio` del **mismo condominio**; los dos de cobranza, además, rol
  `ADMINISTRADOR`. El estado que afirma el navegador se contrasta con el documento (un reporte no
  resuelto, 409).
- Tope por IP (30/min) y máximo 50 cobros por llamada.
- **Teléfonos ajenos:** cualquiera puede escribir un teléfono en el formulario de reporte. Se acota con
  (1) un tope de avisos por número (3/día) y por condominio (150/día) en `avisos.js`, y (2) App Check
  (reCAPTCHA v3) en el cliente: poner `VITE_RECAPTCHA_SITE_KEY` y luego **Aplicar** App Check a Firestore
  en la consola de Firebase. Sin ese último paso, App Check no bloquea nada.

## El barrido

`/api/barrido` (Bearer `CRON_SECRET`; sin secreto configurado responde 503) revisa los últimos
N horas (24 por defecto, `?horas=` entre 1 y 48) de reportes y cobros, y manda lo que el libro no
tenga. Dos formas de dispararlo:

- **Vercel Cron**, diario (`vercel.json`, 13:17 UTC = 10:17 en Santiago en verano). El plan Hobby solo permite una vez al día. Los recordatorios de vencimiento solo salen entre las 9 y las 21 h de Santiago.
- **GitHub Actions**, cada hora con ventana de 3 h (`.github/workflows/barrido-whatsapp.yml`):
  secretos `CRON_SECRET` y variable `BOT_URL` en GitHub. Si faltan, el workflow termina en verde.

Cuota de Spark: 50.000 lecturas/día. Un barrido horario con ventana de 3 h lee unos cientos de
documentos en un condominio chico; vigilar `Uso` en la consola de Firebase si crece.

Caso borde conocido: si se corrige (`corregirCobro`) un cobro pendiente que fue rechazado, el
barrido puede reenviar una vez el aviso de rechazo.

## Variables de entorno (Vercel → Settings → Environment Variables)

| Variable | Obligatoria | Nota |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI` | Sí | JSON de la cuenta de servicio (o en base64) |
| `WHATSAPP_TOKEN` | Sí | Token permanente de la API de WhatsApp |
| `WHATSAPP_PHONE_NUMBER_ID` | Sí | ID del número en Meta |
| `WHATSAPP_APP_SECRET` | Sí | Para validar la firma del webhook |
| `WHATSAPP_VERIFY_TOKEN` | Sí | Cualquier texto largo; el mismo en Meta |
| `ANTHROPIC_API_KEY` | Sí* | *Valor `apagada` si no quieres IA |
| `CRON_SECRET` | Sí | Protege `/api/barrido` (Vercel lo manda solo al cron) |
| `IA_TOPE_USD_MES` | No | 10 por defecto; 0 = sin tope |
| `IA_MODELO`, `IA_MAX_TURNOS` | No | `claude-haiku-5-5`, 6 |
| `URL_BASE` | No | Sitio de la app (para los enlaces de los avisos) |
| `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_LANG` | No | `v23.0` (confirma la vigente en Meta), `es_CL` |
| `AVISO_CREACION_MAX_HORAS` | No | 24 |
| `ORIGENES_EXTRA` | No | Orígenes CORS adicionales, separados por coma |
| `AVISOS_MAX_POR_NUMERO_DIA` | No | 3. Tope de avisos "recibimos tu reporte" por teléfono cada 24 h (0 = sin tope) |
| `AVISOS_MAX_POR_CONDOMINIO_DIA` | No | 150. Mismo aviso, por condominio cada 24 h (0 = sin tope) |
| `AVISOS_RECORDATORIOS` | No | `on` enciende los recordatorios de vencimiento. **Solo después** de que Meta apruebe `ca_cobro_por_vencer` y `ca_cobro_vencido` |
| `AVISOS_ENCOMIENDAS` | No | `on` enciende el aviso de encomienda recibida. **Solo después** de que Meta apruebe `ca_encomienda_recibida` |
| `RECORDATORIO_DIAS_ANTES` | No | 3. "Por vencer" sale cuando faltan entre 0 y estos días |
| `RECORDATORIO_DIAS_DESPUES` | No | 3. "Vencido" sale una vez si venció hace entre 1 y estos días |
| `NOTAS_DE_VOZ` | No | `on` enciende las notas de voz a texto. Necesita `TRANSCRIPCION_API_KEY` |
| `TRANSCRIPCION_API_KEY` | No | Clave del proveedor de transcripción (por defecto Groq) |
| `TRANSCRIPCION_URL`, `TRANSCRIPCION_MODELO` | No | `https://api.groq.com/openai/v1/audio/transcriptions`, `whisper-large-v3-turbo`. Cualquier API compatible con `/v1/audio/transcriptions` de OpenAI sirve |
| `VOZ_MAX_MB`, `VOZ_MAX_POR_DIA` | No | 5 MB por audio y 20 audios por número cada 24 h |

En Vercel: **Root Directory = `condominioaqui/bot`**, Framework = Other. En GitHub (variable, no
secreto): `VITE_URL_BOT` = URL base del proyecto en Vercel, **sin barra final y sin `/api`**, y
republicar el sitio.

## Notas de voz (apagadas hasta que esté la clave)

El vecino manda un audio y el bot lo baja de Meta, lo pasa a texto (`src/voz.js`), le contesta
«🎤 Entendí: …» para que vea si se entendió bien, y sigue igual que con un mensaje escrito: número de
ticket, "mis reportes" o el conserje IA. El audio no se guarda y el texto no va al registro.

Apagadas, el bot contesta que todavía no escucha audios y muestra el menú. Para encenderlas:

1. Crear una cuenta en el proveedor (por defecto Groq, `console.groq.com`) y una clave de API.
2. En Vercel: `TRANSCRIPCION_API_KEY` con esa clave y `NOTAS_DE_VOZ=on`. Volver a desplegar.
3. Mandar un audio corto al número para probar.

Costo de referencia (página de Groq, 27-dic-2026): US$0,04 por hora de audio con
`whisper-large-v3-turbo`, con un mínimo de 10 segundos por audio. La respuesta del conserje IA se
cobra aparte, igual que un mensaje escrito, dentro del mismo `IA_TOPE_USD_MES`.

## Pago en línea: Mercado Pago y Khipu (apagados hasta que estén las claves)

`/api/pagos` arma el pago y recibe el aviso del proveedor cuando se acredita; recién ahí el cobro queda
Pagado. El monto sale de Firestore, el código de la unidad no viaja al proveedor y cada aviso se verifica
con su firma y consultando el pago a la API del proveedor. Cada proveedor se enciende **por separado**,
solo con sus claves: se puede tener uno, el otro o los dos.

| Proveedor | Para qué | Variables (Vercel) | Aviso (webhook) | Cuenta que cobra |
|---|---|---|---|---|
| Mercado Pago (Checkout Pro) | Tarjetas, débito, saldo MP | `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_TOKEN_KEY`, `MP_WEBHOOK_SECRET` | `URL_BOT/api/pagos?evento=mp` (cada pago lleva `&cid=<edificio>`) | La de cada edificio (OAuth) |
| Khipu (API v3) | Transferencia bancaria simplificada | `KHIPU_API_KEY`, `KHIPU_SECRET` | `URL_BOT/api/pagos?evento=khipu` (lo manda el propio pago: `notify_url`) | Una sola, la de Edificia |

| Variable (Vercel) | Qué es |
|---|---|
| `URL_BOT` | La URL pública de este bot, sin barra final. Obligatoria para los dos |
| `KHIPU_API_KEY` | La llave de la API v3 de la cuenta de cobro (Khipu → Opciones de la cuenta → Desarrolladores) |
| `KHIPU_SECRET` | La **llave secreta** de la misma cuenta de cobro: con ella Khipu firma sus avisos (`x-khipu-signature`) |

Y en GitHub, la **variable** `VITE_PAGOS_EN_LINEA` con los que estén encendidos, separados por coma
(`mercadopago`, `khipu` o `mercadopago,khipu`), para que la app muestre un botón por cada uno.

Khipu da por pagado un cobro solo con `status=done` y `status_detail=normal`. Un pago "marcado como pagado"
a mano dentro de Khipu no salda el cobro (esa plata no pasó por Khipu): se registra en Edificia.

**Khipu cobra en una sola cuenta** (la de Edificia): solo cobra en los edificios con
`condominios/{id}.pagos_en_linea = true`, y ese dinero entra a esa cuenta. Mercado Pago no: ahí cada
edificio conecta la suya y esa marca la activa la propia conexión.

### Mercado Pago: cada edificio cobra en SU cuenta (OAuth)

Cada administración conecta **su** cuenta de Mercado Pago desde el panel (Gastos comunes → *Pagos en línea* →
*Conectar Mercado Pago*). El dinero de los vecinos cae directo en esa cuenta: Edificia no recauda, no custodia
fondos y no cobra comisión de marketplace.

**Flujo (OAuth, Authorization Code + PKCE S256):** `POST /api/mp-oauth {accion:'iniciar'}` (solo ADMINISTRADOR del
edificio, con su token de Firebase) devuelve la URL de consentimiento; Mercado Pago vuelve a
`GET /api/mp-oauth?code&state`, el servidor canjea el código y redirige a
`/panel/gastos-comunes?mp=conectado|error|cancelado`. El `state` es de un solo uso y vence a los 10 minutos.

**Tokens:** `mp_conexiones/{condominioId}` guarda `access_token` y `refresh_token` cifrados (AES-256-GCM, con el
edificio y el campo como dato autenticado: un texto cifrado no se puede mover a otro edificio). La colección
no la lee ni escribe ningún navegador (`firestore.rules`); solo el servidor, con la clave `MP_TOKEN_KEY`.

**Renovación:** el access token dura 180 días. Se renueva cuando faltan menos de 30 (al usarlo, y de forma
proactiva en el barrido diario), con un candado de 60 s para que dos renovaciones no gasten el mismo refresh
token. Si Mercado Pago responde 400/401 la conexión queda `revocada` y el panel pide reconectar.

**Reembolsos:** el webhook trata `refunded` y `charged_back`: el cobro que ese pago había saldado vuelve a
*Pendiente* (`pago_en_linea.estado` = `devuelto` | `contracargo`). Un reembolso parcial solo deja una marca
`revisar`. Un cobro pagado por otro medio no se toca.

| Variable (Vercel) | Qué es |
|---|---|
| `MP_CLIENT_ID` | App ID de la aplicación en Mercado Pago Developers |
| `MP_CLIENT_SECRET` | Client Secret de esa aplicación |
| `MP_TOKEN_KEY` | Clave de cifrado de 32 bytes (`openssl rand -base64 32`). **Si se pierde, hay que reconectar todas las cuentas** |
| `MP_WEBHOOK_SECRET` | Clave secreta del webhook de la aplicación |
| `URL_BOT` | URL pública de este bot, sin barra final |
| `MP_TEST_TOKEN` | Opcional, solo pruebas: `on` pide credenciales de prueba al canjear el código |

`MP_ACCESS_TOKEN` ya no se usa. En Mercado Pago Developers: **Redirect URI** = `URL_BOT/api/mp-oauth` (exacta),
PKCE activado, y webhook `URL_BOT/api/pagos?evento=mp` con el tema *Pagos*.

Conectar la cuenta deja `condominios/{id}.pagos_en_linea = true`; desconectarla lo deja en `false`.

```bash
npm run probar:bot        # 140+ pruebas contra el emulador de Firestore
npm run probar:bot:e2e    # los api/*.js reales por HTTP, emuladores de Firestore y Auth, Meta falso
```

## Las 8 plantillas (se crean y aprueban en Meta; no se editan después)

Categoría **Utilidad**, idioma **Spanish (CHL)** (`es_CL`). Textos exactos en `src/plantillas.js`
(`textoEnMeta`), con una prueba que valida las reglas de Meta. Nombres: `ca_reporte_recibido`,
`ca_reporte_resuelto`, `ca_cobro_emitido`, `ca_comprobante_aprobado`, `ca_comprobante_rechazado`,
y las dos de recordatorio, `ca_cobro_por_vencer` y `ca_cobro_vencido` (se usan solo con
`AVISOS_RECORDATORIOS=on`; el barrido diario las manda una vez por cobro), y `ca_encomienda_recibida`
(solo con `AVISOS_ENCOMIENDAS=on`; sale cuando conserjería registra el paquete).
Editar una plantilla aprobada reinicia su revisión y los envíos fallan (error 132005) mientras tanto.

## Avisos de cobranza

Solo salen si la unidad tiene `cuentas_unidad/{código}.contacto_whatsapp` (`+569XXXXXXXX`). Se carga
desde el panel: Gastos comunes → Unidades y códigos → **Cargar teléfonos** (planilla CSV; ver
`ARQUITECTURA.md` §16). Sin él quedan en el libro como `omitido`. Cuida el consentimiento. El enlace del aviso **no lleva el código** de la unidad (es la credencial).

## Limpieza opcional: TTL de Firestore

Las colecciones `avisos_whatsapp`, `webhook_vistos`, `limites` y `conversaciones_whatsapp` guardan
`expira_en`. Firestore → TTL → política por colección sobre `expira_en`. Sin eso solo se acumulan.

## Qué no está verificado

El comportamiento real de Vercel (lectura del cuerpo crudo para la firma, reescrituras, cron),
Meta real, Firebase real y las respuestas reales de Claude (`strict: true`, modelo por defecto).
El e2e emula lo que Vercel entrega, no a Vercel. Primera prueba real: `GET /api/salud`, luego
el "Verificar y guardar" del webhook en Meta, luego un reporte de prueba con teléfono propio.

## Lo que NO se portó del bot de Render

Transcripción de notas de voz (necesitaba OpenAI): un audio recibe el menú. Aviso de "cuadrilla asignada".
