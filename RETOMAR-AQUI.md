# Dónde quedamos — 14 de septiembre de 2026

Resumen corto para retomar en una conversación nueva sin arrastrar historial.
El detalle técnico completo está en `ESTADO_PROYECTO.md` (51 secciones).

---

## 🔴 El bot de WhatsApp está caído desde el 11-sep — es lo primero

**Render suspendió el servicio.** `https://proyectomuni.onrender.com/salud` devuelve
**HTTP 503** con una página que dice *"This service has been suspended"*. Lleva así tres
días: el issue [#17](https://github.com/luisogonzalez30-coder/luis1/issues/17) se abrió el
11-sep y `vigilar.yml` viene fallando en cada corrida desde entonces.

**Qué significa para Licantén, que es un cliente real:**

- El vecino reporta y **no recibe el WhatsApp** de confirmación ni el de resuelto.
- **"Mis reportes" por WhatsApp no responde.**
- La app web y la landing **sí funcionan** — el detalle de la vigilancia solo nombra al bot.
  Los reportes se siguen registrando y el funcionario los sigue viendo.

**Qué NO es.** No es el "dormir" del plan Free de Render: eso da un arranque lento, no un 503
permanente con esa página. "Suspended" es una acción de Render — impago, límite del plan
gratuito excedido, o algo administrativo de la cuenta.

**Qué hay que hacer, y solo lo puedes hacer tú**: entrar al panel de Render y ver por qué está
suspendido. Desde una sesión de Claude no se alcanza ese dominio (ver el muro de red en
`CLAUDE.md`) y tampoco hay acceso a la cuenta.

**Cuando lo reactives, en este orden:**

1. Reanudar el servicio y regularizar el pago.
2. Comprobar que `https://proyectomuni.onrender.com/salud` devuelva **200**.
3. **En Meta, confirmar que el webhook sigue suscrito al campo `messages`.** Meta desuscribe
   los webhooks que fallan de forma sostenida, y tres meses es sostenido: si no se revisa, el
   bot arranca pero nadie le habla.
4. El issue #17 se cierra solo cuando la siguiente revisión salga limpia.

Esto es exactamente el riesgo que estaba anotado más abajo como pendiente desde el 11-ago —
"el bot corre en plan Free sin SLA y ahora hay un municipio dependiendo de él"— materializado.
Cuando se resuelva, el issue se cierra solo en la siguiente corrida de la vigilancia.

**Lo que sí se arregló del corte (14-sep, ver §50):** las dos cosas que el corte dejó a la
vista, porque la suspensión en sí no es código.

- **La vigilancia ya distingue "Render lo suspendió" de "el bot está fallando".** Eran el
  mismo HTTP 503 y el mismo título de issue, y se arreglan en pantallas completamente
  distintas. Ahora cada tipo de falla tiene su título y su lista de "dónde mirar" — y si un
  aviso abierto cambia de tipo, se le corrige el título.
- **El aviso de creación ahora vence a las 24 h** (`whatsapp-api-oficial/frescura.js`). Al
  reactivar el servicio ya no van a salir tres días de "recibimos tu reporte" atrasados de
  golpe. El de "resuelto" no vence, a propósito. Ante cualquier duda se manda igual: 25
  pruebas cuidan que el tope no se coma un aviso legítimo.

Se puede afinar sin tocar código con `AVISO_CREACION_MAX_HORAS` en Render (0 lo apaga).

---

## 🏢 14-sep-2026: nació un producto aparte — CondominioAquí (`condominioaqui/`)

**No es parte de TuMuniAquí y no lo toca.** Es una plataforma para **condominios y
edificios**, con su propio código, su propio `package.json`, su propia base de datos y su
propio `firestore.rules`. Nació de este motor, pero desde el día uno son dos cosas separadas:
**TuMuniAquí quedó exactamente como estaba** (se comprobó: el código es idéntico al del
commit anterior, salvo esta nota y una fila en `LEEME.md`).

Todo lo suyo se lee ahí adentro, empezando por **`condominioaqui/LEEME.md`**:

- `condominioaqui/docs/ESTUDIO-MERCADO.md` — la competencia real en Chile (ComunidadFeliz,
  Edifito, Kastor, Swappi, ComunIA…), sus falencias verificadas y el hueco del mercado: todos
  están construidos alrededor del dinero, y nadie lleva el cumplimiento de la Ley 21.442.
- `condominioaqui/docs/ARQUITECTURA.md` — cómo está hecho y qué falta, en orden.

Lo único que importa saber desde acá: **ese proyecto necesita su propio proyecto de
Firebase.** Desplegar sus reglas sobre el proyecto de TuMuniAquí borraría las de acá —
`firebase deploy --only firestore:rules` publica el archivo completo, no un parche. Está
advertido en su `LEEME.md`, pero vale repetirlo donde se lee primero.

El costo de haberlo separado, dicho para que nadie se sorprenda después: **una mejora al
flujo de reportes hay que hacerla dos veces.** Fue una decisión explícita del usuario.

**El proyecto de Firebase ya existe** (14-sep): `condominioaqui-7be45`. El ID quedó con sufijo
porque `condominioaqui` a secas estaba tomado, y ya está escrito en `.firebaserc` y en el
workflow — no hay que configurar nada por eso.

**Se corrigieron los índices de Firestore** (§50 de su propia arquitectura): el archivo se
había copiado de TuMuniAquí y apuntaba a `incidencias`, `tickets_publicos` y `municipio_id`,
que acá no existen. Desplegarlo habría creado cinco índices inútiles y ninguno de los
necesarios: cada panel habría fallado con "The query requires an index" al abrirlo por primera
vez. Los cinco que están ahora salen de leer las consultas reales.

**Lo que quedó esperándote a ti**, en orden, todo dentro de `condominioaqui/DESPLEGAR.md`.
Los cuatro pasos necesitan credenciales que solo tienes tú — desde una sesión de Claude no
hay acceso a Render, ni a la consola de Firebase, ni forma de crear secretos en GitHub:

1. **Descargar la clave de servicio** del proyecto (⚙️ → Cuentas de servicio → Generar nueva
   clave privada). Sirve para dos cosas: el secreto de GitHub y sembrar el demo.
2. **Cargar los 9 secretos en GitHub**, todos con sufijo `_CONDOMINIO`. Tres de los valores ya
   están escritos hechos en `DESPLEGAR.md` paso 5.
3. **`npm run desplegar:reglas`** desde `condominioaqui/`. Antes, `npx firebase use` tiene que
   responder `condominioaqui-7be45`: si responde `app-incidencias-urbanas`, ese comando
   **borra las reglas que protegen los datos de Licantén**.
4. **`npm run demo -- --aplicar`** y crear a mano el usuario `ADMINISTRADOR` (Auth + documento
   en `usuarios_condominio`, los campos están en `DESPLEGAR.md` paso 9).

Y una quinta, opcional: habilitar PDF en el preset de Cloudinary (`resource_type: auto`). Sin
eso el respaldo de las mantenciones solo acepta fotos, que igual sirven.

Mientras eso no esté, su workflow avisa qué falta y **termina en verde** — no hay sitio que
se haya dejado de publicar. Si algún día faltan *algunos* secretos en vez de todos, ahí sí
falla: eso significa configuración rota, no configuración pendiente.

### 10-dic-2026: etapas 2 y 3 de CondominioAquí hechas (rama `claude/vibrant-hypatia-u49rqg`)

- **Asistente de reglamento** (`/:slug/reglamento`, carga en `/panel/reglamento`): busca y cita el
  artículo textual, **sin IA generativa** (a propósito: una IA puede inventar citas). Detalle y
  límites en `condominioaqui/docs/ARQUITECTURA.md` §12.
- **Demo "Ver por dentro"** (`/ver-por-dentro`): todo en memoria del navegador, 0 peticiones a
  Firebase (medido). Reemplaza el diseño del proyecto de Firebase aparte. §13.
- **Te toca a ti:** (1) publicar `firestore.rules` otra vez (bloque nuevo del reglamento; sin
  índice nuevo); (2) correr Actions → **Importar Ley 21.442** y revisar la rama
  `importar/ley-21442` antes de fusionar — hasta entonces el asistente avisa que no tiene la ley;
  (3) cargar el reglamento del condominio en `/panel/reglamento` y decidir si es público;
  (4) opcional: `VITE_DEMO_CONTACTO_URL` para el botón final de la demo.
- **No verificado:** el formato real del XML de la BCN (el importador se negará a escribir si no
  cuadra, no cargará una ley mal), el buscador con un reglamento real largo, nada contra Firebase real.

### 26-dic-2026 (9): estado del pago en línea visible (rama `claude/pagos-estado-visible`)

- **Lo que ya existía** (parte 4, #-anterior): Checkout Pro de Mercado Pago, webhook firmado, `pagos_mp`, opt-in por
  edificio (`pagos_en_linea`). Sigue **apagado** hasta que Luis cargue `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `URL_BOT`
  y la variable `VITE_PAGOS_EN_LINEA=mercadopago`. No hay "suscripción" de Edificia cobrada por pasarela: no existe.
- **Nuevo:** `cobro.pago_en_linea.estado` = `pendiente` | `aprobado` | `rechazado`, escrito solo por el servidor
  (`bot/src/pagos.js`). Pendiente/rechazado **no** cambian el cobro; aprobado lo marca Pagado como antes. Devolución o
  contracargo no se reflejan solos (solo quedan en `pagos_mp`).
- **Se ve:** chip en la fila y en el detalle del cobro (Administrador/Comité) y aviso en la tarjeta del Residente.
  `estadoPagoEnLinea()` ignora el dato si no es coherente (cobro reabierto o pagado por otro medio).
- **Conciliación manual intacta:** un pago en línea aprobado sobre un cobro ya Pagado a mano no lo pisa y queda para
  revisar devolución. Sin cambios en `firestore.rules` (las reglas ya dejaban `pago_en_linea` solo al servidor).
- **Verificado:** probar:logica 183/183, probar:bot 215/215, probar:reglas 185/185, probar:ui 14/14, eslint y build.
  **No probado contra Mercado Pago real** (las pruebas usan uno falso).

### 26-dic-2026 (8): conciliación bancaria por cartola CSV

- **Qué hay:** pestaña **Conciliar** en Gastos comunes (solo Administrador). Se sube o pega la cartola del
  banco; el sistema propone qué abono paga cada cobro pendiente y la persona confirma. Manual: **no** hay
  conexión con el banco y no debe prometerse así.
- **Reglas:** monto exacto + glosa que nombra la unidad → preseleccionado; solo monto → hay que marcarlo a mano;
  monto distinto con unidad nombrada → se informa, no se marca. Ver `docs/ARQUITECTURA.md` §11.
- **Sin cambios en `firestore.rules`:** usa `marcarPagado` con la fecha del abono.
- **Verificado:** 23 pruebas nuevas de lógica (178/178 en `probar:logica`), eslint, build y `probar:ui` 14/14.
  **No probado en navegador con una cartola real**: pendiente de probar con un CSV de un banco chileno de
  verdad (los formatos varían; si alguno no se reconoce, pasar un ejemplo sin datos personales).

### 26-dic-2026 (7): alta de condominios por GitHub Actions, barra de contexto y acceso por correo

- **Fusionados:** #53 (fase 1: menú, Inicio, demo completa, landing nueva), #61, #62, #69 y #70.
- **Dar de alta un condominio sin `serviceAccountKey.json`:** Actions → **Alta de condominio (Edificia)**
  (`alta-condominio-edificia.yml`, manual). Simula por defecto; "aplicar" escribe. No fija contraseña y **no
  imprime ningún enlace**: Firebase manda al administrador el correo para elegir la suya (`scripts/lib/restablecimiento.mjs`,
  `accounts:sendOobCode` con la clave web de `/__/firebase/init.json`). Puede caer en spam.
- **Reenviar el acceso** a un condominio existente: la misma acción con "reenviar" (solo `id` y `admin_correo`).
  Solo envía si ese correo es ADMINISTRADOR de ese condominio; no escribe en Firestore. Probado en real el 26-dic:
  el correo llegó y el log no tiene el enlace.
- **Condominio de demostración en producción:** `edificia-demo` ("Edificio Demo", Torre A 10x4), con la cuenta
  de Luis como Administrador. Dirección ficticia "Av. Providencia 1234, Providencia": cambiarla con la acción
  **Ubicación del condominio (Edificia)** (`ubicacion-condominio-edificia.yml`, o `npm run ubicacion`).
- **Barra de contexto** en la cabecera del panel (`BarraContexto.jsx`): dirección, clima (Open-Meteo, por comuna,
  caché 15 min) y reloj. Solo desde 1280 px de ancho. `direccion` y `comuna` son campos opcionales del condominio.
- **No verificado:** el clima real en producción (el sandbox no llega a Open-Meteo; las pruebas lo simulan).
  Revisar `edificia.web.app/panel/inicio` en pantalla ancha con Ctrl+F5; si no aparece, mirar CORS/CSP.
- **Pendiente conocido:** `capturas:landing` sigue esperando `/panel/administracion` (ahora el Administrador
  aterriza en `/panel/inicio`).
- **Ruido a ignorar:** el check `desplegar` de `Desplegar sitio` (`desplegar.yml`, TuMuniAquí abandonado) está
  rojo por secretos `VITE_FIREBASE_*` ausentes. El que importa es `Desplegar CondominioAquí`.

### 26-dic-2026 (8): informe de gestión en PDF con gastos comunes y Ley 21.442 (rama `claude/informe-pdf`)

- PR #67 (Mercado Pago) fusionado el 26-dic por pedido de Luis ("Fusióna 67"); desplegado y apagado.
- El botón "Informe de gestión" de Inicio ahora suma "Gastos comunes del mes" (emitido, cobrado y %, por cobrar,
  vencido, comprobantes por revisar, unidades pagadas, deuda de meses anteriores) y "Ley 21.442" (% al día y hasta
  10 obligaciones vencidas, sin registro o por vencer con su fecha). Si Inicio no tiene esos datos cargados, el
  informe sale solo con los reportes, nunca con ceros inventados.
- Se sacaron los textos municipales del PDF ("solicitudes urbanas", "Dirección de referencia"). Archivo
  `informe-gestion-{edificio}-{fecha}.pdf`. Revisado generando el PDF en Node y mirando las páginas.

### 26-dic-2026 (6): Edificia fase 2, parte 4 — pago en línea con Mercado Pago, apagado (rama `claude/pago-mercadopago`)

- Fusionados el 26-dic por pedido de Luis ("Fusiona"): PR #63, #64, #65 y #66. Despliegue y reglas en verde; las
  reglas se publican, los índices siguen pidiendo el rol "Cloud Datastore Index Admin".
- **Pago:** `bot/src/pagos.js` + `api/pagos`. El vecino toca "Pagar en línea" en su estado de cuenta, el servidor
  crea la preferencia de Checkout Pro con el monto de Firestore y lo manda a Mercado Pago. Al aprobarse, el webhook
  (firma `x-signature` + consulta a `/v1/payments/{id}`) marca el cobro Pagado con `pago_en_linea`. Idempotente;
  si el cobro ya estaba pagado por otro medio no lo pisa y deja el pago "para revisar devolución".
- Registro `pagos_mp/{referencia}` (solo servidor; la referencia es aleatoria, el código no viaja a Mercado Pago).
- Reglas: `pago_en_linea` solo lo escribe el servidor; `pagos_mp` cerrado al navegador.
- **Apagado.** De Luis: aplicación en Mercado Pago Developers, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `URL_BOT` en
  Vercel, webhook a `URL_BOT/api/pagos?evento=mp` (evento Pagos), variable de GitHub `VITE_PAGOS_EN_LINEA=mercadopago`
  y `condominios/{id}.pagos_en_linea = true` por edificio. Probar con credenciales y usuarios de prueba antes.
- **Ojo de negocio:** con un solo token, el dinero de los edificios entra a esa cuenta. Para varios clientes, cada
  administración necesita su propia cuenta conectada (OAuth de Mercado Pago): siguiente paso si se vende así.
- No probado contra Mercado Pago real: las pruebas usan un Mercado Pago falso. `probar:bot` 211/211, `probar:reglas` 185/185.
- Arreglo menor: las fechas de reservas ya no salen "Sábado 26 De Diciembre" (solo la primera letra en mayúscula).

### 26-dic-2026 (5): Edificia fase 2, parte 3 — recordatorios de vencimiento por WhatsApp (rama `claude/recordatorios`)

- El barrido diario manda al vecino "tu gasto común vence el…" (faltan 0 a 3 días) y, una sola vez, "venció el…"
  (hace 1 a 3 días). Solo cobros `Pendiente` (no los pagados ni los con comprobante en revisión) y no a un cobro emitido
  hace menos de 2 días (ya recibió el aviso de emisión). Una vez por cobro (libro de avisos). Solo entre 9 y 21 h.
- Plantillas nuevas `ca_cobro_por_vencer` y `ca_cobro_vencido` (texto en `bot/src/plantillas.js`).
- **APAGADO por defecto.** Para encenderlo, de Luis: (1) crear y aprobar las dos plantillas en WhatsApp Manager,
  (2) en Vercel poner `AVISOS_RECORDATORIOS=on`. Opcionales: `RECORDATORIO_DIAS_ANTES`, `RECORDATORIO_DIAS_DESPUES`.
- El cron de Vercel pasa de 09:17 a 13:17 UTC para no barrer a las 6 de la mañana de Chile.
- Ley 21.442: el aviso al administrador sigue siendo el semáforo de Inicio (60 días antes); no hay WhatsApp al
  administrador porque su usuario no guarda teléfono.
- Verificado: `probar:bot` 188/188 (emulador).
### 26-dic-2026 (4): Edificia fase 2, parte 2 — comunicados de la administración (rama `claude/comunicados`)

- **Panel** (`/panel/comunicados`, Administración y Comité): la administración escribe, marca urgente, publica,
  despublica, edita y borra. "Copiar para WhatsApp" arma el texto con el enlace a los avisos para pegarlo en el grupo.
- **Residente:** los más importantes arriba en la portada del edificio (urgentes de la última semana primero, máximo
  3) y todos en `/:edificio/avisos`, sin cuenta.
- **Reglas:** `condominios/{id}/comunicados` lectura pública solo si `publicado == true` (la consulta del residente filtra
  por eso); el personal lee borradores; escribe solo la Administración con forma validada; `creado_en` no se reescribe.
- **Envío masivo por WhatsApp desde Edificia: no está.** Necesita una plantilla aprobada por Meta (de Luis) y decidir
  quién paga los mensajes. Por ahora el administrador copia y pega.
- Al fusionar con reservas: la conserjería también ve Comunicados (menú y ruta). Queda pendiente la tarjeta en la
  portada general.
- Verificado: eslint, `vite build`, `probar:logica` 141/141, `probar:reglas` 173/173. Sin prueba en navegador.
### 26-dic-2026 (3): Edificia fase 2, parte 1 — reservas de espacios comunes (rama `claude/reservas`)

- **Residente** (`/:edificio/reservas`, enlace en la portada del edificio): entra con el mismo código de unidad del
  estado de cuenta (si lo recordó, entra directo; `utils/codigoGuardado.js` lo comparten ambas pantallas), elige
  espacio, día y turno, y ve "Mis reservas" con las cancelaciones de la administración y su motivo.
- **Panel** (`/panel/reservas`): Administración configura espacios (nombre, turnos "12:00-16:00, 18:00-23:00",
  días de anticipación 1-90, máximo de reservas vigentes por unidad 1-10, pausar) y cancela con motivo.
  Comité y Conserjería solo miran; la conserjería tiene enlace "Reservas" en su pantalla.
- **Servidor** (`bot/src/reservas.js`, `api/reservas`): disponibilidad, crear (transacción: dos vecinos no toman el
  mismo turno), mis reservas y cancelar. Id determinístico `{edificio}__{espacio}__{fecha}__{turno}`. La reserva
  guarda la huella del código (sha256), nunca el código. Límites: 120 llamadas/hora por IP y 10 reservas/día por unidad.
- **Reglas:** `espacios_reservables` lectura pública, escritura solo Administración con forma validada; `reservas`
  la lee el personal del edificio, la Administración solo puede pasarla a Cancelada con motivo, nadie crea ni borra
  desde el navegador. Consultas sin índice compuesto (igualdad + `in` por mes).
- **Portada y demo:** tarjeta "Reservas sin planilla" (+ "Conserjería al día", grilla de 4 columnas), fila nueva en la
  comparación y paso "El quincho se reserva solo" en "Ver por dentro".
- Verificado: eslint, `vite build`, `probar:logica` 142/142, `probar:bot` 193/193, `probar:reglas` 176/176 (emulador).
  No probado en un navegador: aquí no hay Chromium para Playwright.
- **Para que funcione en producción:** el bot de Vercel se despliega con el código nuevo y `VITE_URL_BOT` ya apunta a él;
  las reglas nuevas se publican con el workflow "Publicar reglas" al fusionar. Nada nuevo que configurar.

### 25-dic-2026: Edificia fase 1 — panel con menú, Inicio, demo completa y portada nueva (rama `claude/edificia-fase1`)

- **WhatsApp de ventas fijo en el código** (`condominioaqui/src/utils/contacto.js`, +56 9 8654 1306, elegido por el
  usuario el 25-dic). El sitio ya no lee `VITE_DEMO_CONTACTO_URL` (se quitó del workflow); esa variable de GitHub se
  puede borrar. **Ojo:** el 1306 es el número del bot, así que a un prospecto que escriba le contesta el bot.
- **Panel:** `components/layout/LayoutPanel.jsx` (menú lateral en escritorio, barra inferior + "Más" en celular, según
  rol) en Inicio, Reportes, Gastos comunes, Ley 21.442, Reglamento, Usuarios y el panel del Comité. Página nueva
  `/panel/inicio` (`InicioPanelPage.jsx`): indicadores de los tres módulos y "Para hoy". El administrador entra ahí.
- **Al fusionar main (PR #51 y #52):** `contacto.js` queda con la versión de esta rama (número fijo, sin variable).
  El bloque "Atención hoy" de #52 se integró en "Para hoy" de Inicio con la misma lógica (`utils/atencionHoy.js`,
  `suscribirCobrosPendientes`), así que ahora también salen los cobros vencidos de meses anteriores. Se borró el
  componente `AtencionHoy.jsx`, que habría repetido lo mismo arriba de Reportes.
- **Demo:** 4 vistas (Residente, Administración con Gastos/Reportes, Ley 21.442, Reglamento) y recorrido de 8 pasos:
  pago simulado, reporte de punta a punta y registro de la obligación vencida. Pruebas nuevas en `pruebas/demo.test.mjs`.
- **Textos:** fuera los restos municipales ("Sin dirección de referencia" → `lugarDeSolicitud()` en `utils/unidades.js`),
  "a el condominio", "Todas las equipos", "Dashboard", manifest `short_name`.
- **Portada:** maqueta HTML del panel, 6 funciones reales, comparación contra "grupo de WhatsApp + Excel" (no contra otro
  software: no se pudo verificar qué ofrece la competencia hoy), pie con LOG-IN SpA, correo y WhatsApp. Ingreso con marca.
- **Verificado:** `esbuild` compila todo `src/`, `eslint` sin errores, `node --test pruebas/demo.test.mjs` 6/6.
  **No verificado:** `vite build` y la vista en navegador real hasta que corra la vista previa del PR; el e2e
  `probar:ui` (se ajustó para entrar por Inicio) no se corrió.
- **Al fusionar main (PR #55, menú lateral de otra sesión):** quedan dos menús hechos en paralelo. Esta rama conserva
  el propio (`components/layout/LayoutPanel.jsx`), que además trae Inicio, Reportes, alertas de los tres módulos y la
  hoja "Más" en el teléfono, y borra `components/panel/LayoutPanel.jsx` y `hooks/useObligacionesSinRespaldo.js`.
  Si se prefiere el menú de #55, se revierte este commit de fusión y se rehace sobre ese.
- **Al fusionar main (PR #56):** la sección "Así se ve por dentro" quedó en la portada nueva, después de las funciones.
  **Las capturas son del panel anterior** (menú del PR #55 y pantalla "Panel"); hay que regenerarlas con
  `npm run capturas:landing` después de fusionar este PR, porque el menú y la entrada por Inicio cambian.
- **Al fusionar main (PR #57):** el precio "desde $65.000 CLP + IVA al mes por edificio" quedó en la banda de precio y en
  la pregunta "¿Cuánto cuesta?" de la portada nueva. Los filtros ya decían "Todos los equipos" y "Todas las áreas" aquí.
  Las capturas de #57 siguen siendo del panel anterior.
- **Al fusionar main (PR #59):** las pestañas por rol (`SeccionRoles`) reemplazan la sección de capturas, después de
  las funciones; los tramos de precio y "Ver la demo" quedaron en la banda de precio; "Soy residente" en el encabezado.
- **26-dic, decisión del usuario ("Quitar las capturas"):** las pestañas por rol ya no muestran capturas del panel,
  porque eran del panel anterior y aquí no hay navegador para regenerarlas. Quedan el texto de cada rol y la maqueta
  de WhatsApp en Residente. Los archivos de `public/capturas/` siguen en el repo; para volver a mostrarlas, primero
  regenerarlas con `npm run capturas:landing` (ajustar el script para entrar por `/panel/inicio`).

### 26-dic-2026 (2): primera corrida de "Publicar reglas": reglas OK, índices con 403

- La primera corrida en `main` (run 51976763013) **sí publicó las reglas** (las 166 pruebas pasaron). Lo que falló
  fue crear los 6 índices: 403 "The caller does not have permission". La cuenta de servicio no tiene permiso
  para índices de Firestore.
- Arreglo: `scripts/publicar-reglas.mjs` sale con código 3 cuando lo único que falla es ese permiso, y el
  workflow lo convierte en un aviso (no en rojo) que dice qué rol falta. Cualquier otro error sigue en rojo.
- **Pendiente del usuario:** en Google Cloud > IAM del proyecto `condominioaqui-7be45`, darle a la cuenta de
  servicio de `FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI` el rol **Cloud Datastore Index Admin**
  (`roles/datastore.indexAdmin`). Mientras tanto los índices se crean solo a mano en la consola.

### 26-dic-2026: workflow para publicar `firestore.rules`

- Nuevo `.github/workflows/publicar-reglas-condominioaqui.yml`: al fusionar a `main` un cambio en
  `condominioaqui/firestore.rules` o `firestore.indexes.json` corre `probar:reglas` y publica.
  También manual (`workflow_dispatch`). Antes las reglas no las publicaba nadie automáticamente.
- **Pendiente del usuario:** la cuenta de servicio de `FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI`
  necesita el rol "Firebase Rules Admin" (el de Hosting solo no alcanza). Sin él falla con 403.
  (Ya lo tiene: la primera corrida publicó las reglas; ver la entrada de arriba.)
- Ya corrió en Actions (26-dic): las reglas se publican. Desde #61 usa `scripts/publicar-reglas.mjs`, sin llamar a
  Service Usage. Hicieron falta los roles Firebase Rules Admin y Service Usage Viewer.

### 25-dic-2026 (5): landing con pestañas por rol, tramos de precio y acceso "Soy residente"

- **Pestañas Administrador / Comité / Residente** (`components/landing/SeccionRoles.jsx`), con
  las capturas existentes. Solo se monta el panel activo; teclado y ARIA completos.
- **Precio:** ancla "Desde $65.000 CLP + IVA / mes por edificio" + tramos **por cantidad de
  edificios** (1 a 4 / 5 o más = evaluación especial) + CTA a WhatsApp y a la demo. No hay
  tramos por unidades porque no se han definido: no se inventaron.
- **Header:** enlace "Soy residente" a `/estado` (la landing no conoce el slug del condominio).
- Typos en capturas: revisadas, sin "Todos las áreas" ni "Todas las equipos"; no hizo falta regenerar.
- Verificado: eslint, build, `probar:logica`, `probar:ui`, `probar:reglas` OK. **No hay
  `tsconfig`** (proyecto JS), así que `tsc --noEmit` no aplica.
- Límites: la pestaña Comité reutiliza pantallas del administrador (se avisa en la nota); no hay
  captura de Residente, se usa la maqueta de WhatsApp.

### 25-dic-2026 (4): concordancia de género y número en el panel

- "Todos las áreas" → "Todas las áreas" (filtro del Administrador y resumen de gasto mensual). "Vencida" en el
  contador de Ley 21.442 ahora es "Vencidas" cuando no es 1. "1 históricos" y "1 calificaciones" ahora van en singular.
- Auditadas las etiquetas, opciones, placeholders y textos de las pantallas del Administrador y del Comité; no quedó
  otro desajuste detectado. Capturas regeneradas. `probar:ui` 14/14, `probar:logica` 135/135, eslint limpio.
- Por indicación del dueño: **no abrir más PRs de copy/capturas después de este.**

### 25-dic-2026 (3): precio publicado en la landing y "Todos los equipos"

- La landing publica el precio que definió el dueño: **desde $65.000 CLP + IVA al mes por edificio**, con evaluación
  especial desde 5 edificios (sección Precio y pregunta frecuente "¿Cuánto cuesta?"). No cambiarlo sin que él lo indique.
- Corregido "Todas las equipos" → "Todos los equipos" en los filtros del panel del Administrador y del Comité; capturas
  regeneradas con `npm run capturas:landing`.
- Pendiente menor, sin tocar: el filtro vecino dice "Todos las áreas" (debería ser "Todas las áreas").

### 25-dic-2026 (2): capturas reales del panel en la landing

- La landing tiene una sección nueva "Así se ve por dentro" con 4 capturas del panel real (Panel, Ley 21.442, Gastos
  comunes y vista móvil), en WebP de 25–42 KB cada una, en `condominioaqui/public/capturas/`. Llevan la nota "datos
  ficticios de un edificio de ejemplo".
- Se generan con `npm run capturas:landing` (en `condominioaqui/`): siembra un "Edificio Demo" en los emuladores,
  levanta el panel de verdad y fotografía con Playwright. Requiere `SALIDA=/carpeta` y `NODE_PATH=$(npm root -g)`;
  produce PNG que hay que pasar a WebP (`convert ... -resize 1400x -quality 78`) y copiar a `public/capturas/`.
  **Hay que regenerarlas cuando cambie el diseño del panel**, o la landing mostrará un producto distinto al real.
- Verificado en navegador real a 1280 y 390 px: las 4 imágenes cargan, sin scroll horizontal ni errores JS; eslint y
  build limpios. **No verificado:** el sitio publicado (se ve recién tras el despliegue del merge).
- Ojo: las capturas muestran la etiqueta de filtro "Todas las equipos" (texto del panel, no tocado aquí).

### 25-dic-2026: menú lateral unificado en `/panel/*`

- Nuevo `LayoutPanel` (`src/components/panel/LayoutPanel.jsx`): menú lateral fijo en escritorio, barra inferior en el
  teléfono, y arriba el edificio activo con su selector. Lo usan las 6 pantallas del panel (Panel, Ley 21.442, Gastos
  comunes, Reglamento, Usuarios y Mi área del Comité); se eliminaron sus encabezados propios y los "Volver al panel".
- El menú depende del rol (Administrador: 5 entradas; Comité: 3). Es solo navegación: los permisos siguen en
  `firestore.rules`. El contador de la Ley 21.442 sale del hook nuevo `useObligacionesSinRespaldo`.
- Verificado en navegador real contra emuladores, con datos sembrados: las 5 pantallas del Administrador a 1280 y
  390 px, y el Comité a 1280 px; sin errores de consola. `probar:ui` 14/14, `probar:logica` 135/135, eslint limpio.
- Comité a 390 px revisado: el menú inferior funciona; el segundo filtro de la lista (equipos) se corta a la derecha, ya
  pasaba antes y no se tocó. **No verificado:** producción con una cuenta real.
- `tituloDefecto` del Comité sigue "Dashboard Area" si el edificio no carga; el h1 de cada página es ahora el nombre del
  edificio (antes Usuarios tenía su propio h1, ahora es h2).

### 24-dic-2026 (5): landing de Edificia reescrita para convertir

- `condominioaqui/src/pages/LandingPage.jsx`: hero con maqueta del bot de WhatsApp (textos reales de la demo),
  sección de dolores, beneficios, cómo empezamos, bloque de cotización, FAQ y barra de contacto fija en móvil.
- **Contacto:** la variable `VITE_DEMO_CONTACTO_URL` SÍ está definida en GitHub (comprobado en producción: el botón
  apunta a `wa.me/56998803719`). La variable manda; el número del bot (`WHATSAPP_COMERCIAL`) solo se usa si la
  variable desaparece. El texto prellenado ya NO depende de la
  variable: `src/utils/contacto.js` lo fija ("...demo de Edificia...") para la portada y la demo.
- Sin precios ni cifras de clientes: se cotiza por unidades. Los montos los define el usuario.
- Verificado: eslint, build, capturas en 1280 y 390 px sin desborde horizontal; landing nueva publicada en `edificia.web.app`. No verificado: `probar:ui`.
- Siguiente: panel interno (barra lateral y pantalla "Atención hoy").

### 24-dic-2026 (6): panel con "Atención hoy"

- Nuevo bloque `AtencionHoy` arriba del panel del administrador: comprobantes de pago por revisar, cobros vencidos
  (con monto) y obligaciones de la Ley 21.442 sin respaldo. Solo muestra lo que tiene algo pendiente; cada tarjeta
  lleva a su pantalla. Lógica pura en `src/utils/atencionHoy.js` con 5 pruebas (`probar:logica`: 135/135).
- Usa `suscribirCobrosPendientes` (ya existía, acotada por deuda real): una suscripción más por sesión del admin.
- Verificado: eslint, build, `probar:logica`, `probar:ui` 14/14. **No verificado:** cómo se ve con datos reales en el
  navegador (la prueba de UI no recorre el panel del administrador).
- No hecho: barra lateral fija. Cada página de `/panel/*` tiene su propio encabezado; unificarlas es un PR aparte.

### 24-dic-2026 (4): dominio gratis `edificia.web.app`

- Se creó el sitio de Hosting `edificia` en el proyecto `condominioaqui-7be45` y se autorizó `edificia.web.app`
  en Authentication. `firebase.json` publica el mismo build en los dos sitios; el viejo
  (`condominioaqui-7be45.web.app`) sigue activo para no romper enlaces ya enviados.
- Dirección principal ahora `edificia.web.app`: canonical, og, sitemap, robots y `URL_BASE` por defecto del bot
  (los enlaces que manda por WhatsApp).
- **Ojo:** `edificia.firebaseapp.com` NO está autorizado en Authentication; el inicio de sesión solo está
  habilitado en `edificia.web.app`. Cada vista previa de PR nueva también hay que autorizarla a mano.
- Verificado: bot 180/180, e2e ok, lógica ok. No verificado: la publicación real en el sitio nuevo (se ve al
  fusionar y mirar el CI).
- Para vender: comprar `edificia.cl` en nic.cl y conectarlo en Hosting cuando se firme el primer contrato.

### 24-dic-2026 (3): el bot de Edificia ya responde en WhatsApp

- **Verificado de punta a punta:** `mis reportes` al +56 9 8654 1306 (10:31 hora de Chile) devolvió la lista de
  reportes con el enlace de estado. Primera respuesta real del bot.
- **Eran dos fallos de configuración, no de código** (el rastro del PR #45 los dejó a la vista):
  1. `WHATSAPP_PHONE_NUMBER_ID` en Vercel apuntaba al otro número de la cuenta (+56 9 8489 7383, id
     `1440332645840402`). El filtro descartaba los mensajes de Edificia y las respuestas salían del número
     equivocado (`131047 Re-engagement`). Correcto: `1507170575809286`.
  2. El usuario de sistema `bot-edificia` no estaba asignado a la **cuenta de mensajes** (Paid Message Account)
     `1129357713222383`, solo a la cuenta de WhatsApp y a la de prueba. Meta respondía
     `(#10) Viewer cannot access the provided Paid Message Account`. Se asignó con control total.
- Se regeneró `WHATSAPP_TOKEN` (nunca vence, 4 permisos) durante el diagnóstico; no era la causa.
- **Lección:** "Acceso total" sobre un activo con el mismo nombre no es acceso a la cuenta de mensajes. Al montar un
  número nuevo, asignar el usuario de sistema a la cuenta de WhatsApp **y** a la cuenta de mensajes.
- **Sigue pendiente (te toca a ti):** saldo pendiente de $697 en la cuenta de pago de Meta; negocio sin verificar
  (límite de 250 conversaciones iniciadas); 5 plantillas `ca_*` aprobadas; App Check; Vercel Pro antes de cobrar
  (Hobby no permite uso comercial y solo retiene 1 h de logs).
- **No verificado:** respuesta con IA y botones del menú; el flujo con un residente real dado de alta.

### 24-dic-2026 (2): rastro de cada evento del webhook

- `src/webhook.js` deja una línea por evento recibido: campo, `phone_number_id` de destino, tipos de mensaje y de
  estado. Nunca el texto ni el número del residente. Antes, un mensaje bien procesado y uno que Meta nunca
  entregó se veían igual en los logs de Vercel, y eso frenó el diagnóstico del "el bot no responde".
- Estado del diagnóstico: URL, App Secret y suscripción de la app a la WABA están bien; la prueba "Probar" de
  Meta llega con firma válida. Los mensajes reales aún no han dejado rastro. La app "Cedra gourmet" también está
  suscrita a esa WABA: revisar aparte que no conteste por su cuenta a este número.

### 24-dic-2026: el bot de Edificia ignora los mensajes a otros números de la misma cuenta de WhatsApp

- Diagnóstico del "no responde": la prueba de Meta sí llega al webhook (firma válida, 12:18 UTC), pero los
  mensajes reales no. Causa probable: la app "Condominio" no está suscrita a la WABA `1129357713222383`
  (`GET`/`POST` a `subscribed_apps`, con token generado por el usuario; no se pega en ningún chat).
- Esa WABA tiene otro número (+56 9 8489 7383). Suscribir la app sin filtro haría que el bot contestara a
  los clientes de ese otro número. Ahora `src/webhook.js` ignora todo evento cuyo
  `metadata.phone_number_id` no sea `WHATSAPP_PHONE_NUMBER_ID` (falla cerrado; los estados de entrega de otro
  número tampoco tocan el libro). Si el evento llega sin `metadata`, tampoco se procesa.
- Verificado: bot 178/178 (las 3 pruebas que miran el filtro fallan sin él), e2e 11/11 (el evento de prueba
  ahora trae `metadata`), eslint limpio.
- **Orden para destrabar:** fusionar este PR → suscribir la app a la WABA → escribir `mis reportes` al
  +56 9 8654 1306 desde otro WhatsApp y mirar los logs de Vercel.
- **Sigue pendiente:** método de pago en Meta (sin él no salen las plantillas), App Check, Vercel Pro.

### 23-dic-2026: carga masiva de teléfonos de las unidades

- Gastos comunes → Unidades y códigos → **Cargar teléfonos**: descarga una planilla con todas las unidades,
  se completa en Excel, se sube (o se pega) y se revisa antes de guardar. Sin esto los avisos de cobranza
  no tenían a quién avisar. Detalle y límites en `ARQUITECTURA.md` §16.
- **No cambia `firestore.rules`** (no hay que republicar nada por este PR).
- Verificado: 26 pruebas de la lógica (5/5 mutaciones), 6 de reglas (lote de 400), interfaz 14/14.
- **Pendiente**: App Check, Vercel Pro, número oficial de WhatsApp, y las plantillas de cobro aprobadas en Meta
  para que esos avisos salgan de verdad.

### 22-dic-2026: varios edificios por administrador (PR aparte de la carga masiva)

- Un administrador puede tener varios edificios con un solo login: selector en la cabecera del panel
  y "Agregar edificio" (formulario → `POST /api/condominios`). Detalle y porqué en `ARQUITECTURA.md` §15.
- La lista `condominios_ids` del perfil es la llave de las reglas: **ningún navegador la escribe**
  (la escribe el servidor o `npm run alta`). Se cerraron además dos huecos que esa lista habría abierto
  (crear un perfil con campos libres, y editar `rol`/`condominio_id` de un perfil).
- Verificado: reglas 160 (4/4 mutaciones), bot 174 (5/5 mutaciones), interfaz 9/9 en navegador real.
- **Pendiente**: carga masiva de residentes/teléfonos (otro PR), App Check, Vercel Pro. **Antes de
  usarlo con un cliente real hay que republicar `firestore.rules`** (cambiaron).

### 11-dic-2026: el bot de WhatsApp de CondominioAquí, en Vercel (Firebase sigue en Spark)

- Código en `condominioaqui/bot/` (funciones serverless de Vercel, **sin Render, sin Cloud Functions,
  sin Blaze**). Guía, variables y plantillas en `condominioaqui/bot/LEEME.md`; porqué en
  `ARQUITECTURA.md` §14. El bot de Render de TuMuniAquí **no se tocó**.
- Sin disparadores de Firestore (Spark no los tiene): la app llama `POST /api/notificar` tras cada
  escritura (`src/services/notificarService.js`) y `/api/barrido` recupera lo perdido.
- Avisos: reporte recibido, reporte resuelto, cobro emitido, comprobante aprobado/rechazado. Webhook
  con ticket, "mis reportes", IA con tope de gasto (`IA_TOPE_USD_MES`) y menú de botones de respaldo.
- Verificado: 143 pruebas del bot, e2e de los `api/*.js` reales (11/11), pruebas de la app.
  **No verificado**: Vercel real (cuerpo crudo para la firma, reescrituras, cron), Meta, Firebase
  real, respuesta real de Claude.
- **Te toca a ti**: proyecto en Vercel (Root `condominioaqui/bot`), variables de entorno, variable de
  GitHub `VITE_URL_BOT`, número/token en Meta, las 5 plantillas, registrar el webhook, republicar reglas.
- Los avisos de cobro solo salen si la unidad tiene `contacto_whatsapp` (no hay pantalla todavía).

**Lo que nunca se probó:** el producto entero está compilado pero jamás habló con una base de
datos real. Lo primero que aparezca al conectarlo será probablemente un campo que falta en las
reglas o un índice que Firestore pide crear. Es lo normal, pero no está verificado.

---

**Lo anterior (30-ago): Mercado Público quedó operativo.** La red de las sesiones dejó de
bloquear las APIs externas, la integración se fusionó a main después de una semana varada en
una rama, y la inscripción como proveedor ya está hecha. Detalle en §49 y en la sección
"La sesión del 30-ago" al final de este archivo.

La app funciona y está en producción: https://app-incidencias-urbanas.web.app/licanten
**Y desde el 26-ago la IA está encendida.** Las secciones están en orden cronológico, así que
lo más reciente está más abajo: busca los títulos con fecha **26-ago**.

Otros dos documentos que se escribieron para no volver a calcular ni buscar lo mismo:
`docs/COSTOS-IA.md` (cuánto cuesta la IA) y `docs/PLATAFORMAS.md` (de qué servicios depende
todo esto, con sus paneles).

---

## 🏢 10-dic-2026: CondominioAquí — gastos comunes hechos, y el plan de las otras dos funciones

El usuario pidió tres funciones para CondominioAquí. **La primera está hecha y verificada;
las otras dos están diseñadas, sin código.** Todo en `condominioaqui/docs/PLAN-FUNCIONES.md`.

**Gastos comunes (hecho).** El administrador genera los cobros del mes para todas las unidades
(con carga de montos desde Excel), registra pagos y aprueba o rechaza comprobantes; el residente
consulta su estado de cuenta y sube su comprobante, **sin cuenta**, con un código de su unidad.
Lo que condiciona todo: el residente no tiene identidad, así que la deuda de un hogar solo se
protege con un **código aleatorio de 12 símbolos en la ruta del documento** — nunca el número
de departamento. Detalle y límites aceptados en `condominioaqui/docs/ARQUITECTURA.md` §11.
Verificado con 98 pruebas de reglas contra el emulador, 27 mutaciones de las reglas (todas
detectadas) y un recorrido completo en navegador real (residente, administrador, comité,
conserjería: 17 de 17 pasos).

**Lo que te toca a ti, antes de dar la función por lista** (no se puede hacer desde una sesión):

1. **Publicar `condominioaqui/firestore.rules` y `firestore.indexes.json`.** El merge publica
   el sitio pero **no** las reglas: hasta que las publiques, la pantalla nueva abre y Firestore
   rechaza todo. No rompe nada existente, solo agrega. (`npm run reglas`, o pegar el archivo en
   la consola de Firebase.)
2. **Habilitar PDF en el preset de Cloudinary** si quieres que los comprobantes puedan ser PDF
   (las fotos funcionan sin tocar nada).
3. En el panel: **Gastos comunes → Unidades y códigos → Crear códigos**, y entregar a cada
   propietario su enlace (hay botón de WhatsApp). Los códigos son contraseñas.

**Decisión pendiente para la etapa 3 (demo guiado):** ¿crear un proyecto de Firebase aparte para
el demo? Se recomienda: el plan gratuito da 50.000 lecturas al día **compartidas por todo el
proyecto**, y un demo público las gastaría en minutos y dejaría sin servicio a un condominio real.

**Dos cosas viejas que aparecieron de paso y no se tocaron:** la barra del residente enlaza
`/transparencia`, que no tiene ruta (pestaña muerta); y el panel del Comité no tenía ningún
enlace hacia Cumplimiento (se le agregó uno a Gastos comunes, no a Cumplimiento).

---

## 🎉 El Alcalde de Licantén aceptó el proyecto (11-ago-2026)

**Licantén es cliente.** Esto cambia el orden de todo lo que sigue: lo que era "pendiente para vender" ahora es **pendiente para operar**, y tiene un municipio real esperando del otro lado.

Se aceptó viendo **solo lo que funciona de verdad**. En la reunión no se prometió la alerta de emergencia al Alcalde ni el aviso de "cuadrilla asignada" — quedaron dichas como "en desarrollo" y "próxima etapa". **No hay deuda contraída**: lo que se entregue de acá en adelante suma, no rescata. Conviene no romper eso.

Lo primero que hay que resolver, en este orden, está en **"Pendiente para operar"** más abajo. El resumen: la tarjeta (el bot corre en plan Free sin SLA y ahora hay un municipio dependiendo de él), las 16 coordenadas de sectores que faltan, y la alerta de emergencia, que ahora tiene fecha de vencimiento porque se dijo "próximas semanas".

---

## El sistema está operativo de punta a punta

**Verificado el 11-ago a primera hora**: Meta aprobó las dos plantillas durante la noche y **los 4 avisos que estaban esperando salieron solos**. Un reporte creado a las 02:04 de hoy también recibió su aviso, o sea que la cadena completa funciona en vivo: el vecino reporta → le llega el WhatsApp → el funcionario ve el reporte con su foto → el vecino puede consultar por WhatsApp.

Lo que **no existe** todavía, y no se debe prometer:

- **La alerta de emergencia al WhatsApp del Alcalde** (§32/§39.3). Es la función más vendedora de la propuesta comercial y no está implementada. Necesita un listener nuevo **y** una plantilla aprobada.
- **El aviso de "cuadrilla asignada"** (§42): el código está listo, apagado tras la variable `WHATSAPP_TEMPLATE_ASIGNACION`. Falta crear la plantilla `ticket_asignado` en Meta (el texto está guardado en §42) y poner esa variable en Render.

---

## Antes de firmar el segundo municipio

Los textos de WhatsApp son de **un solo municipio**: las plantillas dicen "Municipalidad de Licantén" adentro y los links van fijos a `/licanten`. Los listeners sí son multi-municipio. Hay que parametrizar el nombre y los links antes del cliente 2 — **ver §44**, que además explica que el límite de 2 números de Meta se levanta con la verificación de negocio.

---

## Para vender (al siguiente municipio — con Licantén ya funcionó)

- **`docs/PAUTA-REUNION-ALCALDE.md`** — guion de 20 minutos con tiempos, frases textuales, objeciones y links en orden. **Probado y ganado el 11-ago con el Alcalde de Licantén.** La idea que lo ordena: al Alcalde no se le vende una app para vecinos, se le vende su panel de control.
- **`docs/KIT-DIFUSION.md`** — material de la semana 5 listo para que publique la municipalidad: afiche con QR, publicaciones de Facebook, mensaje para juntas de vecinos, cartel del mesón, guion de radio y video del Alcalde.
- **`docs/PROPUESTA-COMERCIAL-NOTAS.md`** sección 1 — lo que la propuesta promete y todavía no se puede cumplir. Leerla antes de enviarla.

**Cuentas**: `contacto@alcaldelicanten.com` abre Licantén real (6 reportes). El correo personal (`luis.ogonzalez.30@gmail.com`) abre el tenant **demo**, que quedó preparado para presentaciones (§43): 101 reportes, 3 sectores, calificaciones, y el nombre "Municipalidad de Licantén (demostración)". Desde el 11-ago el demo además tiene el mapa bien centrado sobre el pueblo y **sin RUT ni teléfonos de personas reales** (§43.1, §43.2).

---

## Lo que se cerró el 11 de agosto, antes de la reunión con el Alcalde

- **El mapa apuntaba al lugar equivocado** (§43.1). La coordenada de "Licantén (centro)" estaba 6,5 km al oeste del pueblo, en el campo, y marcada como confirmada. Antes de arreglarla, **5 de los 6 reportes de Licantén caían "fuera de sectores"**. Eran **cuatro** cosas separadas: la coordenada del sector, una **copia** de esa coordenada en `preparar-demo.mjs`, el `centro_mapa` de cada tenant (que decide dónde abre el mapa y no se arregla solo), y los 48 reportes del demo ya sembrados sobre los potreros. Todas corregidas.
  El primer intento de mover los 48 **falló en silencio** y el chequeo lo dio por bueno — escribió en las claves equivocadas. Lo pilló el usuario mirando el mapa. Está contado en §43.1 y el aprendizaje quedó abajo, en "Cómo empezar la próxima conversación": vale para cualquier script que escriba en Firestore.
- **Fuera los datos personales del demo** (§43.2): 13 RUT y 25 celulares de personas reales, borrados con `FieldValue.delete()`. Respaldo en `backups/incidencias-antes-de-corregir-2026-08-11.json`.
- **Pauta de la reunión actualizada**: los avisos por WhatsApp salieron de la tabla "NO prometer" —Meta aprobó anoche y están saliendo— y pasaron a ser demo en vivo del Minuto 3-5. Es el mejor momento del guion: reportas desde el celular y el aviso llega delante del Alcalde.

## Lo que se cerró el 10 de agosto (todo desplegado y verificado)

- **Las fotos del vecino llegan al funcionario** (§38). Reglas desplegadas; confirmado con un reporte real.
- **No se crean más "reportes fantasma"** (§40), y los **23 huérfanos** que había quedaron borrados (respaldo en `backups/tickets-huerfanos-2026-08-10.json`).
- **Frontend publicado**: buscador de direcciones (§37), panel del Alcalde (§36) y **páginas legales** (§35), que llevaban una semana sin publicarse.
- **El bot conversacional funciona** (§41): el webhook quedó montado, la app publicada en Meta, y el vecino ya recibe respuesta. Escribirle *"mis reportes"* devuelve su lista, identificándolo por el teléfono desde el que escribe.
- **Menú de 3 botones tocables** (§41.5) para cualquier mensaje que el bot no entienda — nació de la primera prueba real, donde el corrector del teléfono convirtió "mis reportes" en "mía reportes".
- **Aviso de "cuadrilla asignada"** programado y apagado hasta que exista su plantilla (§42).
- **Tenant de demostración presentable** (§43), sin inventar un solo dato sobre Licantén.

---

## Si vas a hablar de WhatsApp, lee §39 antes que §23 o §32

> ✅ **Resuelto el 11-ago-2026.** Meta aprobó las dos plantillas durante la noche y los avisos están saliendo: los 6 reportes de Licantén tienen el suyo enviado. Lo que decía este recuadro hasta ayer —que las plantillas estaban "En revisión" y Meta rechazaba todo con el error engañoso `132001`— quedó atrás, pero el diagnóstico sigue en §39.5 por si se repite al crear la próxima plantilla. Lo que hay que recordar de ahí: **el error habla de nombre e idioma cuando el problema es el estado de la plantilla**, no hay nada que arreglar en el código, y tras la aprobación conviene **reiniciar el servicio en Render** para que los pendientes reintenten solos.

El bot **ya no es** el no oficial (Baileys) que describen esas dos secciones: está migrado a la **Cloud API oficial de Meta** y corre en Render, no en tu PC. El riesgo de que Meta bloqueara el número **está cerrado**. Eso nunca se había documentado, y §21/§23/§27 más la propuesta comercial seguían describiendo el bot viejo — por eso se escribió §39, que es lo único verificado contra el código y contra producción.

**Funciona y está verificado**: aviso al vecino cuando entra su reporte (`alerta_nuevo_ticket`) y cuando se resuelve (`ticket_resuelto`). Todos los reportes desde el 1 de agosto tienen su aviso enviado.

**Se perdió en la migración**: la alerta de emergencia al Alcalde (§32), el aviso de "cuadrilla asignada", y "mis reportes" — esta última **ya se repuso** el 10-ago (§41). Las otras dos siguen sin existir: sus campos se escriben en cada reporte pero **ningún código los consume**, así que configurar `whatsapp_alcalde` no enciende nada.

Los textos aprobados de las dos plantillas quedaron guardados en §39.2 (el texto real vive en Meta, así que si lo editas allá, actualiza esa sección).

---

## Despliegue automático: funcionando (21-ago-2026)

Se configuró de punta a punta y **está publicando**. Al abrir o actualizar un PR
sube una vista previa a una URL temporal y la deja como comentario; al hacer
merge a `main` publica en producción. Guía clic por clic, sin terminal, en
**`DESPLEGAR.md`**.

| Pieza | Estado |
|---|---|
| Cuenta de servicio `github-desplegador` en Google Cloud | ✅ creada |
| Roles `Firebase Hosting Admin` + `Cloud Run Viewer` en IAM | ✅ concedidos |
| Secreto `FIREBASE_SERVICE_ACCOUNT` en GitHub | ✅ creado |
| Los 8 secretos `VITE_*` en GitHub | ✅ creados |
| Vista previa publicándose sola en el PR #3 | ✅ verificado |
| Merge a `main` → producción | ✅ **ejecutado y verde** (24 y 25-ago) |

Esa última fila decía "nunca se ha ejecutado todavía" y quedó desactualizada:
el 24-ago hubo dos publicaciones a producción por esta vía, las dos exitosas, y
el 25-ago salió la tanda de IA (§48). El flujo ya no es teórico.

Lo que sí sigue siendo cierto: **desde estas sesiones no se puede mirar el sitio
publicado**, solo leer el código y las corridas de Actions. Que el despliegue
diga "success" quiere decir que Firebase recibió los archivos, no que la
pantalla se vea bien. Esa comprobación sigue siendo tuya.

### Tres diagnósticos equivocados que costaron vueltas

Valen más que el resultado, porque los tres fallaban en silencio.

**1. Un build verde NO prueba que los `VITE_*` existan.** Se dio por hecho que
estaban configurados porque el paso "Compilar" pasaba. Es falso: Vite no falla
cuando falta un `VITE_*`, lo reemplaza por `undefined` y compila igual. Los ocho
estaban vacíos. Ese razonamiento erróneo llegó a quedar escrito acá y en
`DESPLEGAR.md`, mandando al usuario a saltarse un paso que sí hacía falta.

**2. Sin esos valores el sitio se publica y queda muerto, sin ningún error a la
vista.** `firebase.js` llama a `getAuth(app)` al evaluarse el módulo; con la
configuración vacía lanza `auth/invalid-api-key` durante la cadena de imports,
antes de que `main.jsx` ejecute una línea. Y como el `#carga-inicial` de
`index.html` vive dentro de `#root` y solo desaparece cuando React lo reemplaza,
el vecino ve el logo girando **para siempre**. La CI, verde.

Arreglado por los dos lados: el flujo comprueba los ocho antes de compilar y
falla nombrando los que falten (sin imprimir valores), y `main.jsx` importa
`App` de forma dinámica para poder atrapar el error y mostrar una pantalla que
explica que el problema es del servidor, con los números de emergencia visibles.

**3. Un 403 de Google significa que el secreto está BIEN.** Cuando la cuenta de
servicio existía pero sin roles, el error era
`This account is missing the following required permissions`. Para llegar ahí la
credencial tuvo que leerse y autenticarse. Cuando el secreto de verdad falta, el
error es otro: `Input required and not supplied: firebaseServiceAccount`, en 0
segundos, sin contactar a Google. Confundirlos lleva a rehacer un secreto que
estaba correcto.

### Un dato que se descubrió por ir a la fuente

El bucket es `app-incidencias-urbanas.firebasestorage.app`, **no**
`.appspot.com`. Se había supuesto lo segundo por costumbre; el valor real salió
de la consola de Firebase. Con el supuesto, las fotos habrían fallado sin dar un
error claro.

### La regla que sigue vigente

Trabajando desde Claude Code **en la nube** no existen `.env` ni
`serviceAccountKey.json` —están en `.gitignore` a propósito— y el proxy bloquea
el dominio del sitio. **Si la sesión no puede desplegar ni abrir el sitio,
decirlo en el primer mensaje, no al final.** Eso costó varias idas y vueltas con
el usuario, que revisaba el sitio y lo veía idéntico.

Ahora hay salida: la vista previa del PR se publica sola y el usuario la abre
desde su lado. La revisión visual sigue siendo suya — desde la nube no se puede
ver el sitio publicado, solo leer código y registros.

**Alternativa que evitaría los 8 secretos**: esos valores **no son secretos** —
viajan dentro del JavaScript que descarga cualquier visitante, y lo que protege
los datos son las reglas de Firestore. Se pueden commitear como
`.env.production` y sacar del workflow. Se le ofreció al usuario y prefirió no
decidirlo; **queda como opción abierta, no como pendiente**.

---

## El contexto ahora se carga solo, y la red dejó de mentir (24-ago-2026)

Dos cosas que arreglan el mismo problema de fondo: cada conversación arrancaba sin saber de
qué se estaba hablando, y cada una volvía a tropezar con el mismo muro.

**`CLAUDE.md` en la raíz** (PR #10 y #11). Claude Code lo lee solo al inicio de *toda* sesión
que se abra sobre este repositorio, en cualquier dispositivo, sin que haya que pedirlo. Fija
el orden de lectura, advierte que `ESTADO_PROYECTO.md` no se lee entero, deja escrito que
Licantén está en producción, que este repositorio es **solo TuMuniAquí** —los otros frentes
viven aparte— y que lo que se queda en una rama sin fusionar es invisible para las demás
sesiones.

**La red de los entornos quedó abierta.** Estaba en `Trusted`, que bloquea el dominio de
producción: un `curl` devolvía `000` y *parecía* el sitio caído. Ahora está en `Custom` con
los quince dominios del proyecto, en **los dos entornos** (`Default` y `diseño`). La lista y
los pasos quedaron en `CLAUDE.md` por si hay que rehacerlo.

Con eso se desbloquea también **Integración API Chile Compras**, que llevaba dos días
detenida esperando exactamente esto.

**Verificado contra producción el 24-ago a las 16:30 UTC**, ya con la red abierta: app,
demo, portal de consulta, PWA, landing y bot responden; el bot reporta `ok: true` sin
problemas y 65 horas en pie; certificados con 29 días. Y lo que más importaba: **el bundle
publicado lleva la configuración de Firebase incrustada**. Es el fallo silencioso de §39 —si
esa variable llega vacía el sitio se publica igual, la CI queda verde y el vecino se queda
mirando la pantalla de carga—; se comprobó por contraste, porque compilar sin `.env` produce
`apiKey:void 0` y producción no lo tiene.

**Un detalle que va a confundir**: `npm run revisar` puede seguir diciendo "la red bloquea el
dominio" en una sesión que arrancó *antes* del cambio. `curl` sale por el proxy y `fetch` de
Node va por otro camino, que conserva la lista con la que arrancó la sesión. En una sesión
nueva funciona completo. No es un error del script.

---

## Qué guarda cada rama, para poder archivar las conversaciones (24-ago-2026)

La barra lateral se llenó de conversaciones y conviene ordenarla. Antes de hacerlo, esto:

**Archivar, no borrar.** Archivar las esconde de la lista y se puede deshacer. Borrar elimina
la conversación y sus datos de forma **permanente**. Y ojo: **el historial de un chat no lo
puede recuperar nadie**, tampoco Claude en otra sesión — de las demás conversaciones solo se
ve el título, el estado y la rama. Lo que se pierde al borrar es el razonamiento, no el
código.

**El código está a salvo**: todas las sesiones de este repositorio empujaron su rama a GitHub
y las ramas sobreviven aunque la conversación desaparezca. Se recupera cualquiera con
`git checkout claude/<rama>`.

| Rama (`claude/…`) | Qué guarda | Último commit | Estado |
|---|---|---|---|
| ~~`chile-compras-api-integration-b4zcip`~~ | Integración con la API de Mercado Público (+1.131 líneas, `docs/MERCADO-PUBLICO.md`) | 22-ago | ✅ **En main** (30-ago). Era ancestro de `vrgedr`, entró con ella |
| ~~`mercado-publico-verification-vrgedr`~~ | Lo anterior más 2 commits: la moneda de cada orden (4.126 UF no son $4.126) y el Convenio Marco | 22-ago | ✅ **Fusionada a main** el 30-ago (§49). Ya no hay nada que rescatar acá |
| `tumuniaqui-pdf-report-c7ubr7` | El informe de producto y tecnología para publicar en **Acquire.com**, con PDF armado (`docs/acquire/`) | 22-ago | Sin fusionar |
| `organize-project-folders-iiwdbv` | Organizador de carpetas: `scripts/organizar-claude.ps1` y `.sh` | 23-ago | Sin fusionar. Esperaba que corrieras el script que mueve los secretos |
| `web-automation-daily-9am-g2y52n` | 10 líneas en `LEEME.md`: cómo correr la revisión desde PowerShell | 24-ago | Sin fusionar. Lo demás de esa sesión ya entró en el PR #9 |
| `remove-unnecessary-folders-sb79yn` | **Borra `functions/`** (−3.063 líneas): Cloud Functions nunca desplegadas que duplicaban el bot | 16-ago | Sin fusionar. Conviene comprobarlo antes de fusionar algo que elimina |
| `tienda-shopify-v3-v8des8` | Investigación de producto y ficha para Shopify (`tienda-shopify/`) | 05-ago | Sin fusionar. **No es TuMuniAquí**, ver el alcance en `CLAUDE.md` |
| `nueva-skill-instalada-rlmxjb` | **Centinela TA**, plataforma de Transparencia Activa: 87 archivos, +10.810 líneas | 15-ago | **PR #2 abierto**. Tampoco es TuMuniAquí |
| `retomar-aqui-md-9f2ccr` | Un retoque suelto de este mismo archivo | 21-ago | Sin fusionar, resto de una tanda ya publicada |

**Las conversaciones de `cosas2` y `kpop` son distintas**: no tienen repositorio asociado, así
que lo único que existe de ellas es el chat. Ahí borrar **sí** es pérdida total y no hay nada
que rescatar después. Sacar lo que sirva antes de tocarlas.

---

## La IA está encendida y funcionando (26-ago-2026)

**`/ia/estado` responde `{"activa":true}` y los ocho sistemas están verdes.** Las cinco
funciones corren en producción: sugerencia de categoría mirando la foto, desempate de
duplicados entre categorías distintas, bot conversacional, transcripción de notas de voz
(apagada aparte, ver abajo) y resumen narrado de la Cuenta Pública.

El detalle técnico está en **§48**. El costo, en **`docs/COSTOS-IA.md`**: en el escenario
realista para Licantén (100 reportes/mes) son **~$5.000 al mes**, un 1% de las 12 UF del plan
Comuna. Es pago por uso, sin suscripción.

### Lo que hay que entender del diseño

- **La IA propone, las tablas deciden.** Nunca devuelve gravedad ni departamento: solo la
  categoría, y §7/§8 siguen derivando el resto. Un municipio puede defender una tabla ante el
  concejo; no puede defender "el modelo decidió". Además la categoría se valida contra el
  catálogo real: una que no existe se descarta y no llega a Firestore.
- **Si se quita la clave, todo vuelve solo al comportamiento anterior**, sin caerse. El vecino
  elegiría su categoría a mano y el bot mostraría su menú de botones (§41.5).
- **El costo tiene techo puesto en código**: tope de gasto mensual que apaga la IA sola
  (persistido en `configuracion/ia_gasto`, para que sobreviva a los reinicios), tope de turnos
  por conversación, y límite por IP en los endpoints públicos.
- **En el bot, el orden de resolución no cambió.** Un número de ticket y "mis reportes" siguen
  siendo deterministas y gratis; la IA solo cubre lo que antes caía en el menú de "no te
  entendí". Por eso cuesta bastante menos de lo calculado.

### Lo único que sigue apagado, a propósito

**La transcripción de notas de voz.** Claude no acepta audio, así que necesita otro proveedor
(`OPENAI_API_KEY`, variable aparte). Eso significa un tercero más recibiendo **la voz de los
vecinos**, que es el dato más sensible de todo el sistema. Antes de encenderla hay que sumarlo
a la política de privacidad (§35.2), que además sigue esperando revisión de abogado.

### Lo que falta, y es tuyo

**Probarla con los ojos.** Desde estas sesiones no se puede mirar la pantalla. Dos pruebas de
un minuto:

1. Reportar algo eligiendo **a propósito la categoría equivocada** — en el Paso 3, al subir la
   foto, debería aparecer el aviso proponiendo la correcta.
2. Escribirle al WhatsApp del municipio algo que **no** sea un número de ticket ("¿cuándo
   arreglan la luz de mi calle?"). Antes salía el menú de botones; ahora debería contestar.

---

## Dos días que costó encender la IA, y por qué vale leerlo (25 y 26-ago-2026)

El código estuvo listo el 25 y funcionaba. Lo que costó fue el despliegue, y ninguna pista
apuntaba a la causa.

**Render venía desplegando el bot desde `claude/retomar-aqui-md-9f2ccr`**, una rama de trabajo
del 21-ago que nunca se fusionó y a la que le faltaban **1.338 líneas** del bot, incluidos los
tres archivos de IA. Render hacía su trabajo perfecto: traía el último commit… de la rama
equivocada.

**Eso era más grave que la IA apagada**: producción se desplegaba desde una rama sin fusionar,
así que nada de lo que entraba a `main` llegaba al bot, y cualquiera que hubiera seguido
trabajando en esa rama habría publicado sin que nadie lo revisara. Corregido apuntando el
servicio a `main`.

**Los tres espejismos que hicieron perder tiempo** (el caso completo, en `DESPLEGAR.md`):

1. `/salud` decía `ok: true` y `/` decía `Status: OK`. El servicio estaba sano — lo que estaba
   mal era *qué versión* corría, y ninguna de esas pantallas lo dice.
2. Guardar una variable de entorno **reinicia** el servicio. Eso hizo que el contador bajara a
   4 minutos y pareciera que el deploy había funcionado. No había traído código nuevo.
3. El servicio **no aparece** en la lista principal de Render: está dentro de `My project` →
   `Production` → `ProyectoMuni`. Los `centinela-ta-*` que se ven sueltos son de otro proyecto.
   Por eso el primer Deploy se hizo sobre el servicio equivocado.

**El dato que sí sirve para diagnosticar** es `minutosArriba` en `/salud`: si no baja a cerca
de cero, no hubo despliegue ni reinicio; si baja pero la ruta nueva sigue en 404, hubo reinicio
sin código nuevo — y ahí hay que mirar la rama.

---

## Tres cosas que este documento decía y eran falsas (26-ago-2026)

Se descubrieron mirando el panel de Render y el código, no de memoria. Conviene tenerlo
presente: **este archivo se desactualiza**, y creerle sin verificar cuesta caro.

| Decía | Es |
|---|---|
| "El bot corre en Render **plan Free, sin SLA**" — era el pendiente #1 | **Plan Starter**, pagado. Ese riesgo ya no existe. Firebase sí sigue en Spark |
| "El merge a `main` **nunca se ha ejecutado**" | Ya había corrido en producción desde el 24-ago |
| El bot se publica **a mano** en Render | `Auto-Deploy` está en **On Commit**: ahora que apunta a `main`, se actualiza solo |

---

## Lo que se limpió de paso (26-ago-2026)

**Google Maps no se usaba y se borró.** El proyecto arrastraba la dependencia
`@googlemaps/js-api-loader`, un `src/utils/googleMapsLoader.js` completo y la variable
`VITE_GOOGLE_MAPS_API_KEY` — nada de eso lo importaba ningún componente. Los mapas siempre
fueron Leaflet con OpenStreetMap y ArcGIS, y el buscador de direcciones siempre fue Nominatim.

No hace falta pagar ninguna API key de Google Maps. Se borró en vez de solo anotarlo porque el
archivo estaba bien escrito y era creíble: alguien podía "terminar de conectarlo" y encender un
cobro que el proyecto no necesita.

**`docs/PLATAFORMAS.md`** (nuevo) — el inventario de todas las plataformas de las que depende
la producción, con su panel y cuáles cuestan plata. Es lo primero que se busca cuando algo se
cae y nadie se acuerda de dónde vive.

---

## Te toca a ti (bloqueado sin tu acción)

1. ~~Desplegar las reglas~~ — ✅ hecho el 10-ago.
2. ~~Desplegar el frontend~~ — ✅ hecho el 10-ago: §35 a §37 y §40 están en línea.
3. ~~**Revisar el PR #3 y hacer merge**~~ — ✅ **fusionado el 21-ago** (commit `7015e78`, "Publica el rediseno, el costeo y el despliegue automatico"). Este punto siguió pidiendo una acción ya hecha durante cinco días; se comprobó el 26-ago contra `main`. El rediseño, el mapa de calor, el PDF gerencial, la compresión de fotos, las páginas legales y los sectores reales están todos publicados.
4. ~~**Crear la variable `URL_BOT`**~~ — ✅ **hecho y verificado el 21-ago**. Quedó en `https://proyectomuni.onrender.com`. Costó dos vueltas porque esta misma guía pedía crearla "con algo como `https://tumuniaqui-bot.onrender.com`", una dirección inventada como ejemplo que se copió literal; **Render contesta 404 en cualquier subdominio suyo sin dueño, así que una URL inventada se ve idéntica a un servicio caído** y el vigilante estuvo 7 corridas avisando de una caída que no existía. De ahí salieron dos cambios (PR #7): un 404 ya no se reporta como "el bot reporta problemas" sino como "no existe /salud en esa dirección", y se puede probar una dirección antes de guardarla con el campo `url_bot` en Actions → Vigilar el servicio → Run workflow, sin tocar el aviso real.

   **El ciclo completo quedó demostrado en producción**: la corrida 9 revisó el sitio (200) y `/salud` del bot (200, sano) y **cerró sola el aviso #6**. El vigilante corre cada 30 minutos y avisa por issue, que GitHub reenvía por correo.
5. **Confirmar que el índice `(municipio_id, estado, categoria, fecha_creacion)` de `tickets_publicos` quedó Habilitado** en <https://console.firebase.google.com/project/app-incidencias-urbanas/firestore/indexes>. El usuario confirmó el 21-ago que quedó **Habilitado** (no se pudo verificar desde la sesión: sin credenciales de Firebase; el bloqueo del proxy ya no aplica desde el 24-ago). **Ya no es bloqueante**: `buscarActivosPorCategoria` degrada sola si el índice falta, así que la app funciona igual; sin él simplemente sigue usando la ventana del mapa y la detección de duplicados queda menos precisa. Si aparece como fallido o no existe, se recrea con `npm run desplegar:reglas` o a mano desde esa misma pantalla.
6. **Confirmar las 16 coordenadas de sectores que faltan**: `node scripts/configurar-sectores.mjs licanten --revisar` da un link de Google Maps por sector, menos de un minuto cada uno. Los 3 confirmados ya quedaron cargados el 11-ago (y con la coordenada del centro **corregida**, ver §43.1). Mientras las otras 16 no estén, sus incidencias se agrupan en "Fuera de los sectores definidos" y el buscador de direcciones sigue sin su fuente local, la que funciona sin internet (§37.3).
7. **Correo de datos personales del municipio**: `node scripts/configurar-contacto-datos.mjs licanten <correo@municipalidad>`. Está vacío, así que las páginas legales mandan al vecino a la Oficina de Partes.
8. **Revocar la cuenta `TERRENO` del bot viejo** si sigue en `usuarios_municipales`: nadie la usa y tiene permiso de escritura en producción. El bot actual usa cuenta de servicio.
9. **Confirmar visualmente** que el PDF de la Cuenta Pública sale bien paginado — requiere login al panel del Alcalde, no tengo acceso.
10. **Tarea programada del respaldo diario** en Windows: nunca confirmaste si la creaste (§25).
11. **WhatsApp del Alcalde**, si algún día se repone la alerta: `node scripts/configurar-whatsapp-alcalde.mjs licanten +569XXXXXXXX`. Hoy guardar el número no sirve de nada por sí solo (§39.3).
12. ~~**Encender la IA**~~ — ✅ **hecho y verificado el 26-ago**: `/ia/estado` responde
    `{"activa":true}`. Falta lo único que no se puede hacer desde una sesión: **probarla con los
    ojos**. Dos pruebas de un minuto:
    1. Reportar algo eligiendo **a propósito la categoría equivocada**, y ver si en el Paso 3,
       al subir la foto, aparece el aviso proponiendo la correcta.
    2. Escribirle al número del municipio algo que **no** sea un ticket ("¿cuándo arreglan la
       luz de mi calle?"), y ver si contesta en vez de mostrar el menú de botones.

    La transcripción de audios sigue apagada aparte (`OPENAI_API_KEY`) y **no conviene
    encenderla todavía**: manda la voz de los vecinos a un tercero y eso hay que declararlo
    antes en la política de privacidad (§48.6 y §48.6.b).

---

## Pendiente para operar, ahora que hay cliente (§27 tiene la lista completa)

Reordenado el 11-ago tras la aceptación. Antes esta lista era "lo que falta para vender"; ahora hay un municipio real usando el sistema, así que los tres primeros puntos son riesgo operativo, no comercial.

1. ~~**La tarjeta**~~ — ✅ **resuelto, al menos en Render**. Se comprobó el 26-ago en el panel: el servicio `ProyectoMuni` está en **plan Starter** (0,5 CPU, 512 MB), no en Free. Este documento decía "plan Free, sin SLA" y llevaba tiempo desactualizado. **Firebase sigue en Spark** (cuota gratis compartida), así que lo del plan Blaze y el dominio propio sigue pendiente — pero el riesgo más concreto, que el bot se apagara sin aviso con un municipio dependiendo, ya no está.
2. **Las 16 coordenadas de sectores que faltan.** Solo 3 de las 19 localidades existen en el panel. Los vecinos de Duao, La Pesca, Idahue y el resto van a reportar y sus incidencias caerán todas en "Fuera de los sectores definidos" — un hueco que en demo no se notaba y con operación real sí. Menos de un minuto por sector: ver el punto 3 de "Te toca a ti".
3. **Reponer la alerta de emergencias al Alcalde, que ahora tiene plazo.** En la reunión se dijo "en desarrollo, se activa en las próximas semanas", así que la frase ya corre. Es la función más vendedora de la propuesta (§3.3) y hoy **no existe**. Necesita un listener nuevo **y** una plantilla aprobada en Meta (con la API oficial no se puede mandar texto libre fuera de la ventana de 24 h).
4. **Limpiar los 6 reportes de prueba de Licantén.** Ya no es cosmética: en cuanto entren los reportes reales del municipio, las estadísticas del primer mes y la primera Cuenta Pública nacen contaminadas. Varios son pruebas tuyas y se notan (uno dice *"Reja rota"* pero está categorizado **Árbol caído**; otro es de **Linares**, otra ciudad). Ese primer caso es justamente el que la sugerencia de categoría (§48.3) ahora previene: mirando la foto habría propuesto corregirlo antes de enviarlo. Decidir cuáles borrar **antes** de que el municipio empiece a usarlo.
5. **El aviso de "cuadrilla asignada"** (§42). Se dijo "próxima etapa". El código está listo y apagado; falta la plantilla `ticket_asignado` en Meta y la variable en Render.
6. **El costo por mensaje de Meta.** Cada reporte genera al menos dos mensajes de plantilla, y ahora el volumen deja de ser hipotético. Verifica la tarifa vigente de mensajes de utilidad en Chile y métela en tus números: la propuesta dice "no hay cobro por cantidad de reportes", cierto para lo que le cobras al municipio, falso para lo que te cuesta a ti.
7. **Cómo facturas.** Ya tienes SpA y **ya estás inscrito como proveedor en Mercado Público** (confirmado por ti el 30-ago-2026). La frase de la propuesta (§9) pasó a ser cierta y se queda. Lo que falta es distinto y más fino: estar **hábil en ChileProveedores** y con los **rubros actualizados** en "Administración → Administrar rubros". Sin eso, Compra Ágil y Convenio Marco no te ven, aunque el cazador encuentre la oportunidad (`docs/MERCADO-PUBLICO.md`). Y emitir de verdad sigue pendiente.
8. **El acuerdo de tratamiento de datos.** Las páginas legales están escritas y publicadas (§35.2), pero falta que **las revise un abogado** y el acuerdo que la propuesta menciona. Con un municipio firmado, esto pasa de "conviene" a "corresponde".

~~Reponer "mis reportes"~~ — ✅ hecho el 10-ago (§41). ~~Política de privacidad y términos~~ — ✅ publicadas (§35.2). ~~Datos de prueba del demo~~ — ✅ 11-ago (§43.1, §43.2).

**Si vuelves a enviar la propuesta a otro municipio**, lee antes `docs/PROPUESTA-COMERCIAL-NOTAS.md` sección 1: es la tabla de lo que el documento promete y todavía no puedes cumplir.

---

## Dar de alta una municipalidad nueva

Los datos que hay que pedirle están en la conversación del 09-ago pero **no quedaron escritos como documento**. Resumen: nombre institucional, coordenadas del centro, dos colores hex, logo PNG, nombres de las cuadrillas (sin esto no se puede asignar nada), listado de sectores con un punto de referencia cada uno, y por cada funcionario nombre + correo + rol + departamento. Más el correo del encargado de datos personales y el WhatsApp del Alcalde. **No** hay que pedir categorías ni departamentos (vienen fijos) ni precios de materiales (se construyen solos con el historial).

**Ahora hace falta de verdad**: con Licantén aceptado hay que pedirle formalmente estos datos (cuadrillas, funcionarios con su rol, correo del encargado de datos personales, WhatsApp del Alcalde). Pedir en la próxima conversación que quede como `docs/ALTA-MUNICIPALIDAD.md`, en formato de formulario para enviar por correo, con el comando que corresponde a cada dato.

---

## Cómo empezar la próxima conversación

Para que salga barata, apunta a secciones en vez de pedir que lea todo:

> "Lee RETOMAR-AQUI.md y la sección §32 y §39 de ESTADO_PROYECTO.md. Quiero reponer la alerta de emergencia al WhatsApp del Alcalde."

Evita "lee ESTADO_PROYECTO.md completo": son ~40 mil tokens, el equivalente a veinte mensajes.

**Dos gotchas de esta máquina que van a aparecer** (§20 y §38.4): el **emulador de Firestore no arranca** acá (falla Netty al abrir un selector, con y sin sandbox), así que las reglas no se pueden probar localmente — lo que sí funciona es `npx firebase deploy --only firestore:rules --dry-run`, que las compila contra el proyecto real sin publicarlas. Y la API `firebaserules:test` de Google devuelve **403** con la cuenta de servicio del repo, que no tiene el permiso `firebaserules.rulesets.test`.

**Un método que valió la pena y conviene repetir**: cuando algo "no funciona en producción", comparar el ruleset **realmente desplegado** (se baja con la Rules API usando `serviceAccountKey.json`) contra `firestore.rules`, y leer las banderas reales de `incidencias` con el Admin SDK. Así se encontró el bug de las fotos y así se comprobó que las notificaciones sí salen. Está escrito en §38.2.

**La lección más cara de esta sesión, que vale para cualquier "no funciona en producción"**:
antes de buscar el bug, comprobar **qué versión está corriendo de verdad**. Dos días se fueron
en la IA apagada porque el servicio decía `ok: true` y parecía recién reiniciado, mientras
servía código de otra rama. Un servicio sano no es un servicio actualizado, y ninguna pantalla
de estado lo distingue sola — hay que mirar la rama y el commit desplegado.

**Y una trampa que ya costó una vez** (§43.1): al escribir en Firestore desde un script, usar **exactamente las claves que lee el frontend**. El campo `coordenadas` es `{ lat, lng }`; un script escribió `{ latitude, longitude }` "conservando el formato", los documentos quedaron con los dos pares, y el mapa siguió dibujando el viejo. Peor: el chequeo leía `latitude ?? lat`, o sea prefería la clave recién escrita, y dio todo en verde. **Un verificador que acepta más formatos que la aplicación no verifica nada.** Lo detectó el usuario mirando la pantalla. `scripts/verificar-presentacion.mjs` ahora exige `lat`/`lng` y falla si no están.

---

## Entrega ya armada

`Escritorio/TuMuniAqui-Entrega/` tiene las dos carpetas (app general y versión Licantén) con su LEEME y los links. Sin credenciales adentro, a propósito.

---

## La sesión del 30-ago — Mercado Público quedó operativo

Tres cosas, en orden de importancia.

**1. La integración está en main.** Llevaba desde el 22-ago en
`claude/mercado-publico-verification-vrgedr`, sin fusionar, o sea invisible para todas las
demás conversaciones. Son 1.416 líneas: `scripts/mercado-publico.mjs` (con `mp:verificar`,
`mp:activas`, `mp:historico`), `scripts/mp-directas.mjs`, tres módulos en `scripts/lib/` y
`docs/MERCADO-PUBLICO.md`. Detalle y conflicto resuelto en §49. La app compila después de la
fusión.

**2. La red ya no bloquea las APIs externas.** Lo que `CLAUDE.md` describe como "un muro
conocido" no aplica en las sesiones nuevas. Se probó corriendo el código, no leyendo la
documentación: `mp:verificar` conectó en 1,4 s. Ojo: la API contesta
`{"Codigo":203,"Mensaje":"Ticket no válido."}` a un ticket falso, con HTTP 200 — un 203 en el
cuerpo es la API viva, no la red caída. El ticket está en la variable de entorno
`MERCADOPUBLICO_TICKET` del contenedor, así que los scripts corren sin `.env`.

**3. Ya estás inscrito como proveedor.** Era la promesa #1 de
`docs/PROPUESTA-COMERCIAL-NOTAS.md`, la que obligaba a borrar una frase de la propuesta antes
de enviarla. Esa frase ahora es cierta y se queda; quedan cuatro promesas por resolver, no
cinco.

### Lo que te toca a ti

- **Estar hábil en ChileProveedores con los rubros actualizados.** No es lo mismo que estar
  inscrito, y es lo que exigen Compra Ágil y Convenio Marco. Rubro desactualizado = invisible
  para esos canales aunque el cazador encuentre la oportunidad. Es lo único que separa de
  poder postular al Convenio Marco.
- **El Convenio Marco de Desarrollo de Software cierra el 25-sep-2026.** Fue la oportunidad
  mejor puntuada (21) de las 24 que devolvió el cazador: catálogo sin licitar, dura 2-3 años,
  el canal de menor competencia para un proveedor chico. Es lo de mayor retorno de esta lista.
- **Correr `npm run mp:activas` cada pocos días.** Las licitaciones LE municipales de tramo
  chico cierran en 3 a 5 días y rotan rápido. Ningún script puede postular por ti: la API es
  de solo lectura y ofertar es un acto comercial con login.
- **Si quieres verificar la inscripción automáticamente**, hace falta el RUT de la SpA, que a
  propósito no está en el repositorio.

## CondominioAquí — auditoría del 10-dic-2026 (rama `claude/dreamy-ptolemy-zhsljk`, PR #27)

Probado en navegador real contra los emuladores (`npm run probar:reglas`; `npm run demo -- --emulador` crea condominio y usuarios `admin@/comite@/conserje@demo.cl`, clave `demo1234`).

**Corregido:** el reporte del residente no podía enviarse (`ticket.js` y `FormularioResidente.jsx` perdieron una línea de código al limpiar referencias; `vite build` no lo detecta, ESLint `no-undef` sí) · el login mandaba a `/dashboard`, ruta inexistente · Comité sin área veía 0 solicitudes · la IA apuntaba por defecto al bot de TuMuniAquí (ahora apagada sin `VITE_URL_BOT`) · botón bloqueado en StrictMode.

**Cerrado el 10-dic (segunda tanda, misma rama):** los 3 huecos de reglas (listado público de tickets acotado a activos con tope; ADMINISTRADOR escribe `personal`; campos inmutables en `update` de solicitudes y tickets) · promesas de WhatsApp fuera, teléfono y referencia opcionales, la referencia ya no viaja al ticket público · `UltimosReportes` fuera del flujo del residente · "Jefe de Área" → "Comité" (y Comité sin área disponible al crear usuarios) · `npm run alta` (condominio + primer Administrador, con enlace para elegir clave) · "Olvidé mi contraseña" en el login · íconos propios (`scripts/generar-iconos.py`), logo de Licantén eliminado · `npm run lint` con configuración en el repo. 25/25 pruebas de reglas; recorrido en navegador OK.

**Límite conocido de las reglas:** un residente sin cuenta puede listar los tickets ACTIVOS (con tope de 20) de cualquier condominio cuyo id conozca; el ticket público ya no lleva texto libre ni unidad. Cerrarlo del todo exige padrón cerrado.

**Sigue abierto (producto):** sin padrón cerrado · sin cobro · secretos `_CONDOMINIO`, reglas e índices desplegados, y usuario ADMINISTRADOR real sin verificar (esperan al usuario) · bot de WhatsApp sin portar · `docs/ARQUITECTURA.md` por actualizar.
