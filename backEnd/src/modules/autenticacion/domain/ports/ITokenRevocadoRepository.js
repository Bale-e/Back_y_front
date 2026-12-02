/**
 * Puerto de Salida (Driven Port): lista de sesiones cerradas (logout).
 */
class ITokenRevocadoRepository {
  async revocar(jti, expiraEnMs) {
    throw new Error('Método no implementado: revocar');
  }

  async estaRevocado(jti) {
    throw new Error('Método no implementado: estaRevocado');
  }
}

module.exports = ITokenRevocadoRepository;
