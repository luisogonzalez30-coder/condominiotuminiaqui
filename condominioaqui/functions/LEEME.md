# Funciones de CondominioAquí (Cloud Functions 2ª gen)

Reemplaza al bot de WhatsApp de Render (`whatsapp-api-oficial/`, de TuMuniAquí). Ya **no hay un
proceso encendido las 24 horas** ni auto-ping: cada aviso es un disparador de Firestore que corre
solo cuando algo cambia.

| Función | Se activa con | Qué hace |
|---|---|---|
| `avisoSolicitudCreada` | `solicitudes/{id}` nueva | WhatsApp "recibimos tu reporte" (si hay `contacto_residente` y el reporte tiene menos de 24 h) |
| `avisoSolicitudActualizada` | `solicitudes/{id}` pasa a `Resuelto` | WhatsApp "tu reporte quedó resuelto" |
| `avisoCobroCreado` | `gastos_comunes/{id}` nuevo | WhatsApp "nuevo gasto común" (si la unidad tiene `contacto_whatsapp`) |
| `avisoCobroActualizado` | comprobante aprobado o rechazado | WhatsApp "pago confirmado" / "no pudimos validar tu comprobante" + motivo |
| `webhook` | HTTP de Meta | El residente escribe y recibe: estado por número de ticket, "mis reportes", IA o menú de botones |
| `ia` | HTTP de la app | `/ia/estado`, `/ia/clasificar`, `/ia/duplicado`, `/ia/resumen` |
| `salud` | HTTP | Estado de los envíos, calculado desde el libro. 503 si algo anda mal |

## Cómo está armado

```
index.js            disparadores y funciones HTTP; arma las dependencias en la 1.ª invocación
src/entorno.js      secretos y parámetros
src/avisos.js       DECISIONES puras (¿se avisa?) + una sola función de ENTREGA para los 5 avisos
src/libro.js        avisos_whatsapp/{clave}: idempotencia, reintentos acotados y observabilidad
src/limites.js      deduplicación de webhooks y topes de ritmo, en Firestore (antes: memoria)
src/webhook.js      firma de Meta, ticket → "mis reportes" → IA → menú de botones
src/ia.js           Claude: clasificar, duplicados, resumen, conversación. Gasto mensual en Firestore
src/rutas-ia.js     CORS, tope por IP, tope de tamaño de foto
src/salud.js        diagnóstico desde el libro
src/plantillas.js   nombres y variables de las 5 plantillas de Meta
catalogo.json       COPIA GENERADA del catálogo de la app (node scripts/generar-catalogo-funciones.mjs)
```

### Qué reemplazó a qué

| En Render | Ahora |
|---|---|
| Banderas `notificado_whatsapp_*` dentro del reporte | Libro `avisos_whatsapp` (reserva atómica por evento) |
| `onSnapshot` permanente | Disparadores `onDocumentCreated` / `onDocumentUpdated` |
| Auto-ping cada 10 min | Nada: no hay nada que despertar |
| Contadores de `/salud` en memoria | `salud.js` lee el libro |
| Mensajes ya vistos y mensajes por minuto en memoria | `webhook_vistos` y `limites` en Firestore |
| Conversación de IA en memoria | `conversaciones_whatsapp` en Firestore (vence en 2 h) |
| Gasto de IA "fire-and-forget" | Se ESPERA la escritura: en serverless lo no esperado se congela al responder |

### Garantías que se mantienen

- Firma HMAC de Meta sobre el cuerpo crudo; sin firma válida no se procesa nada.
- Deduplicación de mensajes reenviados, también entre instancias distintas.
- La IA **solo elige una categoría**; área y gravedad salen del catálogo, y una categoría que no
  existe se descarta. Sin clave, sin saldo o con la API caída: menú de botones.
- Tope de gasto mensual (`IA_TOPE_USD_MES`, 10 por defecto; 0 = sin tope).
- Un aviso nunca se envía dos veces aunque Firestore entregue el evento dos veces.

## Probar

```bash
npm run probar:funciones        # 100 pruebas contra el emulador de Firestore
npm run probar:funciones:e2e    # emulador de Functions + Meta falso: los disparadores de verdad
```

Si el e2e falla con `upstream request failed` en un entorno con proxy de salida, es el
emulador de Firestore (Java) heredando el proxy: `e2e/ejecutar.js` ya corre sin esas variables.

## Desplegar (una sola vez la configuración, después un comando)

Requiere el **plan Blaze** (Cloud Functions y Secret Manager lo exigen). Pon una alerta de
presupuesto en Google Cloud (Facturación → Presupuestos y alertas).

```bash
cd condominioaqui
npx firebase use                              # debe decir condominioaqui-7be45
npm --prefix functions install

npx firebase functions:secrets:set WHATSAPP_TOKEN
npx firebase functions:secrets:set WHATSAPP_APP_SECRET
npx firebase functions:secrets:set WHATSAPP_VERIFY_TOKEN
npx firebase functions:secrets:set ANTHROPIC_API_KEY    # valor "apagada" si no quieres IA

npm run desplegar:funciones                   # la 1.ª vez pregunta WHATSAPP_PHONE_NUMBER_ID
```

La 1.ª vez Firebase activa varias APIs y puede fallar con un error de permisos de Eventarc: espera
unos minutos y repite. **La región de las funciones tiene que ser compatible con la de Firestore**
(`REGION` en `src/entorno.js`, hoy `us-central1`, que sirve para Firestore en `nam5`).

Parámetros opcionales (se pasan en `functions/.env.condominioaqui-7be45`): `URL_BASE`,
`WHATSAPP_API_VERSION` (confirma la vigente en Meta), `WHATSAPP_TEMPLATE_LANG` (`es_CL`),
`AVISO_CREACION_MAX_HORAS`, `IA_MODELO`, `IA_TOPE_USD_MES`, `IA_MAX_TURNOS`, `IA_ORIGENES_EXTRA`.

## Las 5 plantillas (se crean y aprueban en Meta; no se editan después)

Categoría **Utilidad**, idioma **Spanish (CHL)** (`es_CL`). Los textos exactos están en
`src/plantillas.js` (`textoEnMeta`) y hay una prueba que comprueba que cumplan las reglas de Meta
(variables correlativas, ninguna al inicio ni al final). Nombres: `ca_reporte_recibido`,
`ca_reporte_resuelto`, `ca_cobro_emitido`, `ca_comprobante_aprobado`, `ca_comprobante_rechazado`.

Editar el texto de una plantilla aprobada reinicia su revisión, y mientras está "En revisión" los
envíos fallan (error 132005): `/salud` lo mostrará como fallos sin envíos exitosos.

## Avisos de cobranza: qué falta para que salgan

Los disparadores y plantillas están listos. **El aviso solo sale si la unidad tiene teléfono**:
`cuentas_unidad/{código}.contacto_whatsapp`, formato `+569XXXXXXXX`. Hoy no hay pantalla para
cargarlo (se puede poner desde la consola de Firebase). Hasta entonces los cobros quedan en el
libro como `omitido: la unidad no tiene contacto_whatsapp`. Cuida el consentimiento: WhatsApp
exige que el destinatario haya aceptado recibir mensajes.

El aviso lleva el enlace al estado de cuenta **sin el código** de la unidad (el código es la
credencial de acceso y no debe viajar por un mensaje que podría llegar a un número equivocado).

## Limpieza opcional: TTL de Firestore

Las colecciones `avisos_whatsapp`, `webhook_vistos`, `limites` y `conversaciones_whatsapp` guardan
un campo `expira_en`. Para que Firestore las limpie solo: Firestore → TTL → crear política por
colección sobre `expira_en`. Sin eso solo se acumulan (son pocos documentos pequeños).

## Lo que NO se portó del bot de Render

- La transcripción de notas de voz (necesitaba una clave de OpenAI). Un audio recibe el menú.
- El aviso de "cuadrilla asignada". Es fácil de agregar con el mismo `entregar()` si se pide.
