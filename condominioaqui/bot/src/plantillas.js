// Plantillas de WhatsApp de CondominioAquí. Las plantillas se CREAN y APRUEBAN en Meta
// (WhatsApp Manager → Plantillas); acá se declara cómo se llaman y qué variables llevan,
// para que el código y lo aprobado no se desalineen. El texto de cada una va aparte
// (TEXTO_EN_META) solo para copiarlo al crearla: lo que vale es lo aprobado en Meta.
//
// Reglas de Meta que condicionan el texto:
//   - una variable no puede ir al comienzo ni al final del cuerpo
//   - los parámetros no admiten saltos de línea ni 4+ espacios (textos.limpiarParametro)
//   - tocar el texto de una plantilla aprobada reinicia su revisión: mientras está "En
//     revisión" los envíos fallan (error 132005). Por eso son 5 y no se editan.
//   - un solo juego de plantillas sirve para todos los condominios: el nombre y los
//     enlaces son VARIABLES, no texto fijo (así no hay que re-aprobar por cada cliente).
//
// Categoría: UTILITY. Idioma: es_CL (la API NO acepta "es" en su lugar).

const PLANTILLAS = {
  reporteRecibido: {
    nombre: 'ca_reporte_recibido',
    variables: ['categoría', 'condominio', 'número de ticket', 'enlace de estado'],
    textoEnMeta:
      'Hola. Recibimos tu reporte de {{1}} en {{2}}. Tu número de seguimiento es {{3}}. ' +
      'Puedes ver cómo va en {{4}}. Gracias por avisar.',
  },
  reporteResuelto: {
    nombre: 'ca_reporte_resuelto',
    variables: ['número de ticket', 'categoría', 'condominio', 'enlace de estado'],
    textoEnMeta:
      'Tu reporte {{1}} de {{2}} en {{3}} quedó resuelto. Si el problema sigue, avisa a la ' +
      'administración o revisa {{4}}. Gracias por tu paciencia.',
  },
  cobroEmitido: {
    nombre: 'ca_cobro_emitido',
    variables: ['condominio', 'período', 'unidad', 'monto', 'vencimiento', 'enlace de la cuenta'],
    textoEnMeta:
      'Aviso de {{1}}: se emitió el cobro del gasto común de {{2}} correspondiente a {{3}}. Monto: {{4}}. ' +
      'Vencimiento: {{5}}. Detalle de este cobro en {{6}}. Mensaje automático de tu cuenta.',
  },
  comprobanteAprobado: {
    nombre: 'ca_comprobante_aprobado',
    variables: ['condominio', 'período', 'unidad'],
    textoEnMeta:
      'Aviso de {{1}}: la administración confirmó tu pago del gasto común de {{2}} para {{3}}. ' +
      'Gracias por mantener tu cuenta al día.',
  },
  comprobanteRechazado: {
    nombre: 'ca_comprobante_rechazado',
    variables: ['condominio', 'período', 'unidad', 'motivo', 'enlace de la cuenta'],
    textoEnMeta:
      'Aviso de {{1}}: la administración no pudo validar tu comprobante del gasto común de {{2}} para ' +
      '{{3}}. Motivo: {{4}}. Puedes subir otro en {{5}}. Gracias.',
  },
}

module.exports = { PLANTILLAS }
