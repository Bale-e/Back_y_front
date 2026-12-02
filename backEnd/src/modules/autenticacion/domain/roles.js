/**
 * Roles del sistema.
 *  - ADMIN:  todo (incluye eliminar edificios, reabrir edificios cerrados y el panel /admin).
 *  - EDITOR: crear y editar edificios y cambiar su estado.
 *  - Sin sesión: solo lectura pública.
 */
const ROLES = Object.freeze({ ADMIN: 'ADMIN', EDITOR: 'EDITOR' });
const ROLES_VALIDOS = Object.freeze(Object.values(ROLES));

function esRolValido(rol) {
  return ROLES_VALIDOS.includes(rol);
}

module.exports = { ROLES, ROLES_VALIDOS, esRolValido };
