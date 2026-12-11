// Vercel Serverless Function: /api/barrido. La lógica vive en src/; esto solo la conecta.
module.exports = require('../src/app').servir('barrido')
