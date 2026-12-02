const ValidationError = require('../../../../shared/domain/errors/ValidationError');
const ConflictError = require('../../../../shared/domain/errors/ConflictError');
const ForbiddenError = require('../../../../shared/domain/errors/ForbiddenError');

/**
 * Reglas de negocio de los edificios (dominio puro, sin Firestore ni Express).
 *
 * Estados:    ACTIVO · EN_MANTENCION · CERRADO
 * Transiciones permitidas:
 *   ACTIVO        → EN_MANTENCION, CERRADO
 *   EN_MANTENCION → ACTIVO, CERRADO
 *   CERRADO       → EN_MANTENCION   (no se salta directo a ACTIVO)
 * Reglas extra:
 *   - Reabrir un edificio CERRADO (CERRADO → EN_MANTENCION) lo puede hacer solo un ADMIN.
 *   - Pasar a EN_MANTENCION o CERRADO exige un motivo.
 *   - Solo se puede eliminar un edificio CERRADO.
 *   - El nombre no se puede repetir (se ignoran mayúsculas, tildes y espacios de más).
 * Un edificio sin campo "estado" en Firestore se considera ACTIVO.
 */
const ESTADOS = Object.freeze(['ACTIVO', 'EN_MANTENCION', 'CERRADO']);
const ESTADO_INICIAL = 'ACTIVO';

const TRANSICIONES = Object.freeze({
  ACTIVO: ['EN_MANTENCION', 'CERRADO'],
  EN_MANTENCION: ['ACTIVO', 'CERRADO'],
  CERRADO: ['EN_MANTENCION'],
});

function normalizarNombre(nombre) {
  return String(nombre ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function validarTransicion({ actual, nuevo, rol, motivo }) {
  if (!ESTADOS.includes(nuevo)) {
    throw new ValidationError(`Estado inválido. Valores permitidos: ${ESTADOS.join(', ')}.`);
  }
  if (actual === nuevo) {
    throw new ConflictError(`El edificio ya está en estado ${nuevo}.`);
  }
  if (!(TRANSICIONES[actual] || []).includes(nuevo)) {
    throw new ConflictError(
      `No se puede pasar de ${actual} a ${nuevo}. Desde ${actual} solo se puede ir a: ${(TRANSICIONES[actual] || []).join(', ')}.`
    );
  }
  if (actual === 'CERRADO' && rol !== 'ADMIN') {
    throw new ForbiddenError('Solo un administrador puede reabrir un edificio cerrado.');
  }
  if (nuevo !== 'ACTIVO' && !(typeof motivo === 'string' && motivo.trim())) {
    throw new ValidationError(`El motivo es obligatorio para pasar a ${nuevo}.`);
  }
}

function validarEliminacion(estado) {
  if ((estado || ESTADO_INICIAL) !== 'CERRADO') {
    throw new ConflictError('Solo se puede eliminar un edificio en estado CERRADO. Ciérralo primero.');
  }
}

async function asegurarNombreUnico(edificioRepository, nombre, idExcluido = null) {
  const buscado = normalizarNombre(nombre);
  const todos = await edificioRepository.obtenerTodos();
  const repetido = todos.some((e) => e.id !== idExcluido && normalizarNombre(e.nombre) === buscado);
  if (repetido) {
    throw new ConflictError(`Ya existe un edificio con el nombre "${String(nombre).trim()}".`);
  }
}

module.exports = {
  ESTADOS,
  ESTADO_INICIAL,
  TRANSICIONES,
  normalizarNombre,
  validarTransicion,
  validarEliminacion,
  asegurarNombreUnico,
};
