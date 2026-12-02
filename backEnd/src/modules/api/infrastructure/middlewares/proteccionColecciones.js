const ForbiddenError = require('../../../../shared/domain/errors/ForbiddenError');

/**
 * El explorador genérico de Firestore (/admin/firestore/*) puede leer y escribir
 * cualquier documento. Si pudiera tocar "usuarios", quien consiguiera el token
 * fijo podría crearse un usuario ADMIN propio y quedarse con acceso permanente;
 * y con "tokens_revocados" podría reactivar sesiones cerradas.
 *
 * Como no importa qué parámetro use el explorador para indicar la ruta, se
 * revisan todos los textos de la consulta y del cuerpo en busca de esos nombres.
 */
const PROTEGIDAS = /(^|\/)(usuarios|tokens_revocados)(\/|$)/i;

function contieneRutaProtegida(valor, profundidad = 0) {
  if (profundidad > 4 || valor == null) return false;
  if (typeof valor === 'string') return PROTEGIDAS.test(valor.trim());
  if (Array.isArray(valor)) return valor.some((v) => contieneRutaProtegida(v, profundidad + 1));
  if (typeof valor === 'object') return Object.values(valor).some((v) => contieneRutaProtegida(v, profundidad + 1));
  return false;
}

function bloquearColeccionesProtegidas(req, res, next) {
  if (contieneRutaProtegida(req.query) || contieneRutaProtegida(req.body)) {
    return next(new ForbiddenError('Esa colección es de uso interno y no se puede modificar desde el explorador.'));
  }
  next();
}

module.exports = { bloquearColeccionesProtegidas, contieneRutaProtegida };
