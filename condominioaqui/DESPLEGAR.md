# CondominioAquí — crear el proyecto y publicarlo

Este producto **todavía no tiene proyecto de Firebase**. Sin él no hay base de
datos, no hay login y no hay sitio: la app compila pero no puede hacer nada.

Los pasos 1 a 5 se hacen **una sola vez** y son clics en el navegador — no se
pueden hacer desde una sesión de Claude, porque requieren tu cuenta de Google.
Del paso 6 en adelante todo es automático: al abrir un PR sale una vista previa,
y al fusionar a `main` se publica el sitio real.

> ⚠️ **Tiene que ser un proyecto NUEVO, distinto del de TuMuniAquí.**
> Las reglas de Firestore se despliegan **completas**, no como parche: publicar
> las de acá sobre el proyecto del municipio **borraría las suyas** y dejaría los
> datos de Licantén sin protección. No es un riesgo teórico, es lo que hace
> `firebase deploy --only firestore:rules`.

---

## 1. Crear el proyecto — ✅ HECHO (14-sep-2026)

El proyecto existe y su ID es **`condominioaqui-7be45`** (`condominioaqui` a secas estaba
tomado, así que Firebase le puso el sufijo). Ya está escrito en `.firebaserc` y en el
workflow, así que **no hay que configurar nada más por el ID**.

El sitio quedará en **<https://edificia.web.app>** (dirección principal). El mismo build también se
publica en <https://condominioaqui-7be45.web.app>, que sigue activo para no romper enlaces ya enviados.
Los dos sitios están en `firebase.json`; si agregas un dominio nuevo, autorízalo también en Firebase
Authentication → Configuración → Dominios autorizados, o el inicio de sesión falla ahí.

## 2. Encender las tres piezas

Dentro del proyecto recién creado:

| Pieza | Dónde | Qué elegir |
|---|---|---|
| **Firestore Database** | Compilación → Firestore Database → Crear base de datos | Modo **producción**. Ubicación: `southamerica-east1` (São Paulo) — es la más cercana a Chile |
| **Authentication** | Compilación → Authentication → Comenzar | Habilitar **Correo electrónico/contraseña**. Nada más: los residentes no tienen cuenta |
| **Hosting** | Compilación → Hosting → Comenzar | Solo llegar a la pantalla; el resto lo hace el workflow |

El **plan Spark (gratis) alcanza**. No hace falta tarjeta: las fotos van a
Cloudinary, no a Firebase Storage, justamente por eso.

## 3. Copiar la configuración web

1. Engranaje (⚙️) → **Configuración del proyecto**.
2. Abajo, en "Tus apps", toca el ícono **`</>`** (web).
3. Apodo: `CondominioAquí web`. **No** marques Hosting acá.
4. Firebase muestra un bloque `firebaseConfig` con seis valores. Son los que van
   al `.env` y a los secretos de GitHub:

```
apiKey             → VITE_FIREBASE_API_KEY
authDomain         → VITE_FIREBASE_AUTH_DOMAIN
projectId          → VITE_FIREBASE_PROJECT_ID
storageBucket      → VITE_FIREBASE_STORAGE_BUCKET
messagingSenderId  → VITE_FIREBASE_MESSAGING_SENDER_ID
appId              → VITE_FIREBASE_APP_ID
```

> Estos valores **no son secretos**: viajan en el JavaScript que recibe cualquier
> visitante. Lo que protege los datos son las reglas de Firestore, no esconder
> estas claves. Van como secretos de GitHub solo para no tener que subir el
> `.env` al repositorio.

Copia `.env.ejemplo` como `.env` y pégalos ahí para trabajar en tu PC.

## 4. La cuenta que publica (clave de servicio)

1. Engranaje (⚙️) → Configuración del proyecto → pestaña **Cuentas de servicio**.
2. Botón **Generar nueva clave privada** → se descarga un `.json`.
3. Ese archivo **no se sube al repositorio nunca**. Guárdalo aparte.

El mismo archivo sirve para dos cosas: como secreto de GitHub (paso 5) y, si lo
dejas en esta carpeta con el nombre `serviceAccountKey.json`, para sembrar el
condominio de demostración con `npm run demo -- --aplicar`.

## 5. Los secretos en GitHub

En el repositorio: **Settings → Secrets and variables → Actions → New repository secret**.

| Secreto | Valor |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI` | El **contenido completo** del `.json` del paso 4 |
| `VITE_FIREBASE_API_KEY_CONDOMINIO` | `apiKey` del paso 3 |
| `VITE_FIREBASE_AUTH_DOMAIN_CONDOMINIO` | `condominioaqui-7be45.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID_CONDOMINIO` | `condominioaqui-7be45` |
| `VITE_FIREBASE_STORAGE_BUCKET_CONDOMINIO` | `condominioaqui-7be45.firebasestorage.app` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID_CONDOMINIO` | `messagingSenderId` del paso 3 |
| `VITE_FIREBASE_APP_ID_CONDOMINIO` | `appId` del paso 3 |
| `VITE_CLOUDINARY_CLOUD_NAME_CONDOMINIO` | El mismo de siempre, o uno nuevo |
| `VITE_CLOUDINARY_UPLOAD_PRESET_CONDOMINIO` | Ídem |

> Los nombres llevan `_CONDOMINIO` al final a propósito: los de TuMuniAquí ya
> existen sin sufijo, y si se llamaran igual el workflow de un producto
> compilaría con la configuración del otro. Ese error publica una app que
> escribe en la base de datos equivocada, y no se nota hasta que es tarde.

## 6. Si algún día el proyecto cambia de ID

No hace falta hoy. Si alguna vez se migra a otro proyecto, se cambia en dos lugares:

- **`.firebaserc`** (en esta carpeta): el valor de `"default"`.
- **GitHub**: Settings → Secrets and variables → Actions → pestaña **Variables** →
  New repository variable → nombre `FIREBASE_PROJECT_ID_CONDOMINIO`, valor el ID
  nuevo. El workflow la prefiere por sobre el valor por defecto que trae escrito.

## 7. Publicar las reglas de Firestore

Sin esto, la app no puede escribir nada: Firestore rechaza todo por defecto.

Desde esta carpeta, en tu PC:

```bash
npx firebase login          # una sola vez
npm run desplegar:reglas
```

> **Las reglas se republican cada vez que cambian, y no se despliegan solas** al
> hacer merge. Si el sitio ya estaba publicado y se agrega una función con
> colecciones nuevas (gastos comunes: `cuentas_unidad` y `gastos_comunes`), hay
> que volver a publicar `firestore.rules` y `firestore.indexes.json`: hasta
> entonces la pantalla nueva abre, pero Firestore rechaza todo lo que lea o
> escriba. Hazlo **antes** de dar la función por lista; no rompe lo existente,
> solo agrega.

> **10-dic-2026 — reglas nuevas.** El reglamento de copropiedad agregó el bloque
> `condominios/{id}/documentos/{docId}` a `firestore.rules`. Hay que volver a publicarlas
> (pegar en la consola o `npm run desplegar:reglas`); no hay índice nuevo. Hasta entonces la
> pantalla `/panel/reglamento` abre pero Firestore rechaza guardar y leer.

Comprueba antes que estás apuntando al proyecto correcto:

```bash
npx firebase use
```

Tiene que responder **`condominioaqui-7be45`**, no el del municipio
(`app-incidencias-urbanas`). Si responde el del municipio, `npm run desplegar:reglas`
**borraría las reglas que protegen los datos de Licantén**.

## 8. Sembrar el condominio de demostración

```bash
npm run demo                 # simula, no escribe nada — revisa la salida
npm run demo -- --aplicar    # escribe de verdad
```

Deja el condominio `demo` con 3 torres, 144 unidades, 14 espacios comunes, 18
solicitudes y el calendario de mantenciones a medio cumplir. Abre en 31% de
cumplimiento con 3 obligaciones vencidas, a propósito.

## 9. Crear el usuario administrador

El script no crea cuentas de acceso. A mano, una sola vez:

1. **Authentication → Users → Agregar usuario**: correo y contraseña. Copia el
   **UID** que queda a la derecha.
2. **Firestore → Iniciar colección** → `usuarios_condominio` → ID del documento:
   ese **UID**. Campos:

```
email        (string)  el mismo correo
nombre       (string)  el nombre de la persona
rol          (string)  ADMINISTRADOR
condominio_id (string) demo
area         (string)  Administración
```

Desde el panel de ese administrador se pueden crear los demás usuarios (Comité y
Conserjería) sin volver a la consola. Crear **otro** `ADMINISTRADOR` sí es
manual, a propósito: las reglas no permiten que un administrador se clone.

## 10. De ahí en adelante, automático

`.github/workflows/desplegar-condominioaqui.yml` se encarga:

| Cuándo | Qué hace |
|---|---|
| Abres o actualizas un PR que toca `condominioaqui/**` | Publica una vista previa en una URL temporal y la deja como comentario en el PR. Se borra sola a los 7 días |
| Fusionas a `main` | Publica el sitio real en <https://edificia.web.app> |

El workflow **solo corre cuando cambian archivos de esta carpeta**. Un cambio en
TuMuniAquí no republica CondominioAquí, y al revés tampoco.

Si falta algún secreto, el workflow **falla nombrando cuál** en vez de publicar
un sitio que compila pero no arranca. Ese error —build verde, app muerta con
`auth/invalid-api-key`— ya costó una tarde en el otro producto; por eso se
comprueba antes de compilar.

## 11. Cargar la Ley 21.442 en el asistente de reglamento

El asistente cita la ley desde `public/ley-21442.json`, que se importa de la Biblioteca del
Congreso Nacional (LeyChile). Mientras ese archivo diga `"cargada": false`, el asistente avisa
que no tiene la ley y no responde sobre ella.

1. GitHub → **Actions** → **Importar Ley 21.442** → *Run workflow* (el `idNorma` por defecto,
   `1174663`, es la Ley 21.442).
2. El workflow deja la rama `importar/ley-21442`. Si falla, el registro dice por qué y **no escribe
   nada**: prefiere no tener la ley a tener una mal cargada.
3. **Revisa el diff antes de fusionar:** compara dos o tres artículos con
   https://www.bcn.cl/leychile/navegar?idNorma=1174663 y lee el campo `advertencias`
   (numeración que se salta o retrocede suele ser un encabezado no reconocido).
4. Abre el PR de esa rama y fusiónalo; el sitio se republica solo.

Alternativa sin Actions: baja el XML desde la BCN y corre
`node scripts/importar-ley-21442.mjs --archivo ley.xml` desde `condominioaqui/`.

El texto es el consolidado a la fecha de consulta (queda en el archivo). Si la ley se modifica,
vuelve a correr el workflow.

## 12. Botón de contacto de la demo (opcional)

El recorrido `/ver-por-dentro` termina con "Quiero esto en mi condominio" solo si el sitio se compila
con `VITE_DEMO_CONTACTO_URL`. El workflow la lee de una **variable** de GitHub (no un secreto: la
URL queda en el JavaScript público).

1. GitHub → Settings → Secrets and variables → Actions → pestaña **Variables** → *New repository variable*.
2. Nombre: `VITE_DEMO_CONTACTO_URL`. Valor, con tu número en formato internacional **sin** `+`
   ni espacios (Chile: `569` y los 8 dígitos):

```
https://wa.me/569XXXXXXXX?text=Hola%2C%20prob%C3%A9%20la%20demo%20de%20CondominioAqu%C3%AD%20y%20quiero%20m%C3%A1s%20informaci%C3%B3n
```

3. Se aplica en el próximo despliegue (re-ejecuta el último workflow o haz un push a `main`).

El texto va con codificación de URL (`%20` = espacio, `%C3%A9` = é). Sin variable, o si no empieza con
`https://` o `mailto:`, el botón no aparece.

## 13. Avisos de WhatsApp y IA (Vercel, sin Blaze)

El bot vive en Vercel y Firebase sigue en Spark. Todo el paso a paso, la lista de variables y las
5 plantillas de Meta están en **`bot/LEEME.md`**.

1. Vercel → Add New Project → este repositorio → **Root Directory `condominioaqui/bot`**.
2. Pegar las variables de entorno (tabla en `bot/LEEME.md`).
3. Crear la **variable** de GitHub `VITE_URL_BOT` = `https://<proyecto>.vercel.app` (sin barra final)
   y republicar el sitio. Sin ella la app funciona igual, sin IA ni avisos.
4. En Meta Developers: webhook `https://<proyecto>.vercel.app/api/webhook`, token de verificación =
   `WHATSAPP_VERIFY_TOKEN`, suscribir el campo `messages`.
5. Crear y aprobar las 5 plantillas; republicar `firestore.rules` (agregan
   `cuentas_unidad.contacto_whatsapp` y el libro `avisos_whatsapp`).
6. Opcional: barrido horario por GitHub Actions (secreto `CRON_SECRET`, variable `BOT_URL`).
