// Vercel Serverless Function: /api/notificar. La lógica vive en src/; esto solo la conecta.
module.exports = require('../src/app').servir('notificar')
