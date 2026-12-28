// Vercel Serverless Function: /api/mp-oauth (conexión de Mercado Pago por edificio). La lógica vive en src/mp-oauth.js.
module.exports = require('../src/app').servir('mpOauth')
