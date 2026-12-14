const NotFoundError = require('../../../../shared/domain/errors/NotFoundError');
const EdificioDocumentMapper = require('../../infrastructure/mappers/EdificioDocumentMapper');
const { ESTADO_INICIAL, validarTransicion } = require('../../domain/services/ReglasEdificio');

class CambiarEstadoEdificioUseCase {
  constructor(edificioRepository) {
    this.repo = edificioRepository;
  }

  /**
   * @param {string} id
   * @param {{estado: string, motivo?: string|null}} datos  ya validados por validarCambioEstado
   * @param {{id: string, rol: string}} usuario  quien hace el cambio (req.usuario)
   */
  async execute(id, { estado, motivo = null }, usuario) {
    const existente = await this.repo.obtenerPorId(id);
    if (!existente) {
      throw new NotFoundError(`Edificio con ID '${id}' no encontrado`);
    }

    validarTransicion({
      actual: existente.estado || ESTADO_INICIAL,
      nuevo: estado,
      rol: usuario.rol,
      motivo,
    });

    await this.repo.actualizar(id, {
      estado,
      estadoMotivo: estado === 'ACTIVO' ? null : motivo.trim(),
      estadoActualizadoEn: new Date().toISOString(),
      estadoActualizadoPor: usuario.id,
    });
    // actualizar() devuelve solo los campos enviados; se vuelve a leer para responder el edificio completo.
    const completo = await this.repo.obtenerPorId(id);
    return EdificioDocumentMapper.toResponseDto(completo);
  }
}

module.exports = CambiarEstadoEdificioUseCase;
