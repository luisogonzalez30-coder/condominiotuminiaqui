import { Seccion } from '../components/common/PaginaLegal'

// Política de privacidad general (/privacidad), sin condominio en la URL.
// Es la que se declara en Meta para la app de WhatsApp: ahí se pide una sola URL,
// y la de /:condominioSlug/privacidad nombra a un condominio en particular.
// Si cambia un proveedor o un dato que se guarda, actualizar acá y la fecha.
const ACTUALIZADA = '13 de diciembre de 2026'
const CORREO = 'contacto@log-inspa.cl'

export default function PrivacidadGeneralPage() {
  return (
    <main className="mx-auto min-h-screen max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-900">Política de privacidad de Edificia</h1>
      <p className="mt-1 text-sm text-gray-500">
        Edificia (plataforma CondominioAquí) es un servicio de LOG-In Soluciones Integrales SpA
        para la gestión de condominios y edificios, incluida su atención por WhatsApp.
      </p>
      <p className="mt-1 text-xs text-gray-400">Última actualización: {ACTUALIZADA}</p>

      <Seccion titulo="Quién responde por tus datos">
        <p>
          Cada condominio que usa Edificia es el responsable del tratamiento de los datos de sus
          residentes. LOG-In Soluciones Integrales SpA los trata como encargado, siguiendo las
          instrucciones del condominio. Para los mensajes que llegan al número de Edificia sin
          estar asociados a un condominio, responde LOG-In Soluciones Integrales SpA.
        </p>
      </Seccion>

      <Seccion titulo="Qué datos tratamos">
        <ul className="list-disc space-y-1 pl-5">
          <li>Tu número de WhatsApp y lo que escribes al número de Edificia.</li>
          <li>Al hacer un reporte: tu nombre, la descripción, la ubicación del problema y las fotos que adjuntes.</li>
          <li>Datos de gastos comunes de tu unidad: montos, períodos, vencimientos, comprobantes de pago y el WhatsApp de contacto para los avisos.</li>
          <li>Registros técnicos: avisos enviados y su estado de entrega, y datos para evitar abusos.</li>
        </ul>
      </Seccion>

      <Seccion titulo="Para qué los usamos">
        <ul className="list-disc space-y-1 pl-5">
          <li>Recibir y gestionar tus reportes, y avisarte de su estado.</li>
          <li>Enviarte avisos de gastos comunes y de la revisión de tus comprobantes.</li>
          <li>Responder tus consultas por WhatsApp.</li>
          <li>Proteger el servicio contra abusos.</li>
        </ul>
        <p>No vendemos tus datos ni los usamos para publicidad.</p>
      </Seccion>

      <Seccion titulo="Asistente con inteligencia artificial">
        <p>
          Algunas respuestas y sugerencias las genera un modelo de inteligencia artificial (Claude,
          de Anthropic). Para eso se le envía el texto que escribes, la información del reporte
          necesaria para responderte y, al clasificar un reporte, su foto. Puede equivocarse:
          confirma lo importante con la administración.
        </p>
      </Seccion>

      <Seccion titulo="Con quién se comparten">
        <p>Con los proveedores necesarios para que el servicio funcione:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Meta (WhatsApp Business): transporta los mensajes.</li>
          <li>Google (Firebase): base de datos y sitio web.</li>
          <li>Vercel: ejecuta el servicio que contesta en WhatsApp.</li>
          <li>Cloudinary: almacena las fotos.</li>
          <li>Anthropic: procesa las consultas del asistente.</li>
        </ul>
        <p>
          Estos proveedores pueden tratar la información fuera de Chile. También podemos entregarla
          cuando una ley, un tribunal o un organismo público lo exija.
        </p>
      </Seccion>

      <Seccion titulo="Por cuánto tiempo los guardamos">
        <p>
          Tu nombre y contacto asociados a un reporte, mientras esté abierto y hasta 2 años después
          de cerrado. Los demás datos, mientras el condominio use el servicio o la ley obligue a
          conservarlos. Puedes pedir antes su eliminación.
        </p>
      </Seccion>

      <Seccion titulo="Tus derechos y eliminación de datos">
        <p>
          La ley chilena de protección de datos personales te permite pedir acceso, rectificación,
          supresión, oposición, portabilidad y bloqueo, sin costo. Para ejercerlos o pedir que
          borremos tus datos, escríbenos a{' '}
          <a href={`mailto:${CORREO}`} className="font-medium text-primary underline">{CORREO}</a>{' '}
          o a la administración de tu condominio. Si no quedas conforme, puedes reclamar ante la
          Agencia de Protección de Datos Personales.
        </p>
      </Seccion>

      <Seccion titulo="Cambios">
        <p>Si esta política cambia, la nueva versión se publica en esta misma página con su fecha.</p>
      </Seccion>
    </main>
  )
}
