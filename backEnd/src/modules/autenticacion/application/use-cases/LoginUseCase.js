const ValidationError = require('../../../../shared/domain/errors/ValidationError');
const UnauthorizedError = require('../../../../shared/domain/errors/UnauthorizedError');
const { esRolValido } = require('../../domain/roles');

const CREDENCIALES_INVALIDAS = 'Credenciales inválidas.';

class LoginUseCase {
  constructor({ usuarioRepository, passwordHasher, tokenService }) {
    this.usuarioRepository = usuarioRepository;
    this.passwordHasher = passwordHasher;
    this.tokenService = tokenService;
  }

  async execute({ email, password } = {}) {
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      throw new ValidationError('Correo y contraseña son obligatorios.');
    }
    if (email.length > 254 || password.length > 128) {
      throw new UnauthorizedError(CREDENCIALES_INVALIDAS);
    }

    const usuario = await this.usuarioRepository.obtenerPorEmail(email);
    const puedeEntrar = Boolean(usuario && usuario.activo && usuario.passwordHash && esRolValido(usuario.rol));

    // Mismo mensaje y mismo tiempo de respuesta si el correo no existe, la cuenta
    // está desactivada o la clave es incorrecta.
    const valido = puedeEntrar
      ? await this.passwordHasher.comparar(password, usuario.passwordHash)
      : await this.passwordHasher.compararContraFalso(password);

    if (!valido) throw new UnauthorizedError(CREDENCIALES_INVALIDAS);

    const { token, expiraEn } = this.tokenService.firmar(usuario);
    return {
      token,
      tipo: 'Bearer',
      expiraEn: expiraEn.toISOString(),
      usuario: usuario.toPublico(),
    };
  }
}

module.exports = LoginUseCase;
