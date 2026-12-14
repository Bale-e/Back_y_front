const { DomainError } = require('./DomainError');

class ForbiddenError extends DomainError {
  constructor(message = 'Acceso denegado') {
    super(message);
    this.name = 'ForbiddenError';
    this.statusCode = 403;
  }
}

module.exports = ForbiddenError;
