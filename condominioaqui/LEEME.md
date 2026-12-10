# CondominioAquí

Plataforma de gestión de solicitudes y cumplimiento legal para condominios y
edificios chilenos.

**Es un producto independiente.** Comparte origen con TuMuniAquí (la plataforma de
reportes para municipalidades que está en la carpeta de arriba), pero desde el
14-sep-2026 tiene su propio código, su propia base de datos y su propio ciclo de
vida. Un cambio acá no toca aquello, y al revés tampoco. Esta carpeta es
autocontenida: si algún día se mueve a su propio repositorio, es `git init` y
nada más.

## Qué resuelve, y por qué existe

El software de administración de condominios que hay en Chile —ComunidadFeliz,
Edifito, Kastor y compañía— está construido alrededor del **dinero**: gasto
común, recaudación, conciliación bancaria. Lo hacen bien y no vale la pena
competir de frente ahí.

El hueco está en la **operación y el cumplimiento**: qué se rompió, quién lo está
arreglando, cuándo se resolvió, y qué certificación obligatoria está por vencer.
La Ley 21.442 hace al administrador responsable de las inspecciones y
certificaciones de ascensores, gas, electricidad y equipos contra incendio — y
hoy eso vive en una planilla Excel o en su memoria.

El estudio completo, con la competencia real y sus falencias verificadas, está en
**`docs/ESTUDIO-MERCADO.md`**. La arquitectura, en **`docs/ARQUITECTURA.md`**.

## Cómo arrancar

```bash
npm install
cp .env.ejemplo .env     # y rellenar
npm run dev
```

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Compila a `dist/` |
| `npm run demo` | **Simula** la creación del condominio de demostración, sin escribir |
| `npm run demo -- --aplicar` | Lo crea de verdad (necesita `serviceAccountKey.json`) |
| `npm run alta -- --id ... --nombre ... --torres ... --admin-correo ... --admin-nombre ...` | **Da de alta un condominio real** con su primer Administrador (simula; con `--aplicar` escribe; entrega un enlace para que el administrador elija su clave). Detalle en el encabezado del script |
| `npm run reglas` | Publica reglas e índices **por API** con `serviceAccountKey.json` (la CLI falla con esa cuenta: no tiene permiso `serviceusage`). Solo escribe en `condominioaqui-7be45` |
| `npm run lint` | ESLint (`no-undef`): atrapa referencias perdidas que `vite build` no ve |
| `npm run probar:reglas` | 25 pruebas de `firestore.rules` contra el emulador |
| `npm run demo -- --emulador` | Demo + usuarios de prueba (`admin@/comite@/conserje@demo.cl`, clave `demo1234`) en emuladores locales |
| `npm run desplegar` | Compila y publica en Firebase Hosting (a mano; normalmente lo hace solo el workflow) |
| `npm run desplegar:reglas` | Publica `firestore.rules` y los índices — **esto sí es a mano siempre** |

## Lo primero: crear el proyecto de Firebase

**Todavía no existe.** Sin él no hay base de datos, ni login, ni sitio: la app
compila pero no puede hacer nada. Los pasos son clics en la consola de Firebase
y están, uno por uno, en **`DESPLEGAR.md`**.

Cuando esté listo, publicar es automático: `.github/workflows/desplegar-condominioaqui.yml`
saca una vista previa en cada PR que toque esta carpeta y publica el sitio real
al fusionar a `main`. Lo único que nunca es automático son las reglas de
Firestore — se despliegan a mano con `npm run desplegar:reglas`, a propósito:
una regla mal escrita abre la base entera, y eso no debe salir sin que alguien
lo mire.

> ⚠️ **Tiene que ser un proyecto distinto del de TuMuniAquí.**
>
> Los dos proyectos tienen su propio `firestore.rules`, y las reglas de Firestore
> se despliegan **completas**: publicar las de acá sobre el proyecto del otro
> producto **borraría sus reglas** y dejaría su base abierta o inaccesible. No es
> un riesgo teórico, es lo que hace `firebase deploy --only firestore:rules`.
>
> Las colecciones igual se llaman distinto (`condominios`, `solicitudes`,
> `tickets_condominio`, `usuarios_condominio`, `personal`), así que si aun así se
> comparte proyecto los datos no se mezclan — pero el problema de las reglas
> sigue en pie y hay que resolverlo pegando ambos archivos en uno solo.

## Qué hay en cada carpeta

| Carpeta | Qué es |
|---|---|
| `src/utils/categorias.js` | **El catálogo**: 84 categorías en 9 grupos, cada una con su gravedad y su área responsable. Es la fuente de verdad del dominio |
| `src/utils/mantenciones.js` | Las 14 obligaciones de la Ley 21.442, con periodicidad, evidencia exigida y estado |
| `src/utils/unidades.js` | Torres, unidades y espacios comunes: cómo se ubica una solicitud |
| `src/utils/gastosComunes.js` · `codigoUnidad.js` | Gastos comunes: períodos, montos, estados y el código de acceso de cada unidad. Sin imports, probados con Node |
| `src/components/residente/` | El flujo del residente: dónde → qué → foto y contacto |
| `src/components/panel/` | Los paneles de administración y del comité |
| `src/components/cumplimiento/` | El panel de Ley 21.442 |
| `src/utils/reglamento.js` | Asistente de reglamento: parte en artículos, busca (BM25 + sinónimos) y verifica que cada cita sea textual. Sin IA generativa. Sin imports |
| `src/data/` | Reglamento ficticio y datos de la demo "Ver por dentro" (todo en memoria, cero Firebase) |
| `src/components/gastos/` | El panel de gastos comunes: cobros, códigos de acceso, generación del mes |
| `src/components/conserjeria/` | La vista de quien ejecuta |
| `scripts/crear-demo.mjs` | Siembra el condominio de demostración |
| `scripts/importar-ley-21442.mjs` | Importa la Ley 21.442 desde la BCN a `public/ley-21442.json` (también como workflow de GitHub) |
| `pruebas/` | Pruebas: lógica pura (`npm run probar:logica`) y reglas de Firestore contra el emulador (`npm run probar:reglas`) |
| `docs/` | Estudio de mercado, arquitectura y el plan de las funciones nuevas (`PLAN-FUNCIONES.md`) |

## Las tres decisiones que conviene no revertir sin leer primero

**1. No hay mapas.** Un condominio entero cabe dentro del margen de error del GPS
de un celular: el pin no distingue el piso 3 del 12 ni el estacionamiento 40 del
41. La ubicación es torre + unidad, o un espacio común. Eso además sacó Leaflet
del paquete, y la app pesa ~200 kB menos que su origen municipal.

**2. La unidad nunca es pública.** En un condominio la unidad identifica al
hogar. La torre y el número **no** se copian a `tickets_condominio`, que es de
lectura pública: "Torre B · 402 reportó ruidos molestos" a la vista de todos es
publicar quién acusó a quién entre vecinos que comparten el ascensor. Solo viaja
el espacio común. Por eso la agrupación de reportes duplicados opera únicamente
en espacios comunes.

**3. El comité no registra cumplimientos, solo los mira.** Registrar es de la
administración, que es quien responde ante la ley. Si el comité pudiera
registrar, el panel dejaría de servir como control cruzado — que es de lo poco
que hoy tiene para fiscalizar. Está en `firestore.rules`, no solo en la pantalla.

## Roles

| Rol interno | Quién es | Qué hace |
|---|---|---|
| `ADMINISTRADOR` | El administrador del condominio | Todo: solicitudes, costos, usuarios, cumplimiento, gastos comunes |
| `COMITE` | El Comité de Administración | Sin área: fiscaliza todo el condominio, solo lectura. Con un área asignada: gestiona las solicitudes de esa área. Lee el cumplimiento y los gastos comunes sin poder registrar nada |
| `CONSERJERIA` | Conserjes y maestro de mantención | Ve y cierra lo que tiene asignado |

El residente **no tiene cuenta**: reporta y consulta con el número de ticket, y
ve su estado de cuenta con el código de su unidad, sin instalar ni registrarse. Es deliberado — pedirle a 144 hogares que instalen
una app que usarán dos veces al año es cómo se pierde la adopción.

## Lo que falta

Los pasos de puesta en marcha están en **`DESPLEGAR.md`**. Lo que falta del
producto, en `docs/ARQUITECTURA.md`, sección "Qué falta — en orden":

1. Crear el proyecto de Firebase, desplegar las reglas, sembrar el demo y crear
   el usuario administrador (todo en `DESPLEGAR.md`).
2. Habilitar PDF en el preset de Cloudinary (`resource_type: auto`).
3. WhatsApp: el bot todavía no está portado a este producto, y no es copiar y
   pegar — las plantillas de Meta se aprueban por texto y las existentes nombran
   a una municipalidad. Mientras tanto la app **no promete** avisos por
   WhatsApp: el residente guarda su número de reporte y consulta en `/estado`.
   El teléfono es opcional.
4. Informe de cumplimiento en PDF para la rendición al comité.
