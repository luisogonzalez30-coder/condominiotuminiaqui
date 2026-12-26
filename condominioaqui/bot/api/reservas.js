// Vercel Serverless Function: /api/reservas. La lógica vive en src/; esto solo la conecta.
module.exports = require('../src/app').servir('reservas')
