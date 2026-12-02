const { DomainError } = require('./DomainError');

class ConflictError extends DomainError {
  constructor(message = 'Conflicto con el estado actual del recurso') {
    super(message);
    this.name = 'ConflictError';
    this.statusCode = 409;
  }
}

module.exports = ConflictError;
