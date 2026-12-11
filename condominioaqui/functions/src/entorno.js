// Configuración de las funciones: secretos (Secret Manager) y parámetros (archivo .env del
// proyecto). Se lee SOLO al ejecutar una función, nunca al cargar el módulo: durante el
// despliegue el valor de un secreto no existe todavía.
//
// Secretos (firebase functions:secrets:set NOMBRE):
//   WHATSAPP_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN, ANTHROPIC_API_KEY
//   Para dejar la IA apagada, guarda "apagada" como valor de ANTHROPIC_API_KEY.
// Parámetros (se piden al desplegar o se escriben en functions/.env.condominioaqui-7be45):
//   WHATSAPP_PHONE_NUMBER_ID y el resto, con valores por defecto razonables.

const { defineInt, defineSecret, defineString } = require('firebase-functions/params')

// Región de las funciones. Conviene que sea la misma de Firestore. Cambiarla exige
// cambiarla también en la URL del webhook que se registra en Meta.
const REGION = 'us-central1'

const SECRETOS = {
  WHATSAPP_TOKEN: defineSecret('WHATSAPP_TOKEN'),
  WHATSAPP_APP_SECRET: defineSecret('WHATSAPP_APP_SECRET'),
  WHATSAPP_VERIFY_TOKEN: defineSecret('WHATSAPP_VERIFY_TOKEN'),
  ANTHROPIC_API_KEY: defineSecret('ANTHROPIC_API_KEY'),
}

const PARAMETROS = {
  WHATSAPP_PHONE_NUMBER_ID: defineString('WHATSAPP_PHONE_NUMBER_ID'),
  WHATSAPP_API_BASE: defineString('WHATSAPP_API_BASE', { default: 'https://graph.facebook.com' }),
  WHATSAPP_API_VERSION: defineString('WHATSAPP_API_VERSION', { default: 'v23.0' }),
  WHATSAPP_TEMPLATE_LANG: defineString('WHATSAPP_TEMPLATE_LANG', { default: 'es_CL' }),
  URL_BASE: defineString('URL_BASE', { default: 'https://condominioaqui-7be45.web.app' }),
  AVISO_CREACION_MAX_HORAS: defineInt('AVISO_CREACION_MAX_HORAS', { default: 24 }),
  IA_MODELO: defineString('IA_MODELO', { default: 'claude-haiku-5-5' }),
  // Dólares por mes, como texto para admitir decimales ("7.5"). 0 = sin tope. El valor por
  // defecto NO es 0 a propósito: un tope olvidado es un gasto sin techo.
  IA_TOPE_USD_MES: defineString('IA_TOPE_USD_MES', { default: '10' }),
  IA_MAX_TURNOS: defineInt('IA_MAX_TURNOS', { default: 6 }),
  IA_ORIGENES_EXTRA: defineString('IA_ORIGENES_EXTRA', { default: '' }),
}

function leerConfig() {
  const p = PARAMETROS
  const s = SECRETOS
  const tope = Number(p.IA_TOPE_USD_MES.value())
  return {
    token: s.WHATSAPP_TOKEN.value(),
    appSecret: s.WHATSAPP_APP_SECRET.value(),
    verifyToken: s.WHATSAPP_VERIFY_TOKEN.value(),
    anthropicKey: s.ANTHROPIC_API_KEY.value(),
    phoneNumberId: p.WHATSAPP_PHONE_NUMBER_ID.value(),
    apiBase: p.WHATSAPP_API_BASE.value(),
    apiVersion: p.WHATSAPP_API_VERSION.value(),
    idioma: p.WHATSAPP_TEMPLATE_LANG.value(),
    urlBase: p.URL_BASE.value(),
    topeHorasAvisoCreacion: p.AVISO_CREACION_MAX_HORAS.value(),
    iaModelo: p.IA_MODELO.value(),
    iaTopeUsd: Number.isFinite(tope) && tope > 0 ? tope : 0,
    iaMaxTurnos: p.IA_MAX_TURNOS.value(),
    iaOrigenesExtra: p.IA_ORIGENES_EXTRA.value().split(',').map((o) => o.trim()).filter(Boolean),
  }
}

module.exports = { REGION, SECRETOS, PARAMETROS, leerConfig }
