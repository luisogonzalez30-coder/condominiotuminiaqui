// Vercel Serverless Function: /api/salud. La lógica vive en src/; esto solo la conecta.
module.exports = require('../src/app').servir('salud')
