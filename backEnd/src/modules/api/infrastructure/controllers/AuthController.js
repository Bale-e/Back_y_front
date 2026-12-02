const LoginUseCase = require('../../../autenticacion/application/use-cases/LoginUseCase');
const LogoutUseCase = require('../../../autenticacion/application/use-cases/LogoutUseCase');
const usuarioRepository = require('../../../autenticacion/infrastructure/repositories/FirestoreUsuarioRepository');
const tokenRevocadoRepository = require('../../../autenticacion/infrastructure/repositories/FirestoreTokenRevocadoRepository');
const passwordHasher = require('../../../autenticacion/infrastructure/services/PasswordHasher');
const tokenService = require('../../../autenticacion/infrastructure/services/TokenService');

const loginUseCase = new LoginUseCase({ usuarioRepository, passwordHasher, tokenService });
const logoutUseCase = new LogoutUseCase({ tokenRevocadoRepository });

async function login(req, res, next) {
  try {
    res.json(await loginUseCase.execute(req.body || {}));
  } catch (error) {
    next(error);
  }
}

async function logout(req, res, next) {
  try {
    res.json(await logoutUseCase.execute(req.usuario));
  } catch (error) {
    next(error);
  }
}

function me(req, res) {
  const { id, email, nombre, rol, exp } = req.usuario;
  res.json({
    usuario: { id, email, nombre, rol },
    expiraEn: exp ? new Date(exp * 1000).toISOString() : null,
  });
}

module.exports = { login, logout, me };
