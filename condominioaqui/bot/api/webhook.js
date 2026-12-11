// Vercel Serverless Function: /api/webhook. La lógica vive en src/; esto solo la conecta.
module.exports = require('../src/app').servir('webhook')
