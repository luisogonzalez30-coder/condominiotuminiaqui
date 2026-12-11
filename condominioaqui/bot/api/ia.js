// Vercel Serverless Function: /api/ia. La lógica vive en src/; esto solo la conecta.
module.exports = require('../src/app').servir('ia')
