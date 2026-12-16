import { Injectable } from '@angular/core';
import { BuildingDefinition, BuildingId, FloorDefinition } from '../models/navegacion.model';

@Injectable({
  providedIn: 'root'
})
export class BuildingRegistryService {
  private buildings: Map<string, BuildingDefinition> = new Map();

  constructor() {
    this.registerDefaults();
  }

  private registerDefaults(): void {
    // Sede (Vista Global del Campus)
    this.register({
      id: 'S',
      name: 'Sede Renca',
      center: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      floors: [
        {
          number: 1,
          label: 'Campus General',
          modelFile: 'Instituto3D-color.obj',
          modelDir: '/assets/3d-models/sede/',
          elevation: 0.05
        }
      ]
    });

    // Edificio A
    this.register({
      id: 'A',
      name: 'Edificio A',
      center: { x: 0, y: 0, z: 0 },
      rotation: { x: -Math.PI / 2, y: Math.PI, z: 0 },
      cameraBaseAlpha: Math.PI / 2,
      cameraRadius: 28,
      corridorAxis: 'x',
      corridorFixedCoord: 0.16,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edifico A - Piso 1.obj', modelDir: '/assets/3d-models/Edificio A/', elevation: 0.05 },
        { number: 2, label: 'Piso 2', modelFile: 'Edificio A - piso 2.obj', modelDir: '/assets/3d-models/Edificio A/', elevation: 0.41 },
        { number: 3, label: 'Piso 3', modelFile: 'Edificio A - piso 3.obj', modelDir: '/assets/3d-models/Edificio A/', elevation: 0.86 }
      ],
      defaultStairs: [
        {
          nombre: 'Escalera Principal',
          worldPos: { x: 9.80, z: 0.16 },
          landing:   { x: 9.80, z: -0.80 },
          threshold: { x: 9.80, z: 0.16 }
        },
        {
          nombre: 'Escalera Secundaria',
          worldPos: { x: -9.21, z: -0.44 },
          landing:   { x: -9.21, z: 0.80 },
          threshold: { x: -9.21, z: -0.44 }
        }
      ]
    });

    // Edificio B
    this.register({
      id: 'B',
      name: 'Edificio B',
      center: { x: 38.8, y: 0, z: -10.4 },
      rotation: { x: -Math.PI / 2, y: Math.PI, z: 0 },
      scale: { x: 1.2, y: 1.2, z: 1.2 },
      cameraBaseAlpha: -Math.PI / 2,
      cameraRadius: 36.4,
      corridorAxis: 'z',
      corridorFixedCoord: -0.50,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio B - Piso 1.obj', modelDir: '/assets/3d-models/Edificio B/', elevation: 0.05 },
        { number: 2, label: 'Piso 2', modelFile: 'Edificio B - Piso 2.obj', modelDir: '/assets/3d-models/Edificio B/', elevation: 0.41 },
        { number: 3, label: 'Piso 3', modelFile: 'Edificio B - Piso 3.obj', modelDir: '/assets/3d-models/Edificio B/', elevation: 0.86 }
      ],
      defaultStairs: [
        {
          nombre: 'Escalera Edificio B',
          worldPos: { x: -0.49, z: -11.40 },
          landing:   { x: -0.49, z: -11.40 },
          threshold: { x: -0.50, z: -3.15 }
        }
      ]
    });

    // Edificio C
    this.register({
      id: 'C',
      name: 'Edificio C',
      center: { x: -52.0, y: 3.1, z: -15.0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      cameraBaseAlpha: Math.PI,
      cameraRadius: 28,
      corridorAxis: 'z',
      corridorFixedCoord: -2.40,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio C - Piso 1.obj', modelDir: '/assets/3d-models/Edificio C/', elevation: 0.05 },
        { number: 2, label: 'Piso 2', modelFile: 'Edificio C - Piso 2.obj', modelDir: '/assets/3d-models/Edificio C/', elevation: 0.41 }
      ],
      defaultStairs: [
        {
          nombre: 'Escalera Edificio C',
          worldPos: { x: -2.20, z: 9.70 },
          landing:   { x: -2.20, z: 9.70 },
          threshold: { x: -2.40, z: 8.00 }
        }
      ]
    });

    // Edificio D
    this.register({
      id: 'D',
      name: 'Edificio D',
      center: { x: -54.0, y: 3.1, z: 7.0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      cameraBaseAlpha: 0,
      cameraRadius: 28,
      corridorAxis: 'z',
      corridorFixedCoord: -0.05,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio D - Piso1.obj', modelDir: '/assets/3d-models/Edificio D/', elevation: 0.05 },
        { number: 2, label: 'Piso 2', modelFile: 'Edificio D - Piso 2.obj', modelDir: '/assets/3d-models/Edificio D/', elevation: 0.41 }
      ],
      defaultStairs: [
        {
          nombre: 'Escalera Edificio D',
          worldPos: { x: -1.00, z: 7.30 },
          landing:   { x: -1.00, z: 7.30 },
          threshold: { x: -0.05, z: 7.30 }
        }
      ]
    });

    // Edificio E
    this.register({
      id: 'E',
      name: 'Edificio E',
      center: { x: -55.0, y: 3.1, z: 30.0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      cameraBaseAlpha: 0,
      cameraRadius: 28,
      corridorAxis: 'z',
      corridorFixedCoord: -0.05,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio E - Piso1 con Letras.obj', modelDir: '/assets/3d-models/Edificio E/', elevation: 0.05 },
        { number: 2, label: 'Piso 2', modelFile: 'Edificio E - Piso2 con Letras.obj', modelDir: '/assets/3d-models/Edificio E/', elevation: 0.41 }
      ],
      defaultStairs: [
        {
          nombre: 'Escalera Edificio E',
          worldPos: { x: -1.00, z: 7.00 },
          landing:   { x: -1.00, z: 7.00 },
          threshold: { x: -0.05, z: 7.00 }
        }
      ]
    });

    // Edificio F
    this.register({
      id: 'F',
      name: 'Edificio F',
      center: { x: -42.1, y: 3.1, z: -32.6 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      cameraBaseAlpha: 0,
      cameraRadius: 28,
      corridorAxis: 'x',
      corridorFixedCoord: 0,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio_F_Piso_1.obj', modelDir: '/assets/3d-models/Edificio F/', elevation: 0.05 },
        { number: 2, label: 'Piso 2', modelFile: 'Edificio_F_Piso_2.obj', modelDir: '/assets/3d-models/Edificio F/', elevation: 0.41 }
      ],
      defaultStairs: [
        {
          nombre: 'Escalera Edificio F',
          worldPos: { x: 9.68, z: -15.03 },
          landing:   { x: 9.68, z: -15.03 },
          threshold: { x: 9.68, z: -15.03 }
        }
      ]
    });

    // Edificio G
    this.register({
      id: 'G',
      name: 'Edificio G',
      center: { x: -22.65, y: 0, z: -31.08 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      cameraBaseAlpha: 0,
      cameraRadius: 28,
      corridorAxis: 'z',
      corridorFixedCoord: -0.35,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio G - Piso 1.obj', modelDir: '/assets/3d-models/Edificio G/', elevation: 0.05 },
        { number: 1.5, label: 'Entrepiso', modelFile: 'Edificio G - Piso 2.obj', modelDir: '/assets/3d-models/Edificio G/', elevation: 0.25 },
        { number: 2, label: 'Piso 2', modelFile: 'Edificio G - Entrepiso.obj', modelDir: '/assets/3d-models/Edificio G/', elevation: 0.41 },
        { number: 3, label: 'Piso 3', modelFile: 'Edificio G - Piso 3.obj', modelDir: '/assets/3d-models/Edificio G/', elevation: 0.86 }
      ],
      defaultStairs: [
        {
          nombre: 'Escalera Edificio G',
          worldPos: { x: -3.80, z: -8.60 },
          landing:   { x: -3.80, z: -8.60 },
          threshold: { x: -0.35, z: -8.60 }
        }
      ]
    });

    // Edificio H
    this.register({
      id: 'H',
      name: 'Edificio H',
      center: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      cameraBaseAlpha: 0,
      cameraRadius: 28,
      corridorAxis: 'x',
      corridorFixedCoord: 0,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio_H_Piso_1.obj', modelDir: '/assets/3d-models/Edificio H/', elevation: 0.05 }
      ]
    });

    // Edificio J
    this.register({
      id: 'J',
      name: 'Edificio J',
      center: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      cameraBaseAlpha: 0,
      cameraRadius: 28,
      corridorAxis: 'x',
      corridorFixedCoord: 0,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio_J_Piso_1.obj', modelDir: '/assets/3d-models/Edificio J/', elevation: 0.05 },
        { number: 2, label: 'Piso 2', modelFile: 'Edificio_J_Piso_2.obj', modelDir: '/assets/3d-models/Edificio J/', elevation: 0.41 }
      ]
    });

    // Edificio K
    this.register({
      id: 'K',
      name: 'Edificio K',
      center: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      cameraBaseAlpha: 0,
      cameraRadius: 28,
      corridorAxis: 'x',
      corridorFixedCoord: 0,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio_K_Piso_1.obj', modelDir: '/assets/3d-models/Edificio K/', elevation: 0.05 },
        { number: 2, label: 'Piso 2', modelFile: 'Edificio_K_Piso_2.obj', modelDir: '/assets/3d-models/Edificio K/', elevation: 0.41 }
      ]
    });

    // Edificio L
    this.register({
      id: 'L',
      name: 'Edificio L',
      center: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      cameraBaseAlpha: 0,
      cameraRadius: 28,
      corridorAxis: 'x',
      corridorFixedCoord: 0,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio_L_Piso_1.obj', modelDir: '/assets/3d-models/Edificio L/', elevation: 0.05 }
      ]
    });

    // Edificio M
    this.register({
      id: 'M',
      name: 'Edificio M',
      center: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
      cameraBaseAlpha: 0,
      cameraRadius: 28,
      corridorAxis: 'x',
      corridorFixedCoord: 0,
      floors: [
        { number: 1, label: 'Piso 1', modelFile: 'Edificio_M_Piso_1.obj', modelDir: '/assets/3d-models/Edificio M/', elevation: 0.05 }
      ]
    });
  }

  public register(def: BuildingDefinition): void {
    this.buildings.set((def.id || '').toUpperCase(), def);
  }

  public getBuilding(id: string | null | undefined): BuildingDefinition | undefined {
    if (!id) return undefined;
    return this.buildings.get(id.toUpperCase());
  }

  public getAllBuildings(): BuildingDefinition[] {
    return Array.from(this.buildings.values());
  }

  public getNavigableBuildings(): BuildingDefinition[] {
    return this.getAllBuildings().filter(b => b.id !== 'S');
  }

  public getFloorsForBuilding(buildingId: string | null | undefined): FloorDefinition[] {
    const bld = this.getBuilding(buildingId);
    return bld ? bld.floors : [];
  }

  public getFloor(buildingId: string | null | undefined, floorOrModel: string | number | null | undefined): FloorDefinition | undefined {
    if (floorOrModel == null) return undefined;
    const floors = this.getFloorsForBuilding(buildingId);
    if (typeof floorOrModel === 'number') {
      return floors.find(f => f.number === floorOrModel);
    }
    const cleanStr = floorOrModel.toString().trim();
    // 1. Por coincidencia exacta de nombre de archivo
    const byFile = floors.find(f => f.modelFile.toLowerCase() === cleanStr.toLowerCase());
    if (byFile) return byFile;

    // 2. Por etiqueta exacta o 'Entrepiso'
    const byLabel = floors.find(f => f.label.toLowerCase() === cleanStr.toLowerCase());
    if (byLabel) return byLabel;

    if (cleanStr.toLowerCase().includes('entre')) {
      const byEntre = floors.find(f => f.label.toLowerCase().includes('entre') || f.modelFile.toLowerCase().includes('entre'));
      if (byEntre) return byEntre;
    }

    // 3. Por número contenido en string (ej. 'Piso 2' -> busca label 'Piso 2' o number 2)
    const num = parseInt(cleanStr.replace(/\D/g, ''), 10);
    if (!isNaN(num)) {
      const byLabelNum = floors.find(f => f.label.toLowerCase().includes(`piso ${num}`));
      if (byLabelNum) return byLabelNum;
      const byNum = floors.find(f => f.number === num);
      if (byNum) return byNum;
    }

    // 4. Por etiqueta parcial
    return floors.find(f => f.label.toLowerCase().includes(cleanStr.toLowerCase()));
  }

  public resolveFloorModel(buildingId: string | null | undefined, floor: string | number | null | undefined): string {
    const found = this.getFloor(buildingId, floor);
    if (found) return found.modelFile;
    if (buildingId === 'S') return 'Instituto3D-color.obj';
    return `Edificio ${buildingId} - Piso ${floor}.obj`;
  }

  public getFloorElevation(piso: string | number | null | undefined, buildingId?: string): number {
    if (piso == null) return 0.05;
    if (buildingId) {
      const f = this.getFloor(buildingId, piso);
      if (f && f.elevation !== undefined) return f.elevation;
    }
    const str = piso.toString().toLowerCase();
    if (str.includes('3')) return 0.86;
    if (str.includes('2')) return 0.41;
    if (str.includes('entre')) return 0.25;
    return 0.05;
  }

  public getDefaultStairs(buildingId: string | null | undefined): any[] {
    const bld = this.getBuilding(buildingId);
    return bld?.defaultStairs || [];
  }
}
