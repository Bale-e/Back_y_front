const { DomainError } = require('./DomainError');

class UnauthorizedError extends DomainError {
  constructor(message = 'No autenticado') {
    super(message);
    this.name = 'UnauthorizedError';
    this.statusCode = 401;
  }
}

module.exports = UnauthorizedError;
