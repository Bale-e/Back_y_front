const bcrypt = require('bcryptjs');

// bcryptjs es JavaScript puro (no necesita compilar nada, sirve en Windows y cPanel).
const COSTO = 12;
let hashFalso = null;

async function hashear(clave) {
  return bcrypt.hash(clave, COSTO);
}

async function comparar(clave, hash) {
  return bcrypt.compare(clave, hash);
}

/**
 * Cuando el correo no existe se compara contra un hash falso para que la
 * respuesta tarde lo mismo que con un correo real (así no se puede descubrir
 * qué correos están registrados midiendo tiempos). Siempre devuelve false.
 */
async function compararContraFalso(clave) {
  if (!hashFalso) hashFalso = await bcrypt.hash('clave-falsa-para-igualar-tiempos', COSTO);
  await bcrypt.compare(clave, hashFalso);
  return false;
}

module.exports = { hashear, comparar, compararContraFalso };
