const crypto = require('crypto');
const UnauthorizedError = require('../../../../shared/domain/errors/UnauthorizedError');
const ForbiddenError = require('../../../../shared/domain/errors/ForbiddenError');
const { ROLES, esRolValido } = require('../../../autenticacion/domain/roles');

/**
 * Autenticación y roles.
 *
 * Cabecera esperada:  Authorization: Bearer <token>
 * El token puede ser:
 *   1. Un JWT de sesión (se obtiene con POST /auth/login). Es lo normal.
 *   2. El ADMIN_TOKEN fijo (TEMPORAL: solo mientras el panel #admin no use login).
 *      Cuenta como ADMIN. Funciona igual que antes en adminAuth.js, para no romper
 *      el panel de quienes ya lo usan.
 *
 * El rol se lee SIEMPRE de Firestore (no del token): si a alguien se le cambia
 * el rol o se desactiva su cuenta, el cambio vale de inmediato.
 */
const LARGO_MINIMO_TOKEN_FIJO = 8; // el mismo mínimo que tenía adminAuth.js
let avisoTokenCortoEmitido = false;

function compararSeguro(a, b) {
  // Se comparan los hash SHA-256 (mismo largo siempre) con timingSafeEqual:
  // así el tiempo de respuesta no revela cuántos caracteres acertó alguien.
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function crearFabricaDeRoles({
  tokenService,
  usuarioRepository,
  tokenRevocadoRepository,
  leerTokenFijo = () => process.env.ADMIN_TOKEN || 'Inago_Mapa_26', // igual que adminAuth.js original
}) {
  async function identificar(req) {
    const [tipo, token] = String(req.headers.authorization || '').trim().split(/\s+/);
    if (!token || String(tipo).toLowerCase() !== 'bearer') return null;

    const fijo = leerTokenFijo();
    if (fijo) {
      if (fijo.length < LARGO_MINIMO_TOKEN_FIJO) {
        if (!avisoTokenCortoEmitido) {
          avisoTokenCortoEmitido = true;
          console.error(`[auth] ADMIN_TOKEN tiene menos de ${LARGO_MINIMO_TOKEN_FIJO} caracteres: el token fijo queda desactivado.`);
        }
      } else if (compararSeguro(token, fijo)) {
        return { id: 'token-fijo', email: null, nombre: 'Token de administrador', rol: ROLES.ADMIN, origen: 'legacy' };
      }
    }

    if (token.split('.').length !== 3) return null; // no tiene forma de JWT

    const payload = tokenService.verificar(token);
    if (!payload) return null;
    if (await tokenRevocadoRepository.estaRevocado(payload.jti)) return null;

    const usuario = await usuarioRepository.obtenerPorId(payload.sub);
    if (!usuario || !usuario.activo || !esRolValido(usuario.rol)) return null;

    return {
      id: usuario.id,
      email: usuario.email,
      nombre: usuario.nombre,
      rol: usuario.rol,
      jti: payload.jti,
      exp: payload.exp,
      origen: 'jwt',
    };
  }

  // requerirRol() sin argumentos = cualquier usuario autenticado.
  return function requerirRol(...rolesPermitidos) {
    return async function (req, res, next) {
      try {
        const usuario = await identificar(req);
        if (!usuario) throw new UnauthorizedError('Credenciales inválidas o sesión expirada.');
        if (rolesPermitidos.length > 0 && !rolesPermitidos.includes(usuario.rol)) {
          throw new ForbiddenError('No tienes permiso para realizar esta acción.');
        }
        req.usuario = usuario;
        next();
      } catch (error) {
        next(error);
      }
    };
  };
}

// Conexión real (Firestore). Se arma recién en la primera petición para que
// importar este archivo no exija Firebase (útil en las pruebas).
let fabricaReal = null;
function requerirRol(...roles) {
  return (req, res, next) => {
    if (!fabricaReal) {
      fabricaReal = crearFabricaDeRoles({
        tokenService: require('../../../autenticacion/infrastructure/services/TokenService'),
        usuarioRepository: require('../../../autenticacion/infrastructure/repositories/FirestoreUsuarioRepository'),
        tokenRevocadoRepository: require('../../../autenticacion/infrastructure/repositories/FirestoreTokenRevocadoRepository'),
      });
    }
    return fabricaReal(...roles)(req, res, next);
  };
}

module.exports = {
  crearFabricaDeRoles,
  requerirRol,
  requireAuth: requerirRol(),
  requireEditor: requerirRol(ROLES.ADMIN, ROLES.EDITOR),
  requireAdmin: requerirRol(ROLES.ADMIN),
};
