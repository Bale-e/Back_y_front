/**
 * Cierra la sesión: el "jti" del token queda en la lista de revocados hasta
 * que el token venza, y el middleware lo rechaza desde ese momento.
 * El token fijo ADMIN_TOKEN no tiene sesión que cerrar.
 */
class LogoutUseCase {
  constructor({ tokenRevocadoRepository }) {
    this.tokenRevocadoRepository = tokenRevocadoRepository;
  }

  async execute(usuarioAutenticado) {
    if (usuarioAutenticado && usuarioAutenticado.origen === 'jwt') {
      await this.tokenRevocadoRepository.revocar(usuarioAutenticado.jti, usuarioAutenticado.exp * 1000);
    }
    return { ok: true };
  }
}

module.exports = LogoutUseCase;
