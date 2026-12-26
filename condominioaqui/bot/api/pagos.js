// Vercel Serverless Function: /api/pagos (Mercado Pago). La lógica vive en src/pagos.js.
module.exports = require('../src/app').servir('pagos')
