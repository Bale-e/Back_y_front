/**
 * Se mantiene este archivo para no romper los imports existentes.
 * La lógica vive en authenticate.js: requireAdmin ahora exige rol ADMIN
 * (sesión JWT de un ADMIN o, mientras exista, el ADMIN_TOKEN fijo).
 */
const { requireAdmin } = require('./authenticate');

module.exports = { requireAdmin };
