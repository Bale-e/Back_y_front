const NotFoundError = require('../../../../shared/domain/errors/NotFoundError');
const EdificioDocumentMapper = require('../../infrastructure/mappers/EdificioDocumentMapper');
const { asegurarNombreUnico } = require('../../domain/services/ReglasEdificio');

class ActualizarEdificioUseCase {
  constructor(edificioRepository) {
    this.repo = edificioRepository;
  }

  async execute(id, datos) {
    const existe = await this.repo.obtenerPorId(id);
    if (!existe) {
      throw new NotFoundError(`Edificio con ID '${id}' no encontrado`);
    }
    const nuevoNombre = datos && (datos.Nombre ?? datos.nombre);
    if (nuevoNombre !== undefined) {
      await asegurarNombreUnico(this.repo, nuevoNombre, id);
    }
    await this.repo.actualizar(id, datos);
    // actualizar() devuelve solo los campos enviados; se vuelve a leer para responder el edificio completo.
    const completo = await this.repo.obtenerPorId(id);
    return EdificioDocumentMapper.toResponseDto(completo);
  }
}

module.exports = ActualizarEdificioUseCase;
