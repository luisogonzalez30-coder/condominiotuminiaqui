// Vercel Serverless Function: /api/comunidad. La lógica vive en src/; esto solo la conecta.
module.exports = require('../src/app').servir('comunidad')
