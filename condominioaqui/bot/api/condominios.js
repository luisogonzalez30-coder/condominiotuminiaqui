// Vercel Serverless Function: /api/condominios. La lógica vive en src/; esto solo la conecta.
module.exports = require('../src/app').servir('condominios')
