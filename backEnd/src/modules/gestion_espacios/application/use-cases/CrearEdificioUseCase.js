const ValidationError = require('../../../../shared/domain/errors/ValidationError');
const EdificioDocumentMapper = require('../../infrastructure/mappers/EdificioDocumentMapper');
const { ESTADO_INICIAL, asegurarNombreUnico } = require('../../domain/services/ReglasEdificio');

class CrearEdificioUseCase {
  constructor(edificioRepository) {
    this.repo = edificioRepository;
  }

  async execute(datos) {
    const nombre = datos && (datos.Nombre ?? datos.nombre);
    if (!nombre) {
      throw new ValidationError('El nombre del edificio es obligatorio');
    }
    await asegurarNombreUnico(this.repo, nombre);
    // Todo edificio nuevo parte ACTIVO; el estado solo cambia por el caso de uso CambiarEstado.
    const creado = await this.repo.crear({ ...datos, estado: ESTADO_INICIAL });
    return EdificioDocumentMapper.toResponseDto(creado);
  }
}

module.exports = CrearEdificioUseCase;
