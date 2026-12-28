// Configuración del bot: variables de entorno del proyecto de Vercel. Se lee SOLO al atender
// una petición (no al cargar el módulo), y los valores nunca se escriben en un registro: lo
// único que se menciona al faltar algo es el NOMBRE de la variable.

const REQUERIDAS = {
  // Cualquier función que lea o escriba Firestore.
  base: ['FIREBASE_SERVICE_ACCOUNT_CONDOMINIOAQUI'],
  // Cualquier función que mande WhatsApp.
  envio: ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'],
  // El webhook de Meta.
  webhook: ['WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN'],
  // El pago en línea. /api/pagos necesita la URL pública del bot (los proveedores avisan ahí) y
  // las claves de AL MENOS un proveedor: cada uno se enciende solo con las suyas.
  pagos: ['URL_BOT'],
  // Mercado Pago: la APLICACIÓN de Edificia (cada edificio cobra en SU cuenta, conectada por
  // OAuth). Sin estas cuatro, el cobro con Mercado Pago y /api/mp-oauth responden 503.
  mercadopago: ['MP_CLIENT_ID', 'MP_CLIENT_SECRET', 'MP_WEBHOOK_SECRET', 'MP_TOKEN_KEY'],
  khipu: ['KHIPU_API_KEY', 'KHIPU_SECRET'],
}

const numero = (valor, porDefecto) => {
  const n = Number(valor)
  return valor !== undefined && valor !== '' && Number.isFinite(n) ? n : porDefecto
}

function leerConfig(env = process.env) {
  const tope = numero(env.IA_TOPE_USD_MES, 10)
  return {
    token: env.WHATSAPP_TOKEN,
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
    appSecret: env.WHATSAPP_APP_SECRET,
    verifyToken: env.WHATSAPP_VERIFY_TOKEN,
    // "apagada" (o vacía) deja la IA fuera: todo cae al menú de botones.
    anthropicKey: env.ANTHROPIC_API_KEY || 'apagada',
    cronSecret: env.CRON_SECRET,
    apiBase: env.WHATSAPP_API_BASE || 'https://graph.facebook.com',
    apiVersion: env.WHATSAPP_API_VERSION || 'v23.0',
    idioma: env.WHATSAPP_TEMPLATE_LANG || 'es_CL',
    urlBase: env.URL_BASE || 'https://edificia.web.app',
    topeHorasAvisoCreacion: numero(env.AVISO_CREACION_MAX_HORAS, 24),
    // Anti-abuso del aviso "recibimos tu reporte" (lo dispara un anónimo). 0 = sin tope.
    avisosMaxPorNumeroDia: numero(env.AVISOS_MAX_POR_NUMERO_DIA, 3),
    avisosMaxPorCondominioDia: numero(env.AVISOS_MAX_POR_CONDOMINIO_DIA, 150),
    // Recordatorios de vencimiento: APAGADOS hasta que Meta apruebe ca_cobro_por_vencer y
    // ca_cobro_vencido. Se encienden con AVISOS_RECORDATORIOS=on en Vercel.
    recordatoriosCobro: String(env.AVISOS_RECORDATORIOS || '').trim().toLowerCase() === 'on',
    // Aviso de encomienda recibida: APAGADO hasta que Meta apruebe ca_encomienda_recibida. Se
    // enciende con AVISOS_ENCOMIENDAS=on en Vercel.
    avisosEncomiendas: String(env.AVISOS_ENCOMIENDAS || '').trim().toLowerCase() === 'on',
    // Notas de voz a texto: APAGADAS hasta que haya cuenta del proveedor de transcripción. Se
    // encienden con NOTAS_DE_VOZ=on y TRANSCRIPCION_API_KEY en Vercel (ver src/voz.js).
    notasDeVoz: String(env.NOTAS_DE_VOZ || '').trim().toLowerCase() === 'on',
    transcripcionApiKey: env.TRANSCRIPCION_API_KEY,
    transcripcionUrl: env.TRANSCRIPCION_URL || 'https://api.groq.com/openai/v1/audio/transcriptions',
    transcripcionModelo: env.TRANSCRIPCION_MODELO || 'whisper-large-v3-turbo',
    vozMaxBytes: numero(env.VOZ_MAX_MB, 5) * 1024 * 1024,
    vozMaxPorDia: numero(env.VOZ_MAX_POR_DIA, 20),
    recordatorioDiasAntes: numero(env.RECORDATORIO_DIAS_ANTES, 3),
    recordatorioDiasDespues: numero(env.RECORDATORIO_DIAS_DESPUES, 3),
    iaModelo: env.IA_MODELO || 'claude-haiku-5-5',
    // El valor por defecto NO es 0: un tope olvidado es un gasto sin techo. 0 = sin tope.
    iaTopeUsd: tope > 0 ? tope : 0,
    iaMaxTurnos: numero(env.IA_MAX_TURNOS, 6),
    // Credenciales de la APLICACIÓN de Edificia en Mercado Pago (no de un edificio).
    mpClientId: env.MP_CLIENT_ID,
    mpClientSecret: env.MP_CLIENT_SECRET,
    // 32 bytes (64 hex o base64): cifra los tokens de cada edificio en Firestore.
    mpTokenKey: env.MP_TOKEN_KEY,
    // 'on' pide tokens de sandbox (test_token) al conectar: solo para la Fase 1 de pruebas.
    mpTestToken: String(env.MP_TEST_TOKEN || '').trim().toLowerCase() === 'on',
    mpWebhookSecret: env.MP_WEBHOOK_SECRET,
    mpApiBase: env.MP_API_BASE || 'https://api.mercadopago.com',
    // Khipu (transferencia bancaria): la llave de la API v3 y la llave secreta del cobrador, con la
    // que Khipu firma sus avisos (x-khipu-signature).
    khipuApiKey: env.KHIPU_API_KEY,
    khipuSecret: env.KHIPU_SECRET,
    khipuApiBase: env.KHIPU_API_BASE || 'https://payment-api.khipu.com',
    // La URL pública de este mismo bot en Vercel (sin barra final): los proveedores de pago avisan ahí.
    urlBot: env.URL_BOT,
    origenesExtra: String(env.ORIGENES_EXTRA || '').split(',').map((o) => o.trim()).filter(Boolean),
  }
}

// Nombres de las variables que faltan o están vacías.
function faltantes(nombres, env = process.env) {
  return nombres.filter((n) => !env[n] || !String(env[n]).trim())
}

module.exports = { leerConfig, faltantes, REQUERIDAS }
