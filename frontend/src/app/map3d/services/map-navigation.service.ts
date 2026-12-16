import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import * as BABYLON from 'babylonjs';
import { EspaciosApiService } from '../../services/espacios-api.service';
import { NavegacionApiService } from '../../services/navegacion-api.service';
import { BuildingId, SelectedLocationInfo } from '../../core/models/navegacion.model';
import { BuildingRegistryService } from '../../core/services/building-registry.service';
import { Locacion } from '../../core/models/locacion.model';

@Injectable({
  providedIn: 'root'
})
export class MapNavigationService {
  private currentBuildingSubject = new BehaviorSubject<BuildingId>('S');
  public currentBuilding$ = this.currentBuildingSubject.asObservable();

  private currentFloorSubject = new BehaviorSubject<string>('Instituto3D-color.obj');
  public currentFloor$ = this.currentFloorSubject.asObservable();

  private selectedLocationSubject = new BehaviorSubject<SelectedLocationInfo | null>(null);
  public selectedLocation$ = this.selectedLocationSubject.asObservable();

  private destinationsSubject = new BehaviorSubject<string[]>([]);
  public destinations$ = this.destinationsSubject.asObservable();

  constructor(
    private espaciosApiService: EspaciosApiService,
    private navegacionApiService: NavegacionApiService,
    private buildingRegistry: BuildingRegistryService
  ) {}

  public setBuilding(building: BuildingId): void {
    this.currentBuildingSubject.next(building);
  }

  public setFloor(floorModel: string): void {
    this.currentFloorSubject.next(floorModel);
  }

  public setSelectedLocation(location: SelectedLocationInfo | null): void {
    this.selectedLocationSubject.next(location);
  }

  private cachedLocations: Locacion[] = [];

  // ── Utilidades de comparación: insensibles a mayúsculas, tildes y espacios ──
  private norm(valor: any): string {
    return (valor ?? '')
      .toString()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/_+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Lee un campo sin importar cómo esté escrito su nombre ("Piso", "piso ", "PISO"...)
  private getCI(obj: any, ...nombres: string[]): any {
    if (!obj) return undefined;
    const claves = Object.keys(obj);
    for (const nombre of nombres) {
      const objetivo = this.norm(nombre);
      // Se revisan TODAS las claves equivalentes (p. ej. "edificioNombre" y "_edificioNombre")
      // y se devuelve la primera que tenga valor.
      for (const clave of claves) {
        if (this.norm(clave) !== objetivo) continue;
        const valor = obj[clave];
        if (valor !== undefined && valor !== null && valor !== '') {
          return valor;
        }
      }
    }
    return undefined;
  }

  // Clave distintiva de un edificio, sirve tanto para el nombre guardado en la
  // base de datos como para el nombre del modelo 3D cargado:
  //   "Edificio B - Piso 3.obj" -> "b"   |   "EDIFICIO b " -> "b"
  //   "Edifico A" -> "a"                 |   "Torre Central" -> "central"
  // No conoce nombres de edificios: cualquier edificio que exista en la BD sirve.
  private claveEdificio(texto: any): string {
    return this.norm(texto)
      .replace(/\.(obj|glb|gltf|fbx|stl|dae)$/, '')
      .replace(/\(.*?\)/g, '')
      .replace(/\b(piso|nivel|planta)\b.*$/, '')
      .replace(/[\s\-–—:,.]+$/, '')
      .replace(/^(edificio|edifico|edif|building|bloque|torre)\s+/, '')
      .trim();
  }

  // "Piso 3", "piso3", "PISO -1", "Locaciones piso 2", "Edificio B - Piso 3.obj",
  // "tercer piso", 3  ->  número de piso (null si no se puede determinar)
  private clavePiso(texto: any): number | null {
    if (texto === null || texto === undefined || texto === '') return null;
    const t = this.norm(texto).replace(/\.(obj|glb|gltf|fbx|stl|dae)$/, '');

    const m = t.match(/\b(piso|nivel|planta)\b(.*)$/);
    const zona = m ? m[2] : t;
    const numero = zona.match(/(-?\d+)/);
    if (numero) return parseInt(numero[1], 10);

    const ordinales: Record<string, number> = {
      primer: 1, primero: 1, primera: 1, segundo: 2, segunda: 2,
      tercer: 3, tercero: 3, tercera: 3, cuarto: 4, cuarta: 4,
      quinto: 5, quinta: 5, sexto: 6, septimo: 7, octavo: 8, noveno: 9, decimo: 10
    };
    for (const palabra of t.split(/[^a-z]+/)) {
      if (ordinales[palabra] !== undefined) return ordinales[palabra];
    }
    if (/(subsuelo|subterraneo|sotano)/.test(t)) return -1;
    return null;
  }

  // Piso de una locación: primero el campo Piso; si no trae número (p. ej. la
  // colección base "Locaciones"), se asume Piso 1, igual que el resto de este servicio.
  private pisoDeLocacion(loc: any): number {
    return this.clavePiso(this.getCI(loc, 'piso', 'floor', 'nivel')) ?? 1;
  }

  // 8, "8", "Cuerpo 8", "cuerpo8" -> 8
  private claveCuerpo(valor: any): number | null {
    if (valor === null || valor === undefined || valor === '') return null;
    const m = this.norm(valor).match(/(\d+)/);
    return m ? parseInt(m[1], 10) : null;
  }

  // Diagnóstico: solo se imprime cuando NO se encuentra información.
  // que empieza con [MAPA-DIAG] desde la consola del navegador (F12).
  private diag(motivo: string, datos: any): void {
    console.warn('[MAPA-DIAG] ' + motivo + ' ' + JSON.stringify(datos));
  }

  // ──────────────────────────────────────────────────────────────
  // Búsqueda estructurada contra los datos de la base de datos:
  //   1° EDIFICIO -> 2° PISO -> 3° SALA (cuerpo)
  // El edificio y el piso se leen del modelo 3D cargado, el cuerpo del mesh
  // clickeado. No hay listas manuales de salas ni edificios escritos a mano.
  // ──────────────────────────────────────────────────────────────
  public async getLocationInfoByMeshNameAsync(meshName: string): Promise<SelectedLocationInfo | null> {
    const normalizedMeshName = (meshName || '').replace(/\s+/g, '').toLowerCase();
    const isBackgroundMesh = (normalizedMeshName.includes('untitled') || normalizedMeshName.includes('fixed') || normalizedMeshName.includes('sede') || normalizedMeshName === 'ground' || normalizedMeshName === 'suelo')
      && !/^cuerpo\d+/i.test(normalizedMeshName);

    if (isBackgroundMesh) {
      return null;
    }

    const cleanMesh = (meshName || '').replace(/\s+/g, '').toLowerCase();
    const match = cleanMesh.match(/^cuerpo(\d+)/i);
    const grupoMatch = cleanMesh.match(/^[a-z]_p\d+_grupo_?(\d+)/i) || cleanMesh.match(/^grupo_?(\d+)/i);
    const roomMatch = cleanMesh.match(/^[a-z](\d{3})/i);
    const genericNumberMatch = cleanMesh.match(/(\d+)/);
    const cuerpoNum = match
      ? parseInt(match[1], 10)
      : (grupoMatch ? parseInt(grupoMatch[1], 10) : (roomMatch ? parseInt(roomMatch[1], 10) : null));

    const currentBld = this.currentBuildingSubject.value;
    const modelo = this.currentFloorSubject.value; // ej. "Edificio B - Piso 3.obj"

    try {
      if (this.cachedLocations.length === 0) {
        this.cachedLocations = await this.espaciosApiService.getLocacionesDeTodosLosEdificios();
      }

      const esSede = currentBld === 'S';
      const nombreEdificioDe = (loc: any) => this.getCI(loc, '_edificioNombre', 'edificioNombre', 'edificio');

      // 1° EDIFICIO
      const claveActual = this.claveEdificio(modelo);
      const delEdificio = esSede
        ? this.cachedLocations
        : this.cachedLocations.filter((loc: any) => this.claveEdificio(nombreEdificioDe(loc)) === claveActual);

      if (!esSede && delEdificio.length === 0) {
        this.diag('edificio_no_encontrado', {
          meshRecibido: meshName,
          modelo,
          edificioClave: claveActual,
          totalLocaciones: this.cachedLocations.length,
          edificiosEnBD: Array.from(new Set(this.cachedLocations.map((l: any) => String(nombreEdificioDe(l)))))
        });
        return null;
      }

      // 2° PISO
      const pisoActual = this.clavePiso(modelo);
      const delPiso = (esSede || pisoActual === null)
        ? delEdificio
        : delEdificio.filter((loc: any) => this.pisoDeLocacion(loc) === pisoActual);

      // 3° SALA
      const found: any = cuerpoNum !== null
        ? delPiso.find((loc: any) => this.claveCuerpo(this.getCI(loc, 'cuerpo')) === cuerpoNum)
        : delPiso.find((loc: any) => {
            const n = (this.getCI(loc, 'nombre') || '').toString().replace(/\s+/g, '').toLowerCase();
            const id = (loc.id || '').toString().replace(/\s+/g, '').toLowerCase();
            return n === cleanMesh || id === cleanMesh || n.includes(cleanMesh);
          }) || delEdificio.find((loc: any) => {
            const n = (this.getCI(loc, 'nombre') || '').toString().replace(/\s+/g, '').toLowerCase();
            const id = (loc.id || '').toString().replace(/\s+/g, '').toLowerCase();
            return n === cleanMesh || id === cleanMesh || n.includes(cleanMesh);
          });

      if (found) {
        const docCuerpo = this.getCI(found, 'cuerpo') ?? this.getCI(found, 'Cuerpo');
        const finalCuerpo = cuerpoNum !== null
          ? cuerpoNum
          : (docCuerpo != null && docCuerpo !== '' ? docCuerpo : undefined);
        const nombre = (this.getCI(found, 'nombre') ?? (finalCuerpo !== undefined ? `Cuerpo ${finalCuerpo}` : cleanMesh.toUpperCase())).toString();
        const tipo = (this.getCI(found, 'tipo') ?? 'Espacio académico').toString();
        const edificioTxt = (nombreEdificioDe(found) ?? currentBld).toString();
        const pisoTxt = `Piso ${this.pisoDeLocacion(found)}`;
        const isStair = /escalera|stair/i.test(tipo) || /escalera|stair/i.test(nombre);
        const cuerpoLabel = finalCuerpo !== undefined ? `Cuerpo ${finalCuerpo}, ` : '';
        return {
          nombre,
          desc: `${tipo} — ${cuerpoLabel}${edificioTxt}, ${pisoTxt}.`,
          edificio: currentBld,
          piso: pisoTxt,
          cuerpo: finalCuerpo,
          tipo,
          isStair
        };
      }

      // Verificación directa para Biblioteca en Edificio A, Piso 2 (Cuerpo 31 y mallas internas)
      const isEdificioA = currentBld === 'A' || claveActual === 'a' || /edificio\s*a/i.test(modelo);
      const isPiso2 = pisoActual === 2 || /piso\s*2/i.test(modelo);
      const libraryCuerpos = [31, 23, 26, 27, 28, 64, 65];

      if (isEdificioA && isPiso2 && (libraryCuerpos.includes(cuerpoNum ?? -1) || /cuerpo31|biblioteca/i.test(cleanMesh))) {
        return {
          nombre: 'Biblioteca',
          desc: 'Biblioteca INACAP — Centro de Recursos para el Aprendizaje. Libros, computadores, salas de estudio y préstamo de material bibliográfico — Edificio A, Piso 2.',
          edificio: 'A',
          piso: 'Piso 2',
          cuerpo: 31,
          tipo: 'Servicio',
          isStair: false
        };
      }

      this.diag('sala_no_encontrada', {
        meshRecibido: meshName,
        cuerpoBuscado: cuerpoNum,
        modelo,
        edificioClave: claveActual,
        pisoActual,
        locacionesDelEdificio: delEdificio.length,
        pisosDelEdificio: Array.from(new Set(delEdificio.map((l: any) => String(this.getCI(l, 'piso'))))),
        locacionesDelPiso: delPiso.length,
        cuerposDelPiso: delPiso.map((l: any) => this.getCI(l, 'cuerpo'))
      });
      return {
        nombre: 'Espacio no registrado',
        desc: `No hay una sala registrada para el Cuerpo ${cuerpoNum} en este edificio y piso.`,
        edificio: currentBld,
        piso: `Piso ${pisoActual ?? 1}`,
        cuerpo: cuerpoNum ?? undefined,
        tipo: 'Desconocido',
        isStair: false
      };
    } catch (err) {
      console.warn('Error al buscar info por meshName:', err);
      return {
        nombre: 'Error al consultar información',
        desc: 'Ocurrió un problema al consultar la base de datos. Intenta nuevamente.',
        edificio: currentBld,
        piso: modelo
      };
    }
  }

  public async findNearestLocationByCoords(point: any, buildingFilter?: string, maxDistance = 80): Promise<SelectedLocationInfo | null> {
    try {
      if (this.cachedLocations.length === 0) {
        this.cachedLocations = await this.espaciosApiService.getLocacionesDeTodosLosEdificios();
      }

      let nearestLoc: any = null;
      let minDistance = Infinity;

      for (const loc of this.cachedLocations) {
        if (buildingFilter === 'S') {
          const locBuilding = (loc._edificioId || loc.Edificio || loc.edificio || '').toString().toUpperCase();
          if (locBuilding && locBuilding !== 'S' && locBuilding !== 'SEDE') {
            if (!loc.Cuerpo && !loc.cuerpo) continue;
          }
        }

        const vec = this.extractVec3(loc);
        if (vec) {
          const dist = BABYLON.Vector3.Distance(point, vec);
          if (dist < minDistance && dist <= maxDistance) {
            minDistance = dist;
            nearestLoc = loc;
          }
        }
      }

      if (nearestLoc) {
        const cuerpoNum = nearestLoc.Cuerpo ?? nearestLoc.cuerpo;
        let name = nearestLoc.Nombre || nearestLoc.nombre;
        if (buildingFilter === 'S' || !name) {
          name = cuerpoNum ? `Cuerpo ${cuerpoNum}` : (name || 'Cuerpo Inacap');
        }
        const tipo = nearestLoc.Tipo || nearestLoc.tipo || 'Espacio académico';
        const edificio = nearestLoc.Edificio || nearestLoc._edificioId || 'S';
        const piso = nearestLoc.Piso || nearestLoc.piso || 'General';
        return {
          nombre: name,
          desc: `${tipo} — ${edificio ? 'Edificio ' + edificio : 'Sede Renca'}${piso ? ', ' + piso : ''}.`,
          edificio,
          piso
        };
      }
    } catch (err) {
      console.warn('Error al buscar locación cercana por coordenadas:', err);
    }
    return null;
  }

  public async loadDestinations(): Promise<string[]> {
    try {
      const locaciones = await this.espaciosApiService.getLocacionesDeTodosLosEdificios();
      this.cachedLocations = locaciones;
      const names = locaciones
        .map((loc: any) => loc.Nombre || loc.nombre)
        .filter((name: string) => typeof name === 'string' && name.trim() !== '');

      const uniqueNames = Array.from(new Set(names));
      this.destinationsSubject.next(uniqueNames as string[]);
      return uniqueNames as string[];
    } catch (error) {
      console.error('Error al cargar destinos:', error);
      return [];
    }
  }

  public async findLocationByName(destinationName: string): Promise<Locacion | null> {
    try {
      if (this.cachedLocations.length === 0) {
        this.cachedLocations = await this.espaciosApiService.getLocacionesDeTodosLosEdificios();
      }

      const clean = (s: string) => (s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const query = clean(destinationName);

      // 1. Coincidencia exacta
      let target = this.cachedLocations.find((loc: any) => {
        const name = clean(loc.Nombre || loc.nombre || '');
        return name === query;
      });
      if (target) return target;

      // 2. Coincidencia con o sin prefijo "sala ", "aula ", "oficina ", "laboratorio ", etc.
      const queryWithoutPrefix = query.replace(/^(sala|aula|lab|laboratorio|oficina|banos?|banio)\s+/i, '');
      target = this.cachedLocations.find((loc: any) => {
        const name = clean(loc.Nombre || loc.nombre || '');
        const nameWithoutPrefix = name.replace(/^(sala|aula|lab|laboratorio|oficina|banos?|banio)\s+/i, '');
        return nameWithoutPrefix === queryWithoutPrefix || name === queryWithoutPrefix || nameWithoutPrefix === query;
      });
      if (target) return target;

      // 3. Coincidencia por código de sala (ej. a101, b304, c101, c102, a204)
      const codeMatch = query.match(/[a-e]\d{3}/i);
      if (codeMatch) {
        const code = codeMatch[0];
        target = this.cachedLocations.find((loc: any) => {
          const name = clean(loc.Nombre || loc.nombre || '');
          return name.includes(code);
        });
        if (target) return target;
      }

      // Búsqueda y resolución de Biblioteca
      if (/biblioteca|library/i.test(query)) {
        target = this.cachedLocations.find((loc: any) => {
          const name = clean(loc.Nombre || loc.nombre || '');
          const ed = (loc._edificioId || loc.Edificio || loc.edificio || '').toString().toUpperCase();
          return /biblioteca|library/i.test(name) && (!ed || ed === 'A');
        });
        if (target) return target;

        // Fallback dinámico para Biblioteca en Edificio A, Piso 2 (Cuerpo 31)
        return {
          id: 'biblioteca_A_P2',
          Nombre: 'Biblioteca',
          nombre: 'Biblioteca',
          Tipo: 'Servicio',
          tipo: 'Servicio',
          Edificio: 'Edificio A',
          edificio: 'A',
          _edificioId: 'A',
          _edificioNombre: 'Edificio A',
          Piso: 'Piso 2',
          piso: 'Piso 2',
          Cuerpo: 31,
          cuerpo: 31,
          MeshName: 'Cuerpo31',
          meshName: 'Cuerpo31',
          coordenadas: { x: 41.05, y: 0.41, z: 11.70 }
        } as any;
      }

      // 4. Búsqueda y resolución de Baños
      if (/ba[nñ]o/i.test(query)) {
        const isDamas = /dama|mujer|femenino/i.test(query);
        const isVarones = /varon|hombre|masculino/i.test(query);
        const pMatch = query.match(/piso\s*(\d)/i);
        const pisoNum = pMatch ? pMatch[1] : '1';
        const edMatch = query.match(/edificio\s*([a-e])|\b([a-e])\b/i);
        const edId: BuildingId = edMatch ? ((edMatch[1] || edMatch[2]).toUpperCase() as BuildingId) : 'A';

        // Buscar en las locaciones cacheadas
        target = this.cachedLocations.find((loc: any) => {
          const name = clean(loc.Nombre || loc.nombre || '');
          const locEd = (loc._edificioId || loc.Edificio || loc.edificio || '').toString().toUpperCase();
          const locPiso = (loc.Piso || loc.piso || '').toString();
          const matchEd = !edId || locEd.includes(edId);
          const matchPiso = locPiso.includes(pisoNum);
          const isBano = /ba[nñ]o/i.test(name) || /ba[nñ]o/i.test(loc.Tipo || loc.tipo || '');
          return isBano && matchEd && matchPiso;
        });
        if (target) return target;

        // Fallback dinámico si no está registrado en Firestore
        if (edId === 'A') {
          const cuerpoNum = isVarones ? 11 : 10;
          const yElev = pisoNum === '3' ? 0.86 : (pisoNum === '2' ? 0.41 : 0.05);
          return {
            id: `bano_A_P${pisoNum}_${isVarones ? 'V' : 'D'}`,
            Nombre: destinationName,
            Tipo: 'Baño',
            Edificio: 'Edificio A',
            _edificioId: 'A',
            _edificioNombre: 'Edificio A',
            Piso: `Piso ${pisoNum}`,
            Cuerpo: cuerpoNum,
            coordenadas: { x: isVarones ? 4.20 : 3.50, y: yElev, z: 0.16 }
          } as any;
        } else if (edId === 'C') {
          const mesh = isVarones ? 'C_P1_Grupo_11' : 'C_P1_Grupo_10';
          return {
            id: `bano_C_P1_${isVarones ? 'V' : 'D'}`,
            Nombre: destinationName,
            Tipo: 'Baño',
            Edificio: 'Edificio C',
            _edificioId: 'C',
            _edificioNombre: 'Edificio C',
            Piso: 'Piso 1',
            MeshName: mesh,
            Cuerpo: isVarones ? 11 : 10,
            coordenadas: { x: -2.20, y: 0.05, z: isVarones ? 15.50 : 13.80 }
          } as any;
        }
      }

      // 4b. Alias para Casino / Cafetería en Sede
      if (/\bcasino\b/i.test(query)) {
        target = this.cachedLocations.find((loc: any) => {
          const name = clean(loc.Nombre || loc.nombre || '');
          return /cafeteria|casino/i.test(name);
        });
        if (target) return target;
      }

      // 5. Fallback para salas conocidas (A101, A204, B304, C101, C102)
      if (codeMatch) {
        const code = codeMatch[0].toUpperCase();
        const ed = code.charAt(0) as BuildingId;
        const pisoDigit = code.charAt(1);
        const yElev = pisoDigit === '3' ? 0.86 : (pisoDigit === '2' ? 0.41 : 0.05);
        let coords = { x: 0, y: yElev, z: 0 };
        if (code === 'A101') coords = { x: -9.00, y: 0.05, z: 0.16 };
        else if (code === 'A204') coords = { x: 2.80, y: 0.41, z: 0.16 };
        else if (code === 'B304') coords = { x: -0.49, y: 0.86, z: -4.50 };
        else if (code === 'C101') coords = { x: -2.40, y: 0.05, z: 4.80 };
        else if (code === 'C102') coords = { x: -2.40, y: 0.05, z: 2.50 };

        return {
          id: `fallback_${code}`,
          Nombre: destinationName,
          Tipo: 'Sala',
          Edificio: `Edificio ${ed}`,
          _edificioId: ed,
          _edificioNombre: `Edificio ${ed}`,
          Piso: `Piso ${pisoDigit}`,
          MeshName: code,
          coordenadas: coords
        } as any;
      }

      return null;
    } catch (err) {
      console.error('Error buscando locación:', err);
      return null;
    }
  }

  public extractVec3(obj: any): BABYLON.Vector3 | null {
    if (!obj || typeof obj !== 'object') return null;
    const nested =
      obj['Coordenadas3D'] ?? obj['Coordenadas 3D'] ?? obj['Coordendas 3D'] ??
      obj['Coordenadas'] ?? obj['coordenadas'] ??
      obj['coordinates'] ?? obj['coords'] ?? null;
    const src = nested ?? obj;

    const getField = (o: any, f: string) => {
      const k = Object.keys(o || {}).find(key => key.toLowerCase() === f.toLowerCase());
      return k ? parseFloat(o[k]) : null;
    };

    const x = getField(src, 'x');
    const y = getField(src, 'y');
    const z = getField(src, 'z');

    if (x != null && !isNaN(x) && y != null && !isNaN(y) && z != null && !isNaN(z)) {
      return new BABYLON.Vector3(x, y, z);
    }
    return null;
  }

  /**
   * Extrae las coordenadas 3D de una locación normalizando coordenadas crudas
   * del OBJ de Edificio A Piso 1 al sistema mundo de BabylonJS si aún no fueron convertidas.
   */
  private extractLocWorldVec3(loc: any, edificio: BuildingId, piso: string): BABYLON.Vector3 | null {
    const raw = this.extractVec3(loc);
    if (!raw) return null;
    const isEdA = (edificio || '').toUpperCase() === 'A';
    const floorNum = this.clavePiso(piso) ?? 1;
    if (isEdA && floorNum === 1 && (raw.x > 7 || raw.y > 4)) {
      const xMundo = Number(((raw.x - 22.74) * 0.51).toFixed(2));
      const zMundo = Number(((raw.y - 6.15) * 0.51).toFixed(2));
      return new BABYLON.Vector3(xMundo, 0.05, zMundo);
    }
    return raw;
  }

  private getPisoFromLoc(loc: any): string {
    if (!loc) return 'Piso 1';
    const raw = loc.Piso ?? loc['Piso '] ?? loc.piso ?? loc['piso '] ?? loc.floor ?? loc.Floor ?? loc._coleccionPiso ?? loc._coleccion;
    if (!raw) return 'Piso 1';
    const str = raw.toString().trim();
    if (/entre/i.test(str)) return 'Entrepiso';
    if (/3/i.test(str)) return 'Piso 3';
    if (/2/i.test(str)) return 'Piso 2';
    if (/-1|sub/i.test(str)) return 'Piso -1';
    if (/1/i.test(str)) return 'Piso 1';
    if (/^\d+$/.test(str)) return `Piso ${str}`;
    if (/^piso\s*\d+/i.test(str)) {
      const num = str.replace(/[^0-9-]/g, '');
      return `Piso ${num}`;
    }
    return str;
  }

  public getPisoFromModel(modelName: string): string {
    const lower = (modelName || '').toLowerCase();
    if (lower.includes('3')) return 'Piso 3';
    if (lower.includes('2')) return 'Piso 2';
    if (lower.includes('1')) return 'Piso 1';
    return 'Piso 1';
  }

  private cleanRoutePoints(points: BABYLON.Vector3[]): BABYLON.Vector3[] {
    const result: BABYLON.Vector3[] = [];
    for (const pt of points) {
      if (result.length === 0) {
        result.push(pt.clone());
      } else {
        const prev = result[result.length - 1];
        if (BABYLON.Vector3.Distance(prev, pt) >= 0.15) {
          result.push(pt.clone());
        }
      }
    }
    if (points.length > 0 && result.length > 0) {
      const lastOrig = points[points.length - 1];
      const lastRes = result[result.length - 1];
      if (BABYLON.Vector3.Distance(lastRes, lastOrig) > 0.05) {
        result.push(lastOrig.clone());
      } else {
        result[result.length - 1] = lastOrig.clone();
      }
    }
    return result;
  }

  /**
   * Calcula los dos tramos de una ruta entre pisos diferentes de forma continua:
   * Tramo 1: Piso origen -> Pasillo -> Descanso interior de la escalera seleccionada.
   * Tramo 2: Descanso interior en piso destino -> Umbral del pasillo -> Doble en el piso
   *          de frente con el pasillo -> Pasillo principal -> Sala final.
   */
  private async calculateMultiFloorLegs(
    loc: any,
    destinationName: string,
    currentPiso: string,
    targetPiso: string,
    edificio: BuildingId
  ): Promise<{
    chosenStairName: string;
    stairWorldPos: { x: number; z: number };
    leg1Points: BABYLON.Vector3[];
    leg2Points: BABYLON.Vector3[];
    direction: 'up' | 'down';
    destCoord: BABYLON.Vector3;
  } | null> {
    // 1. Obtener la coordenada de destino en coordenadas mundo
    let destCoord: BABYLON.Vector3 | null = null;
    const backendTargetRoute = await this.navegacionApiService.getRutaEnriquecida(destinationName, {
      edificio,
      piso: targetPiso
    }).catch(() => null);

    if (backendTargetRoute && Array.isArray(backendTargetRoute.coordinates) && backendTargetRoute.coordinates.length > 0) {
      const coords = backendTargetRoute.coordinates;
      const last = coords[coords.length - 1];
      destCoord = new BABYLON.Vector3(last[0], last[1], last[2]);
    } else {
      const docCoord = this.extractLocWorldVec3(loc, edificio, targetPiso);
      if (docCoord) {
        destCoord = new BABYLON.Vector3(docCoord.x, Math.max(docCoord.y, 0.05), docCoord.z);
      }
    }

    if (!destCoord) return null;

    const currentY = this.buildingRegistry.getFloorElevation(currentPiso, edificio);
    const targetY  = this.buildingRegistry.getFloorElevation(targetPiso, edificio);

    destCoord.y = targetY;

    // Dirección vertical de la animación
    const fromNum = parseInt(currentPiso.replace(/\D/g, ''), 10) || 1;
    const toNum   = parseInt(targetPiso.replace(/\D/g, ''), 10) || 1;
    const direction: 'up' | 'down' = toNum >= fromNum ? 'up' : 'down';

    // 2. Obtener escaleras desde la definición del edificio
    const stairsList = this.buildingRegistry.getDefaultStairs(edificio);
    if (!stairsList || stairsList.length === 0) {
      console.warn(`[MapNav Diagnostic] ⚠️ DATOS FALTANTES EN FIRESTORE:
  • Escalera no encontrada en 'navigation-paths/NavPathEdificio${edificio}-${currentPiso.replace(/\s+/g, '')}'.
  • Dónde agregarlo: En la colección 'navigation-paths', agregar 'Escalera': { x, y, z } en el mapa 'Accesos'.
  • Fallback: Se aplicaron coordenadas de circulación vertical estándar.`);
    }

    // Seleccionar la escalera más cercana al destino en planta (X, Z)
    let chosenStair = stairsList[0];
    let minDist = Infinity;
    for (const stair of stairsList) {
      const dist = Math.hypot(destCoord.x - stair.worldPos.x, destCoord.z - stair.worldPos.z);
      if (dist < minDist) {
        minDist = dist;
        chosenStair = stair;
      }
    }

    // ── Tramo 1: En piso actual hacia el interior de la escalera seleccionada ──
    const rawLeg1: BABYLON.Vector3[] = [];

    if (edificio === 'A') {
      const isSecundaria = chosenStair.nombre.includes('Secundaria');
      const entrance = new BABYLON.Vector3(11.60, currentY, 0.50);
      const eastApproach = new BABYLON.Vector3(10.25, currentY, 0.52);
      const eastJunction = new BABYLON.Vector3(9.80, currentY, 0.16);

      if (isSecundaria) {
        const westJunction = new BABYLON.Vector3(-9.21, currentY, -0.44);
        const westLanding  = new BABYLON.Vector3(-9.21, currentY, 0.80);
        rawLeg1.push(entrance, eastApproach, eastJunction, westJunction, westLanding);
      } else {
        const eastLanding = new BABYLON.Vector3(9.80, currentY, -0.80);
        rawLeg1.push(entrance, eastApproach, eastJunction, eastLanding);
      }
    } else if (edificio === 'B') {
      const fromFloorNum = this.clavePiso(currentPiso) ?? 1;
      if (fromFloorNum === 1) {
        rawLeg1.push(
          new BABYLON.Vector3(9.75, currentY, -1.33),
          new BABYLON.Vector3(7.91, currentY, -1.50),
          new BABYLON.Vector3(6.60, currentY, -1.54),
          new BABYLON.Vector3(4.41, currentY, -1.64),
          new BABYLON.Vector3(3.83, currentY, -2.60)
        );
      } else if (fromFloorNum === 2) {
        rawLeg1.push(
          new BABYLON.Vector3(-3.50, currentY, -1.90),
          new BABYLON.Vector3(3.18, currentY, -1.90),
          new BABYLON.Vector3(3.18, currentY, -2.85),
          new BABYLON.Vector3(3.25, currentY, -3.18),
          new BABYLON.Vector3(4.08, currentY, -3.15)
        );
      } else {
        const entranceB = new BABYLON.Vector3(-0.50, currentY, -0.78);
        const thresholdB = new BABYLON.Vector3(-0.50, currentY, -3.15);
        const landingB   = new BABYLON.Vector3(-0.49, currentY, -11.40);
        rawLeg1.push(entranceB, thresholdB, landingB);
      }
    } else if (edificio === 'C') {
      const entranceC = new BABYLON.Vector3(4.60, currentY, 10.00);
      const approachC = new BABYLON.Vector3(1.30, currentY, 9.90);
      const landingC  = new BABYLON.Vector3(-2.20, currentY, 9.70);
      rawLeg1.push(entranceC, approachC, landingC);
    } else if (edificio === 'D') {
      const entranceD = new BABYLON.Vector3(-0.05, currentY, 11.10);
      const thresholdD = new BABYLON.Vector3(-0.05, currentY, 7.30);
      const landingD  = new BABYLON.Vector3(-1.00, currentY, 7.30);
      rawLeg1.push(entranceD, thresholdD, landingD);
    } else if (edificio === 'G') {
      const entranceG = new BABYLON.Vector3(-0.35, currentY, -9.50);
      const thresholdG = new BABYLON.Vector3(-0.35, currentY, -8.60);
      const landingG  = new BABYLON.Vector3(-3.80, currentY, -8.60);
      rawLeg1.push(entranceG, thresholdG, landingG);
    }

    const leg1Points = this.cleanRoutePoints(rawLeg1);

    // ── Tramo 2: En piso destino, sale de la escalera, dobla en el piso y va a la sala ──
    const rawLeg2: BABYLON.Vector3[] = [];

    if (edificio === 'A') {
      const isSecundaria = chosenStair.nombre.includes('Secundaria');

      if (!isSecundaria) {
        // Escalera Principal (Este):
        // P0: descanso interior de la escalera (mismas coords X/Z que el final del tramo 1)
        const pLanding = new BABYLON.Vector3(9.80, targetY, -0.80);
        // P1: umbral de salida al pasillo central
        const pThreshold = new BABYLON.Vector3(9.80, targetY, 0.16);
        // P2: dobla en el piso y se encuentra de frente con el pasillo
        const facingX = destCoord.x < 9.80 ? Math.max(destCoord.x, 8.80) : Math.min(destCoord.x, 10.80);
        const pFacing = new BABYLON.Vector3(facingX, targetY, 0.16);
        // P3: punto sobre el pasillo alineado con la sala
        const pCorridor = new BABYLON.Vector3(destCoord.x, targetY, 0.16);
        // P4: dentro de la sala destino
        const pDest = new BABYLON.Vector3(destCoord.x, targetY, destCoord.z);

        rawLeg2.push(pLanding, pThreshold, pFacing, pCorridor, pDest);
      } else {
        // Escalera Secundaria (Oeste):
        // P0: descanso interior de la escalera
        const pLanding = new BABYLON.Vector3(-9.21, targetY, 0.80);
        // P1: umbral de salida al pasillo central
        const pThreshold = new BABYLON.Vector3(-9.21, targetY, -0.44);
        // P2: dobla en el piso y se encuentra de frente con el pasillo (hacia el este)
        const facingX = destCoord.x > -9.21 ? Math.min(destCoord.x, -8.21) : Math.max(destCoord.x, -10.21);
        const pFacing = new BABYLON.Vector3(facingX, targetY, -0.44);
        // P3: punto sobre el pasillo alineado con la sala
        const pCorridor = new BABYLON.Vector3(destCoord.x, targetY, -0.44);
        // P4: dentro de la sala destino
        const pDest = new BABYLON.Vector3(destCoord.x, targetY, destCoord.z);

        rawLeg2.push(pLanding, pThreshold, pFacing, pCorridor, pDest);
      }
    } else if (edificio === 'B') {
      const toFloorNum = this.clavePiso(targetPiso) ?? 2;
      if (toFloorNum === 1) {
        rawLeg2.push(
          new BABYLON.Vector3(3.90, targetY, -2.60),
          new BABYLON.Vector3(3.90, targetY, -1.30),
          new BABYLON.Vector3(destCoord.x, targetY, -1.30),
          destCoord.clone()
        );
      } else if (toFloorNum === 2) {
        // Piso 2 de Edificio B: desde escalera (4.08, -3.15) -> (3.25, -3.18) -> (3.18, -2.85) -> pasillo en Z = -1.90
        rawLeg2.push(
          new BABYLON.Vector3(4.08, targetY, -3.15),
          new BABYLON.Vector3(3.25, targetY, -3.18),
          new BABYLON.Vector3(3.18, targetY, -2.85),
          new BABYLON.Vector3(3.18, targetY, -1.90),
          new BABYLON.Vector3(destCoord.x, targetY, -1.90),
          destCoord.clone()
        );
      } else {
        // Piso 3 de Edificio B: el pasillo principal corre a lo largo del eje Z en X = -0.50
        const pLanding   = new BABYLON.Vector3(-0.49, targetY, -11.40);
        const pThreshold = new BABYLON.Vector3(-0.50, targetY, -3.15);
        const pCorridor  = new BABYLON.Vector3(-0.50, targetY, destCoord.z);
        const pDest      = new BABYLON.Vector3(destCoord.x, targetY, destCoord.z);
        rawLeg2.push(pLanding, pThreshold, pCorridor, pDest);
      }
    } else if (edificio === 'C') {
      // Escalera Edificio C
      const pLanding   = new BABYLON.Vector3(-2.20, targetY, 9.70);
      const pThreshold = new BABYLON.Vector3(-2.40, targetY, 8.00);
      const pCorridor  = new BABYLON.Vector3(-2.40, targetY, destCoord.z);
      const pDest      = new BABYLON.Vector3(destCoord.x, targetY, destCoord.z);

      rawLeg2.push(pLanding, pThreshold, pCorridor, pDest);
    } else if (edificio === 'D') {
      // Escalera Edificio D
      const pLanding   = new BABYLON.Vector3(-1.00, targetY, 7.30);
      const pThreshold = new BABYLON.Vector3(-0.05, targetY, 7.30);
      const pCorridor  = new BABYLON.Vector3(-0.05, targetY, destCoord.z);
      const pDest      = new BABYLON.Vector3(destCoord.x, targetY, destCoord.z);

      rawLeg2.push(pLanding, pThreshold, pCorridor, pDest);
    } else if (edificio === 'G') {
      // Escalera Edificio G
      const pLanding   = new BABYLON.Vector3(-3.80, targetY, -8.60);
      const pThreshold = new BABYLON.Vector3(-0.35, targetY, -8.60);
      const pCorridor  = new BABYLON.Vector3(-0.35, targetY, destCoord.z);
      const pDest      = new BABYLON.Vector3(destCoord.x, targetY, destCoord.z);

      rawLeg2.push(pLanding, pThreshold, pCorridor, pDest);
    }

    const leg2Points = this.cleanRoutePoints(rawLeg2);

    return {
      chosenStairName: chosenStair.nombre,
      stairWorldPos: chosenStair.worldPos,
      leg1Points,
      leg2Points,
      direction,
      destCoord
    };
  }

  /**
   * Determina desde los navigation-paths de la base de datos el conector de salida hacia el edificio destino
   */
  public async findConnectorToBuilding(
    sourceBuilding: BuildingId,
    targetBuilding: BuildingId,
    piso: string
  ): Promise<{ name: string; position: { x: number; y: number; z: number } }> {
    try {
      const paths = await this.navegacionApiService.getNavigationPathsByEdificioYPiso(sourceBuilding, piso);
      for (const p of paths) {
        const accesos = (p as any).Accesos || (p as any).accesos;
        if (!accesos) continue;
        const entries = Array.isArray(accesos)
          ? accesos.map((v, i) => [`Acceso${i+1}`, v])
          : Object.entries(accesos);

        for (const [key, val] of entries) {
          const kClean = key.replace(/[^a-z0-9]/gi, '').toLowerCase();
          const targetKey = targetBuilding.toLowerCase();
          const matchesTarget = new RegExp(`conector(?:edificio|hacia|a)?${targetKey}(?:$|piso|\\d)`).test(kClean);
          if (matchesTarget) {
            const pt = (val as any).Coordenadas3D || (val as any)['Coordenadas 3D'] || (val as any).Coordenadas || (val as any).coordenadas || val;
            if (pt && typeof pt === 'object') {
              const x = pt.x ?? pt.X ?? pt.CoordX;
              const y = pt.y ?? pt.Y ?? pt.CoordY ?? 0.05;
              const z = pt.z ?? pt.Z ?? pt.CoordZ;
              if (x != null && z != null) {
                return {
                  name: key,
                  position: { x: Number(x), y: Number(y), z: Number(z) }
                };
              }
            }
          }
        }
      }
    } catch {
      // Usar coordenadas de respaldo si la consulta falla
    }

    console.warn(`[MapNav Diagnostic] ⚠️ DATOS FALTANTES EN FIRESTORE:
  • Conector inter-edificio no encontrado: Edificio ${sourceBuilding} → Edificio ${targetBuilding} (${piso}).
  • Documento esperado: 'navigation-paths/NavPathEdificio${sourceBuilding}-${piso.replace(/\s+/g, '')}'
  • Dónde agregarlo: En la colección 'navigation-paths', dentro del mapa 'Accesos', agregar 'ConectorEdificio${targetBuilding}': { x, y, z }.
  • Fallback: Se aplicaron coordenadas de empalme geométricas predeterminadas.`);

    const getFloorY = (p: string) => this.buildingRegistry.getFloorElevation(p, sourceBuilding);
    const pNum = (piso || '').toString().replace(/\D/g, '') || '1';

    if (sourceBuilding === 'A' && targetBuilding === 'B') {
      const z = pNum === '3' ? -0.11 : pNum === '2' ? 0.51 : 0.64;
      const x = pNum === '3' ? 11.55 : pNum === '2' ? 11.60 : 11.65;
      return {
        name: 'ConectorEdificioB',
        position: { x, y: getFloorY(piso), z }
      };
    }
    if (sourceBuilding === 'B' && targetBuilding === 'A') {
      const x = pNum === '3' ? -0.10 : pNum === '2' ? -3.50 : -5.20;
      const z = pNum === '3' ? -8.70 : pNum === '2' ? -2.70 : -1.90;
      return {
        name: 'ConectorEdificioA',
        position: { x, y: getFloorY(piso), z }
      };
    }
    if (sourceBuilding === 'C' && targetBuilding === 'D') {
      return {
        name: 'ConectorEdificioD',
        position: { x: -2.40, y: getFloorY(piso), z: -2.20 }
      };
    }
    if (sourceBuilding === 'C' && targetBuilding === 'E') {
      return {
        name: 'ConectorEdificioE',
        position: { x: -3.160340012066989, y: 0.1469096839427877, z: 1.6463125327081438 }
      };
    }
    if (sourceBuilding === 'D' && targetBuilding === 'C') {
      return {
        name: 'ConectorEdificioC',
        position: { x: -0.05, y: getFloorY(piso), z: 11.10 }
      };
    }
    if (sourceBuilding === 'E' && targetBuilding === 'C') {
      return {
        name: 'ConectorEdificioC',
        position: { x: -10.257817831379821, y: 0.28873252858175036, z: 0.5507832656850731 }
      };
    }
    return {
      name: `ConectorEdificio${targetBuilding}`,
      position: { x: 0, y: getFloorY(piso), z: 0 }
    };
  }

  /**
   * Determina la dirección de la animación horizontal / lateral ('left' | 'right')
   * entre dos edificios basándose en las uniones de los pasillos registradas en la
   * base de datos (colección navigation-paths / Accesos) y la topología del campus.
   *
   * Ejemplos:
   *   - A -> B: salida este (+X en A) -> entra por la derecha ('right').
   *   - B -> A: regreso a A -> entra por la izquierda ('left').
   *   - C -> D: ala norte hacia D -> entra por la derecha ('right').
   *   - D -> C: regreso a C -> entra por la izquierda ('left').
   */
  public async getInterBuildingLateralDirection(
    sourceBuilding: BuildingId,
    targetBuilding: BuildingId,
    piso: string | number = 1
  ): Promise<'left' | 'right'> {
    const src = (sourceBuilding || '').toUpperCase() as BuildingId;
    const tgt = (targetBuilding || '').toUpperCase() as BuildingId;

    if (src === tgt) {
      return 'right';
    }

    const pisoStr = typeof piso === 'number' ? `Piso ${piso}` : (piso || 'Piso 1');

    try {
      // 1. Consultar conector en Firestore (colección navigation-paths)
      const connector = await this.findConnectorToBuilding(src, tgt, pisoStr);
      if (connector && connector.position) {
        const pos = connector.position;
        // En Edificio A: pasillo longitudinal en X, centro en X=0.
        // Conector con X > 0 implica salida hacia el extremo derecho (+X hacia B)
        if (src === 'A') {
          return pos.x >= 0 ? 'right' : 'left';
        }
        // En Edificio B: pasillo longitudinal en Z.
        // El acceso inicial conecta a A por el costado izquierdo
        if (src === 'B') {
          return 'left';
        }
        // En Edificio C: conector hacia D está en Z negativo (-2.20), avance a la derecha
        if (src === 'C' && tgt === 'D') {
          return 'right';
        }
        // En Edificio D: conector hacia C está en Z positivo (11.10), regreso hacia la izquierda
        if (src === 'D' && tgt === 'C') {
          return 'left';
        }
        if (src === 'C' && tgt === 'E') {
          return 'left';
        }
        if (src === 'E' && tgt === 'C') {
          return 'right';
        }
        if (src === 'D' && tgt === 'E') {
          return 'right';
        }
        if (src === 'E' && tgt === 'D') {
          return 'left';
        }
      }
    } catch {
      // Continuar con topología espacial si la consulta falla
    }

    // 2. Reglas topológicas conocidas de uniones de pasillos entre edificios
    if (src === 'A' && tgt === 'B') return 'right';
    if (src === 'B' && tgt === 'A') return 'left';
    if (src === 'C' && tgt === 'D') return 'right';
    if (src === 'D' && tgt === 'C') return 'left';
    if (src === 'C' && tgt === 'E') return 'left';
    if (src === 'E' && tgt === 'C') return 'right';
    if (src === 'D' && tgt === 'E') return 'right';
    if (src === 'E' && tgt === 'D') return 'left';

    // 3. Posicionamiento relativo en el campus (eje este-oeste)
    const bldSrc = this.buildingRegistry.getBuilding(src);
    const bldTgt = this.buildingRegistry.getBuilding(tgt);
    if (bldSrc && bldTgt) {
      return bldTgt.center.x >= bldSrc.center.x ? 'right' : 'left';
    }

    return (src === 'A' || src === 'C') ? 'right' : 'left';
  }

  /**
   * Calcula la ruta completa inter-edificios conectando mediante los pasillos y conectores de la BD:
   * 1. Tramo en edificio origen hasta el conector de salida.
   * 2. Transición lateral hacia el edificio destino (aparece desde el lado).
   * 3. En edificio destino:
   *    - Si el destino está en el mismo piso del conector, tramo directo a la sala.
   *    - Si el destino está en otro piso, tramo hasta la escalera del edificio destino,
   *      seguido de transición vertical (subir/bajar) y tramo final hasta la sala.
   */
  private async calculateInterBuildingRoute(
    loc: any,
    destinationName: string,
    sourceBuilding: BuildingId,
    targetBuilding: BuildingId,
    currentPiso: string,
    targetPiso: string
  ): Promise<{
    destCoord: BABYLON.Vector3;
    connectorName: string;
    lateralDirection: 'left' | 'right';
    intermediateBuilding: BuildingId;
    intermediateFloor: string;
    needsFloorChangeInTarget: boolean;
    stairNameInTarget?: string;
    verticalDirection?: 'up' | 'down';
    targetFloor?: string;
    leg1Points: BABYLON.Vector3[];
    leg2Points: BABYLON.Vector3[];
    leg3Points?: BABYLON.Vector3[];
  } | null> {
    const getFloorY = (p: string): number => {
      const lower = p.toLowerCase();
      if (lower.includes('3')) return 0.86;
      if (lower.includes('2')) return 0.41;
      return 0.05;
    };

    const currentY = getFloorY(currentPiso);
    const targetY  = getFloorY(targetPiso);

    // 1. Obtener conector de la base de datos
    const connector = await this.findConnectorToBuilding(sourceBuilding, targetBuilding, currentPiso);

    // 2. Coordenada final en el edificio destino
    let finalDestCoord: BABYLON.Vector3 | null = null;
    const backendTargetRoute = await this.navegacionApiService.getRutaEnriquecida(destinationName, {
      edificio: targetBuilding,
      piso: targetPiso
    }).catch(() => null);

    if (backendTargetRoute && Array.isArray(backendTargetRoute.coordinates) && backendTargetRoute.coordinates.length > 0) {
      const coords = backendTargetRoute.coordinates;
      const last = coords[coords.length - 1];
      finalDestCoord = new BABYLON.Vector3(last[0], last[1], last[2]);
    } else {
      const docCoord = this.extractLocWorldVec3(loc, targetBuilding, targetPiso);
      if (docCoord) {
        finalDestCoord = new BABYLON.Vector3(docCoord.x, Math.max(docCoord.y, 0.05), docCoord.z);
      }
    }

    if (!finalDestCoord) {
      const bldTgt = this.buildingRegistry.getBuilding(targetBuilding);
      const fixedCoord = bldTgt?.corridorFixedCoord ?? 0;
      finalDestCoord = bldTgt?.corridorAxis === 'x'
        ? new BABYLON.Vector3(0, targetY, fixedCoord)
        : new BABYLON.Vector3(fixedCoord, targetY, 0);
    }
    finalDestCoord.y = targetY;

    // 3. Tramo 1 (en edificio origen hacia el conector)
    const rawLeg1: BABYLON.Vector3[] = [];
    const connectorPt = new BABYLON.Vector3(connector.position.x, currentY, connector.position.z);
    const pNumSource = currentPiso.replace(/\D/g, '') || '1';

    if (sourceBuilding === 'A') {
      const westJunction = new BABYLON.Vector3(-9.21, currentY, -0.44);
      const eastJunction = new BABYLON.Vector3(9.80, currentY, 0.16);
      const approachZ = pNumSource === '3' ? 0.04 : 0.52;
      const approachX = pNumSource === '3' ? 10.92 : 10.25;
      const eastApproach = new BABYLON.Vector3(approachX, currentY, approachZ);
      rawLeg1.push(westJunction, eastJunction, eastApproach, connectorPt);
    } else if (sourceBuilding === 'B') {
      if (pNumSource === '3') {
        const farHallway   = new BABYLON.Vector3(-0.10, currentY, 8.70);
        const midHallway   = new BABYLON.Vector3(-0.40, currentY, -0.30);
        rawLeg1.push(farHallway, midHallway, connectorPt);
      } else if (pNumSource === '2') {
        rawLeg1.push(
          new BABYLON.Vector3(4.08, currentY, -3.15),
          new BABYLON.Vector3(3.18, currentY, -1.90),
          connectorPt
        );
      } else {
        rawLeg1.push(
          new BABYLON.Vector3(3.83, currentY, -2.60),
          new BABYLON.Vector3(4.41, currentY, -1.64),
          connectorPt
        );
      }
    } else if (sourceBuilding === 'C') {
      const entranceC    = new BABYLON.Vector3(4.60, currentY, 10.00);
      const corridorC    = new BABYLON.Vector3(-2.40, currentY, 9.70);
      rawLeg1.push(entranceC, corridorC, connectorPt);
    } else {
      const entranceD    = new BABYLON.Vector3(-0.05, currentY, -11.20);
      const corridorD    = new BABYLON.Vector3(-0.05, currentY, 0.40);
      rawLeg1.push(entranceD, corridorD, connectorPt);
    }
    const leg1Points = this.cleanRoutePoints(rawLeg1);

    // 4. Edificio intermedio y su piso al cruzar el conector
    const intermediateBuilding = targetBuilding;
    const intermediateFloor = currentPiso; // Se entra al piso equivalente al conector
    const intermediateY = getFloorY(intermediateFloor);

    // Dirección de la animación lateral según la unión de pasillos en la BD
    const lateralDirection = await this.getInterBuildingLateralDirection(sourceBuilding, targetBuilding, currentPiso);

    // 5. En el edificio destino: punto de acceso que conecta desde el edificio origen
    // Los puntos de acceso de la BD se tratan como ENTRADAS al nuevo mapa
    const targetEntranceConnector = await this.findConnectorToBuilding(targetBuilding, sourceBuilding, intermediateFloor);
    const targetEntryPoint = new BABYLON.Vector3(
      targetEntranceConnector.position.x,
      intermediateY,
      targetEntranceConnector.position.z
    );

    // ¿Requiere además cambio de piso (escaleras) en el edificio destino?
    const needsFloorChangeInTarget = intermediateFloor !== targetPiso;
    const pNumTarget = intermediateFloor.replace(/\D/g, '') || '1';

    if (needsFloorChangeInTarget) {
      // Tramo 2: Desde el punto de acceso de llegada hasta la escalera en el edificio destino
      const rawLeg2: BABYLON.Vector3[] = [];
      let stairNameInTarget = 'Escalera';

      if (targetBuilding === 'B') {
        stairNameInTarget = 'Escalera Edificio B';
        const entryB = targetEntryPoint.clone();
        if (pNumTarget === '3') {
          const corridorB = new BABYLON.Vector3(-0.40, intermediateY, entryB.z);
          const stairLandB = new BABYLON.Vector3(-0.49, intermediateY, -8.90);
          rawLeg2.push(entryB, corridorB, stairLandB);
        } else if (pNumTarget === '2') {
          rawLeg2.push(
            entryB,
            new BABYLON.Vector3(entryB.x, intermediateY, -1.90),
            new BABYLON.Vector3(3.18, intermediateY, -1.90),
            new BABYLON.Vector3(3.18, intermediateY, -2.85),
            new BABYLON.Vector3(3.25, intermediateY, -3.18),
            new BABYLON.Vector3(4.08, intermediateY, -3.15)
          );
        } else {
          rawLeg2.push(
            entryB,
            new BABYLON.Vector3(4.41, intermediateY, -1.64),
            new BABYLON.Vector3(3.83, intermediateY, -2.60)
          );
        }
      } else if (targetBuilding === 'C') {
        stairNameInTarget = 'Escalera Edificio C';
        const entryC     = targetEntryPoint.clone();
        const corridorC  = new BABYLON.Vector3(-2.40, intermediateY, 8.00);
        const stairLandC = new BABYLON.Vector3(-2.20, intermediateY, 9.70);
        rawLeg2.push(entryC, corridorC, stairLandC);
      } else if (targetBuilding === 'D') {
        stairNameInTarget = 'Escalera Edificio D';
        const entryD     = targetEntryPoint.clone();
        const corridorD  = new BABYLON.Vector3(-0.05, intermediateY, 7.30);
        const stairLandD = new BABYLON.Vector3(-1.00, intermediateY, 7.30);
        rawLeg2.push(entryD, corridorD, stairLandD);
      } else {
        // Entrando a Edificio A
        stairNameInTarget = 'Escalera Principal';
        const entryA     = targetEntryPoint.clone();
        const approachX  = pNumTarget === '3' ? 10.92 : 10.25;
        const approachZ  = pNumTarget === '3' ? 0.04 : 0.52;
        const approachA  = new BABYLON.Vector3(approachX, intermediateY, approachZ);
        const junctionA  = new BABYLON.Vector3(9.80, intermediateY, 0.16);
        const stairLandA = new BABYLON.Vector3(9.80, intermediateY, -0.80);
        rawLeg2.push(entryA, approachA, junctionA, stairLandA);
      }
      const leg2Points = this.cleanRoutePoints(rawLeg2);

      // Dirección vertical dentro del edificio destino
      const fromNum = parseInt(intermediateFloor.replace(/\D/g, ''), 10) || 1;
      const toNum   = parseInt(targetPiso.replace(/\D/g, ''), 10) || 1;
      const verticalDirection: 'up' | 'down' = toNum >= fromNum ? 'up' : 'down';

      // Tramo 3: En el piso destino (targetPiso), desde la escalera a la sala
      const rawLeg3: BABYLON.Vector3[] = [];
      if (targetBuilding === 'B') {
        const toFloorNum = this.clavePiso(targetPiso) ?? 2;
        if (toFloorNum === 1) {
          rawLeg3.push(
            new BABYLON.Vector3(3.90, targetY, -2.60),
            new BABYLON.Vector3(3.90, targetY, -1.30),
            new BABYLON.Vector3(finalDestCoord.x, targetY, -1.30),
            new BABYLON.Vector3(finalDestCoord.x, targetY, finalDestCoord.z)
          );
        } else if (toFloorNum === 2) {
          rawLeg3.push(
            new BABYLON.Vector3(4.08, targetY, -3.15),
            new BABYLON.Vector3(3.25, targetY, -3.18),
            new BABYLON.Vector3(3.18, targetY, -2.85),
            new BABYLON.Vector3(3.18, targetY, -1.90),
            new BABYLON.Vector3(finalDestCoord.x, targetY, -1.90),
            new BABYLON.Vector3(finalDestCoord.x, targetY, finalDestCoord.z)
          );
        } else {
          const pLanding   = new BABYLON.Vector3(-0.49, targetY, -8.90);
          const pThreshold = new BABYLON.Vector3(-0.50, targetY, -3.15);
          const pCorridor  = new BABYLON.Vector3(-0.50, targetY, finalDestCoord.z);
          const pDest      = new BABYLON.Vector3(finalDestCoord.x, targetY, finalDestCoord.z);
          rawLeg3.push(pLanding, pThreshold, pCorridor, pDest);
        }
      } else if (targetBuilding === 'C') {
        const pLanding   = new BABYLON.Vector3(-2.20, targetY, 9.70);
        const pThreshold = new BABYLON.Vector3(-2.40, targetY, 8.00);
        const pCorridor  = new BABYLON.Vector3(-2.40, targetY, finalDestCoord.z);
        const pDest      = new BABYLON.Vector3(finalDestCoord.x, targetY, finalDestCoord.z);
        rawLeg3.push(pLanding, pThreshold, pCorridor, pDest);
      } else if (targetBuilding === 'D') {
        const pLanding   = new BABYLON.Vector3(-1.00, targetY, 7.30);
        const pThreshold = new BABYLON.Vector3(-0.05, targetY, 7.30);
        const pCorridor  = new BABYLON.Vector3(-0.05, targetY, finalDestCoord.z);
        const pDest      = new BABYLON.Vector3(finalDestCoord.x, targetY, finalDestCoord.z);
        rawLeg3.push(pLanding, pThreshold, pCorridor, pDest);
      } else {
        const pLanding   = new BABYLON.Vector3(9.80, targetY, -0.80);
        const pThreshold = new BABYLON.Vector3(9.80, targetY, 0.16);
        const pFacing    = new BABYLON.Vector3(finalDestCoord.x, targetY, 0.16);
        const pDest      = new BABYLON.Vector3(finalDestCoord.x, targetY, finalDestCoord.z);
        rawLeg3.push(pLanding, pThreshold, pFacing, pDest);
      }
      const leg3Points = this.cleanRoutePoints(rawLeg3);

      return {
        destCoord: finalDestCoord,
        connectorName: connector.name,
        lateralDirection,
        intermediateBuilding,
        intermediateFloor,
        needsFloorChangeInTarget: true,
        stairNameInTarget,
        verticalDirection,
        targetFloor: targetPiso,
        leg1Points,
        leg2Points,
        leg3Points
      };
    } else {
      // Mismo piso en edificio destino: del punto de acceso (entrada) directo a la sala final
      const rawLeg2: BABYLON.Vector3[] = [];

      if (targetBuilding === 'B') {
        const entryB = targetEntryPoint.clone();
        if (pNumTarget === '3') {
          // Edificio B Piso 3: entrada por acceso A en Z = -8.70
          const pCorridorEntry = new BABYLON.Vector3(-0.40, intermediateY, entryB.z);
          rawLeg2.push(entryB, pCorridorEntry);

          // Incluir hitos de pasillo intermedio si la sala está más adelante
          if (finalDestCoord.z > -0.30) {
            rawLeg2.push(new BABYLON.Vector3(-0.40, intermediateY, -0.30));
          }
          if (finalDestCoord.z > 5.00) {
            rawLeg2.push(new BABYLON.Vector3(-0.30, intermediateY, 5.00));
          }
          const pFacing = new BABYLON.Vector3(-0.40, intermediateY, finalDestCoord.z);
          const pDest   = new BABYLON.Vector3(finalDestCoord.x, intermediateY, finalDestCoord.z);
          rawLeg2.push(pFacing, pDest);
        } else if (pNumTarget === '2') {
          // Edificio B Piso 2: pasillo corre por el eje X en Z = -1.90
          const pCorridor = new BABYLON.Vector3(entryB.x, intermediateY, -1.90);
          const pFacing   = new BABYLON.Vector3(finalDestCoord.x, intermediateY, -1.90);
          const pDest     = new BABYLON.Vector3(finalDestCoord.x, intermediateY, finalDestCoord.z);
          rawLeg2.push(entryB, pCorridor, pFacing, pDest);
        } else {
          const pCorridor = new BABYLON.Vector3(-2.50, intermediateY, entryB.z);
          const pFacing   = new BABYLON.Vector3(-0.50, intermediateY, finalDestCoord.z);
          const pDest     = new BABYLON.Vector3(finalDestCoord.x, intermediateY, finalDestCoord.z);
          rawLeg2.push(entryB, pCorridor, pFacing, pDest);
        }
      } else if (targetBuilding === 'A') {
        const entryA    = targetEntryPoint.clone();
        const approachX = pNumTarget === '3' ? 10.92 : 10.25;
        const approachZ = pNumTarget === '3' ? 0.04 : 0.52;
        const pApproach = new BABYLON.Vector3(approachX, intermediateY, approachZ);
        const pJunction = new BABYLON.Vector3(9.80, intermediateY, 0.16);
        const pFacing   = new BABYLON.Vector3(finalDestCoord.x, intermediateY, 0.16);
        const pDest     = new BABYLON.Vector3(finalDestCoord.x, intermediateY, finalDestCoord.z);
        rawLeg2.push(entryA, pApproach, pJunction, pFacing, pDest);
      } else if (targetBuilding === 'C') {
        const entryC    = targetEntryPoint.clone();
        const pCorridor = new BABYLON.Vector3(-2.40, intermediateY, finalDestCoord.z);
        const pDest     = new BABYLON.Vector3(finalDestCoord.x, intermediateY, finalDestCoord.z);
        rawLeg2.push(entryC, pCorridor, pDest);
      } else if (targetBuilding === 'D') {
        const entryD    = targetEntryPoint.clone();
        const pCorridor = new BABYLON.Vector3(-0.05, intermediateY, finalDestCoord.z);
        const pDest     = new BABYLON.Vector3(finalDestCoord.x, intermediateY, finalDestCoord.z);
        rawLeg2.push(entryD, pCorridor, pDest);
      } else {
        const entryGen = targetEntryPoint.clone();
        const pDest    = new BABYLON.Vector3(finalDestCoord.x, intermediateY, finalDestCoord.z);
        rawLeg2.push(entryGen, pDest);
      }
      const leg2Points = this.cleanRoutePoints(rawLeg2);

      return {
        destCoord: finalDestCoord,
        connectorName: connector.name,
        lateralDirection,
        intermediateBuilding,
        intermediateFloor,
        needsFloorChangeInTarget: false,
        leg1Points,
        leg2Points
      };
    }
  }

  // ── Punto de inicio real en el suelo de la Sede (Acceso Principal frente a Av. Bravo de Saravia) ──
  public static readonly SEDE_DEFAULT_START = new BABYLON.Vector3(-9.42, 0.05, -55.00);

  private static readonly SEDE_BUILDING_FALLBACK_CENTERS: Record<string, { x: number; y: number; z: number }> = {
    A: { x: 33.46, y: 0.05, z: -11.29 },
    B: { x: 30.59, y: 0.05, z: -45.03 },
    C: { x: -23.21, y: 0.05, z: -46.97 },
    D: { x: -42.65, y: 0.05, z: -61.32 },
    E: { x: -42.10, y: 0.05, z: -53.05 },
    F: { x: -42.10, y: 0.05, z: -32.62 },
    G: { x: -22.65, y: 0.05, z: -31.08 },
    H: { x: -47.87, y: 0.05, z: 15.55 },
    J: { x: -15.72, y: 0.05, z: 12.06 },
    K: { x: -35.09, y: 0.05, z: 76.09 },
    L: { x: 0.53, y: 0.05, z: 69.05 },
    M: { x: -62.00, y: 0.05, z: -29.50 },
    S: { x: 0, y: 0.05, z: 0 }
  };

  private static readonly FALLBACK_SEDE_NAVPATH: any = {
    id: 'NavPathEdificioS-Sede',
    Piso: 'Campus General',
    Accesos: {
      EntradaPasilloB: { X: -9.42, Y: 0.1, Z: -40.08 },
      PrimeraEntradaB: { X: 3.36, Y: 0.35, Z: -44.61 },
      SegundaEntradaB: { X: 5.53, Y: 0.19, Z: -42.52 },
      TerceraEntradaB: { X: 18.03, Y: 0.35, Z: -42.79 },
      PrimeraEntradaG: { X: -28.99, Y: 0, Z: -22.9 },
      SegundaEntradaG: { X: -29.88, Y: 0.2, Z: -13.26 },
      EntradaCasino: { X: 14.62, Y: -4.88, Z: -9.41 }
    },
    Conexiones: [
      { Nombre: 'Zona de fumadores', Coordenadas3D: { X: 5.29, Y: -1.25, Z: -21.81 } },
      { Nombre: 'La Minga', Coordenadas3D: { X: -24.29, Y: 2.92, Z: 3.27 } },
      { Nombre: 'Achoclonados', Coordenadas3D: { X: -39.82, Y: 4.33, Z: 41.54 } },
      { Nombre: 'Tienda junto Achoclonados', Coordenadas3D: { X: -40.59, Y: 4.33, Z: 57.68 } },
      { Nombre: 'Multicancha', Coordenadas3D: { X: -46.24, Y: 0.23, Z: -3.57 } }
    ],
    Giros: [
      { Nombre: 'Inicio patio centra', Coordenadas3D: { X: -9.14, Y: 0, Z: -28.08 } },
      { Nombre: 'Mitad patio central', Coordenadas3D: { X: -9.02, Y: 0, Z: -10.64 } },
      { Nombre: 'Giro patio central hacia La Minga', Coordenadas3D: { X: -12.38, Y: 0, Z: 0.6 } },
      { Nombre: 'Cruce La Minga / multicancha', Coordenadas3D: { X: -28.6, Y: 0, Z: 0.24 } },
      { Nombre: 'Inicio pasillo oeste', Coordenadas3D: { X: -33.49, Y: 0, Z: 9.5 } },
      { Nombre: 'Primera mitad pasillo oeste', Coordenadas3D: { X: -32.4, Y: 0, Z: 20.57 } },
      { Nombre: 'Cruce Achoclonados', Coordenadas3D: { X: -32.7, Y: 0, Z: 41.86 } },
      { Nombre: 'Cruce tienda junto Achoclonados', Coordenadas3D: { X: -33.27, Y: 0, Z: 59.17 } },
      { Nombre: 'Esquina norte pasillo oeste', Coordenadas3D: { X: -32.68, Y: 0, Z: 66.72 } },
      { Nombre: 'Final pasillo norte', Coordenadas3D: { X: -17.68, Y: 0, Z: 67.16 } },
      { Nombre: 'Patio central norte', Coordenadas3D: { X: -0.01, Y: 0, Z: 12.5 } },
      { Nombre: 'Cruce patio norte / pasillo oeste', Coordenadas3D: { X: -15.97, Y: 0, Z: 19.77 } },
      { Nombre: 'Inicio patio inferior', Coordenadas3D: { X: 13.61, Y: -3.25, Z: -29.79 } },
      { Nombre: 'Mitad patio inferior', Coordenadas3D: { X: 13.24, Y: -4.88, Z: -15.94 } },
      { Nombre: 'Cruce patio inferior / casino', Coordenadas3D: { X: 8.87, Y: -3.97, Z: -12.59 } }
    ]
  };

  private async getSedeNavPath(allPaths?: any[]): Promise<any> {
    try {
      const all = allPaths ?? await this.navegacionApiService.getNavigationPaths();
      const found = all.find((doc: any) => {
        const id = (doc.id || '').toLowerCase();
        const ed = (doc.Edificio || doc.edificio || '').toString().toLowerCase();
        const piso = (doc.Piso || doc.piso || '').toString().toLowerCase();
        return id === 'navpathedificios-sede' || id.includes('edificios-sede') || ed === 's' || ed === 'edificios' || piso.includes('campus');
      });
      if (found) return found;
    } catch {
      // Usar copia local del navpath de la Sede si la consulta falla
    }
    return MapNavigationService.FALLBACK_SEDE_NAVPATH;
  }

  private findBuildingSedeNavPath(allPaths: any[], targetBuilding: BuildingId): any | null {
    const bLower = (targetBuilding || '').toLowerCase();
    if (!bLower || bLower === 's' || !Array.isArray(allPaths)) return null;

    const exactId = `navpathedificio${bLower}-sede`;
    return allPaths.find((doc: any) => {
      const id = (doc.id || '').toLowerCase().trim();
      if (id === exactId) return true;
      const ed = this.claveEdificio((doc.Edificio || doc.edificio || '').toString());
      return id.includes('sede') && (ed === bLower || id.includes(`edificio${bLower}`));
    }) ?? null;
  }

  private buildDirectSedeLegFromDoc(
    doc: any,
    targetBuilding: BuildingId
  ): { accessName: string; points: BABYLON.Vector3[] } | null {
    const bUpper = (targetBuilding || '').toUpperCase();
    const accesos = this.extractNamedEntries(doc?.Accesos || doc?.accesos, 'Acceso');
    const giros = this.extractNamedEntries(doc?.Giros || doc?.giros || doc?.Turns || doc?.turns, 'Giro');

    const isStartName = (name: string) =>
      /^(inicio|entradaprincipal|entradasede)$/i.test(this.norm(name).replace(/\s+/g, ''));

    const startAcc = accesos.find(a => isStartName(a.name));
    const buildingAcc = accesos.find(a => !isStartName(a.name));

    const rawPoints: BABYLON.Vector3[] = [];
    if (startAcc) rawPoints.push(startAcc.pos);
    for (const g of giros) rawPoints.push(g.pos);
    if (buildingAcc) rawPoints.push(buildingAcc.pos);

    const cleaned = this.cleanRoutePoints(rawPoints);
    if (cleaned.length < 2) return null;

    // Filtrar micro-desplazamientos intermedios (< 1.5u) en rutas de Sede para que el primer paso sea visible
    const filtered: BABYLON.Vector3[] = [cleaned[0]];
    for (let i = 1; i < cleaned.length - 1; i++) {
      if (BABYLON.Vector3.Distance(filtered[filtered.length - 1], cleaned[i]) >= 1.5) {
        filtered.push(cleaned[i]);
      }
    }
    filtered.push(cleaned[cleaned.length - 1]);

    const finalPoints = this.cleanRoutePoints(filtered);
    if (finalPoints.length < 2) return null;

    return {
      accessName: buildingAcc?.name || `EntradaEdificio${bUpper}`,
      points: finalPoints
    };
  }

  private extractNamedEntries(container: any, fallbackPrefix: string): Array<{ name: string; pos: BABYLON.Vector3 }> {
    const out: Array<{ name: string; pos: BABYLON.Vector3 }> = [];
    if (!container || typeof container !== 'object') return out;

    if (Array.isArray(container)) {
      container.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const vec = this.extractVec3(item);
        if (vec) {
          const name = (item.Nombre || item.nombre || `${fallbackPrefix}_${idx}`).toString().trim();
          out.push({ name, pos: vec });
          return;
        }
        // Formato [{ "BañoDama": { Coordenadas3D: ... } }]
        for (const [k, v] of Object.entries(item)) {
          const nestedVec = this.extractVec3(v);
          if (nestedVec) {
            out.push({ name: k.trim(), pos: nestedVec });
          }
        }
      });
    } else {
      for (const [k, v] of Object.entries(container)) {
        const vec = this.extractVec3(v);
        if (vec) {
          out.push({ name: k.trim(), pos: vec });
        }
      }
    }
    return out;
  }

  private buildSedeGraph(sedePath: any): {
    nodes: Map<string, { id: string; label: string; pos: BABYLON.Vector3; kind: 'acceso' | 'giro' | 'poi' }>;
    edges: Map<string, Array<{ to: string; weight: number }>>;
    nameToId: Map<string, string>;
  } {
    const nodes = new Map<string, { id: string; label: string; pos: BABYLON.Vector3; kind: 'acceso' | 'giro' | 'poi' }>();
    const edges = new Map<string, Array<{ to: string; weight: number }>>();
    const nameToId = new Map<string, string>();

    const addNode = (id: string, label: string, pos: BABYLON.Vector3, kind: 'acceso' | 'giro' | 'poi') => {
      nodes.set(id, { id, label, pos: pos.clone(), kind });
      edges.set(id, []);
      nameToId.set(this.norm(label), id);
    };

    const addEdge = (idA: string | undefined, idB: string | undefined) => {
      if (!idA || !idB || idA === idB) return;
      const nA = nodes.get(idA);
      const nB = nodes.get(idB);
      if (!nA || !nB) return;
      const w = BABYLON.Vector3.Distance(nA.pos, nB.pos);
      const listA = edges.get(idA)!;
      const listB = edges.get(idB)!;
      if (!listA.some(e => e.to === idB)) listA.push({ to: idB, weight: w });
      if (!listB.some(e => e.to === idA)) listB.push({ to: idA, weight: w });
    };

    const accesos = this.extractNamedEntries(sedePath?.Accesos || sedePath?.accesos, 'Acceso');
    const giros = this.extractNamedEntries(sedePath?.Giros || sedePath?.giros || sedePath?.Turns, 'Giro');
    const conexiones = this.extractNamedEntries(sedePath?.Conexiones || sedePath?.conexiones || sedePath?.POIs, 'Conexion');

    accesos.forEach((a, i) => addNode(`acc:${i}:${this.norm(a.name)}`, a.name, a.pos, 'acceso'));
    giros.forEach((g, i) => addNode(`giro:${i}:${this.norm(g.name)}`, g.name, g.pos, 'giro'));
    conexiones.forEach((c, i) => {
      // Mantener puntos de tiendas exteriores al nivel del suelo peatonal (Y=0.05) si su Y apunta al techo
      const safePos = new BABYLON.Vector3(c.pos.x, c.pos.y > 1.5 ? 0.05 : c.pos.y, c.pos.z);
      addNode(`poi:${i}:${this.norm(c.name)}`, c.name, safePos, 'poi');
    });

    const linkByName = (labelA: string, labelB: string) => {
      const idA = nameToId.get(this.norm(labelA));
      const idB = nameToId.get(this.norm(labelB));
      addEdge(idA, idB);
    };

    // Conexiones de pasillos y patios reales de NavPathEdificioS-Sede
    // 1. Eje patio central y patio norte
    linkByName('EntradaPasilloB', 'Inicio patio centra');
    linkByName('Inicio patio centra', 'Mitad patio central');
    linkByName('Mitad patio central', 'Giro patio central hacia La Minga');
    linkByName('Giro patio central hacia La Minga', 'Patio central norte');
    linkByName('Patio central norte', 'Cruce patio norte / pasillo oeste');
    linkByName('Cruce patio norte / pasillo oeste', 'Primera mitad pasillo oeste');

    // 2. Frente del Edificio B
    linkByName('EntradaPasilloB', 'PrimeraEntradaB');
    linkByName('PrimeraEntradaB', 'SegundaEntradaB');
    linkByName('SegundaEntradaB', 'TerceraEntradaB');

    // 3. Patio inferior y Casino
    linkByName('Inicio patio centra', 'Inicio patio inferior');
    linkByName('PrimeraEntradaB', 'Inicio patio inferior');
    linkByName('SegundaEntradaB', 'Inicio patio inferior');
    linkByName('TerceraEntradaB', 'Inicio patio inferior');
    linkByName('Inicio patio inferior', 'Mitad patio inferior');
    linkByName('Mitad patio inferior', 'Cruce patio inferior / casino');
    linkByName('Cruce patio inferior / casino', 'EntradaCasino');
    linkByName('Zona de fumadores', 'Inicio patio inferior');
    linkByName('Zona de fumadores', 'Cruce patio inferior / casino');

    // 4. Pasillo oeste y Edificio G
    linkByName('Giro patio central hacia La Minga', 'Cruce La Minga / multicancha');
    linkByName('Cruce La Minga / multicancha', 'SegundaEntradaG');
    linkByName('SegundaEntradaG', 'PrimeraEntradaG');
    linkByName('Cruce La Minga / multicancha', 'Inicio pasillo oeste');
    linkByName('Inicio pasillo oeste', 'Primera mitad pasillo oeste');
    linkByName('Primera mitad pasillo oeste', 'Cruce Achoclonados');
    linkByName('Cruce Achoclonados', 'Cruce tienda junto Achoclonados');
    linkByName('Cruce tienda junto Achoclonados', 'Esquina norte pasillo oeste');
    linkByName('Esquina norte pasillo oeste', 'Final pasillo norte');

    // 5. Conexiones exteriores (tiendas / multicancha)
    linkByName('La Minga', 'Giro patio central hacia La Minga');
    linkByName('La Minga', 'Cruce La Minga / multicancha');
    linkByName('Multicancha', 'Cruce La Minga / multicancha');
    linkByName('Achoclonados', 'Cruce Achoclonados');
    linkByName('Tienda junto Achoclonados', 'Cruce tienda junto Achoclonados');

    // Extensibilidad dinámica: cualquier nodo nuevo en Firestore sin aristas se enlaza a sus 2 vecinos más cercanos
    const allNodesArr = Array.from(nodes.values());
    for (const node of allNodesArr) {
      if ((edges.get(node.id)?.length ?? 0) === 0 && allNodesArr.length > 1) {
        const sorted = allNodesArr
          .filter(other => other.id !== node.id)
          .sort((a, b) => BABYLON.Vector3.Distance(node.pos, a.pos) - BABYLON.Vector3.Distance(node.pos, b.pos));
        for (const neighbor of sorted.slice(0, 2)) {
          addEdge(node.id, neighbor.id);
        }
      }
    }

    return { nodes, edges, nameToId };
  }

  private projectPointOnSegmentXZ(
    point: BABYLON.Vector3,
    a: BABYLON.Vector3,
    b: BABYLON.Vector3
  ): { point: BABYLON.Vector3; distXZ: number } {
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const abLen2 = abx * abx + abz * abz;
    let t = 0;
    if (abLen2 > 1e-8) {
      const apx = point.x - a.x;
      const apz = point.z - a.z;
      t = Math.max(0, Math.min(1, (apx * abx + apz * abz) / abLen2));
    }
    const proj = new BABYLON.Vector3(
      a.x + t * (b.x - a.x),
      a.y + t * (b.y - a.y),
      a.z + t * (b.z - a.z)
    );
    const distXZ = Math.hypot(point.x - proj.x, point.z - proj.z);
    return { point: proj, distXZ };
  }

  private connectExternalPointToGraph(
    graph: {
      nodes: Map<string, { id: string; label: string; pos: BABYLON.Vector3; kind: 'acceso' | 'giro' | 'poi' }>;
      edges: Map<string, Array<{ to: string; weight: number }>>;
    },
    extId: string,
    extPos: BABYLON.Vector3
  ): { entryPoint: BABYLON.Vector3; connectedNodeId: string } {
    let bestDist = Infinity;
    let bestProj: BABYLON.Vector3 | null = null;
    let bestU = '';
    let bestV = '';

    const seenEdges = new Set<string>();
    for (const [uId, list] of graph.edges.entries()) {
      const uNode = graph.nodes.get(uId);
      if (!uNode) continue;
      for (const edge of list) {
        const pairKey = uId < edge.to ? `${uId}|${edge.to}` : `${edge.to}|${uId}`;
        if (seenEdges.has(pairKey)) continue;
        seenEdges.add(pairKey);
        const vNode = graph.nodes.get(edge.to);
        if (!vNode) continue;
        const { point, distXZ } = this.projectPointOnSegmentXZ(extPos, uNode.pos, vNode.pos);
        if (distXZ < bestDist) {
          bestDist = distXZ;
          bestProj = point;
          bestU = uId;
          bestV = edge.to;
        }
      }
    }

    // Fallback si no hay aristas: nodo más cercano
    if (!bestProj) {
      let nearestId = '';
      for (const n of graph.nodes.values()) {
        const d = Math.hypot(extPos.x - n.pos.x, extPos.z - n.pos.z);
        if (d < bestDist) {
          bestDist = d;
          bestProj = n.pos.clone();
          nearestId = n.id;
        }
      }
      graph.nodes.set(extId, { id: extId, label: extId, pos: extPos.clone(), kind: 'giro' });
      graph.edges.set(extId, nearestId ? [{ to: nearestId, weight: bestDist }] : []);
      if (nearestId) {
        graph.edges.get(nearestId)!.push({ to: extId, weight: bestDist });
      }
      return { entryPoint: bestProj || extPos.clone(), connectedNodeId: extId };
    }

    const uNode = graph.nodes.get(bestU)!;
    const vNode = graph.nodes.get(bestV)!;
    let hitNodeId: string;

    if (BABYLON.Vector3.Distance(bestProj, uNode.pos) <= 0.35) {
      hitNodeId = bestU;
      bestProj = uNode.pos.clone();
    } else if (BABYLON.Vector3.Distance(bestProj, vNode.pos) <= 0.35) {
      hitNodeId = bestV;
      bestProj = vNode.pos.clone();
    } else {
      hitNodeId = `${extId}_hit`;
      graph.nodes.set(hitNodeId, { id: hitNodeId, label: hitNodeId, pos: bestProj.clone(), kind: 'giro' });
      const wU = BABYLON.Vector3.Distance(bestProj, uNode.pos);
      const wV = BABYLON.Vector3.Distance(bestProj, vNode.pos);
      graph.edges.set(hitNodeId, [
        { to: bestU, weight: wU },
        { to: bestV, weight: wV }
      ]);
      graph.edges.get(bestU)!.push({ to: hitNodeId, weight: wU });
      graph.edges.get(bestV)!.push({ to: hitNodeId, weight: wV });
    }

    const straightWeight = BABYLON.Vector3.Distance(extPos, bestProj);
    graph.nodes.set(extId, { id: extId, label: extId, pos: extPos.clone(), kind: 'giro' });
    graph.edges.set(extId, [{ to: hitNodeId, weight: straightWeight }]);
    graph.edges.get(hitNodeId)!.push({ to: extId, weight: straightWeight });

    return { entryPoint: bestProj, connectedNodeId: hitNodeId };
  }

  private dijkstraGraphPath(
    graph: {
      nodes: Map<string, { id: string; label: string; pos: BABYLON.Vector3 }>;
      edges: Map<string, Array<{ to: string; weight: number }>>;
    },
    startId: string,
    goalId: string
  ): { points: BABYLON.Vector3[]; distance: number } | null {
    if (!graph.nodes.has(startId) || !graph.nodes.has(goalId)) return null;
    const dist = new Map<string, number>();
    const prev = new Map<string, string | null>();
    const visited = new Set<string>();

    for (const id of graph.nodes.keys()) {
      dist.set(id, Infinity);
      prev.set(id, null);
    }
    dist.set(startId, 0);

    while (visited.size < graph.nodes.size) {
      let curr: string | null = null;
      let minD = Infinity;
      for (const [id, d] of dist.entries()) {
        if (!visited.has(id) && d < minD) {
          minD = d;
          curr = id;
        }
      }
      if (!curr || minD === Infinity) break;
      if (curr === goalId) break;
      visited.add(curr);

      for (const edge of graph.edges.get(curr) || []) {
        if (visited.has(edge.to)) continue;
        const alt = minD + edge.weight;
        if (alt < (dist.get(edge.to) ?? Infinity)) {
          dist.set(edge.to, alt);
          prev.set(edge.to, curr);
        }
      }
    }

    const finalDist = dist.get(goalId);
    if (finalDist === undefined || !isFinite(finalDist)) return null;

    const pathIds: string[] = [];
    let cur: string | null = goalId;
    while (cur) {
      pathIds.unshift(cur);
      cur = prev.get(cur) ?? null;
    }

    const points = this.cleanRoutePoints(pathIds.map(id => graph.nodes.get(id)!.pos));
    return { points, distance: finalDist };
  }

  private findSedeAccessesForBuilding(
    sedePath: any,
    targetBuilding: BuildingId
  ): Array<{ name: string; pos: BABYLON.Vector3 }> {
    const bUpper = (targetBuilding || '').toUpperCase();
    if (!bUpper || bUpper === 'S') return [];

    const allAccesos = this.extractNamedEntries(sedePath?.Accesos || sedePath?.accesos, 'Acceso');
    const matchesBuilding = (name: string): boolean => {
      const trimmed = name.trim();
      if (new RegExp(`edificio\\s*${bUpper}$`, 'i').test(trimmed)) return true;
      if (new RegExp(`(?:entrada|pasillo|acceso|puerta|conector|salida).*?${bUpper}$`, 'i').test(trimmed)) {
        // Evitar que "EntradaCasino" u otros nombres comunes coincidan accidentalmente con la letra O/A
        const withoutTrailing = trimmed.slice(0, -1).toLowerCase();
        if (/(entrada|pasillo|acceso|puerta|conector|salida|edificio|principal|trasera|lateral|norte|sur|este|oeste)$/i.test(withoutTrailing)) {
          return true;
        }
      }
      return false;
    };

    return allAccesos.filter(a => matchesBuilding(a.name));
  }

  private resolveInteriorEntryPoint(
    sedeAccessName: string,
    targetBuilding: BuildingId,
    floor1NavPath: any
  ): { accessLabel: string; pos: BABYLON.Vector3 } {
    const keyNorm = this.norm(sedeAccessName).replace(/\s+/g, '');
    const bUpper = targetBuilding.toUpperCase();
    const floor1Y = this.buildingRegistry.getFloorElevation('Piso 1', bUpper);
    const interiorAccesos = this.extractNamedEntries(floor1NavPath?.Accesos || floor1NavPath?.accesos, 'Acceso');

    const findInteriorByKey = (candidateKey: string): BABYLON.Vector3 | null => {
      const targetNorm = this.norm(candidateKey).replace(/\s+/g, '');
      const found = interiorAccesos.find(a => this.norm(a.name).replace(/\s+/g, '') === targetNorm);
      return found ? new BABYLON.Vector3(found.pos.x, floor1Y, found.pos.z) : null;
    };

    if (bUpper === 'A') {
      if (keyNorm.includes('conectoredificiob')) {
        return {
          accessLabel: 'ConectorEdificioB',
          pos: findInteriorByKey('ConectorEdificioB') ?? new BABYLON.Vector3(11.65, floor1Y, 0.64)
        };
      }
    }

    if (bUpper === 'B') {
      if (keyNorm.includes('entradapasillob')) {
        return {
          accessLabel: 'ConectorEdificioA',
          pos: findInteriorByKey('ConectorEdificioA') ?? new BABYLON.Vector3(-5.20, floor1Y, -1.90)
        };
      }
      if (keyNorm.includes('conectoredificiob')) {
        return {
          accessLabel: 'PrimeraEntrada',
          pos: findInteriorByKey('PrimeraEntrada') ?? new BABYLON.Vector3(9.75, floor1Y, -1.33)
        };
      }
      if (keyNorm.includes('primeraentradab')) {
        return {
          accessLabel: 'PrimeraEntrada',
          pos: findInteriorByKey('PrimeraEntrada') ?? new BABYLON.Vector3(9.75, floor1Y, -1.33)
        };
      }
      if (keyNorm.includes('segundaentradab')) {
        return {
          accessLabel: 'PrimeraEntrada',
          pos: findInteriorByKey('PrimeraEntrada') ?? new BABYLON.Vector3(9.70, floor1Y, -1.40)
        };
      }
      if (keyNorm.includes('terceraentradab')) {
        return {
          accessLabel: 'SegundaEntrada',
          pos: findInteriorByKey('SegundaEntrada') ?? new BABYLON.Vector3(9.60, floor1Y, 1.50)
        };
      }
    }

    if (bUpper === 'G') {
      if (keyNorm.includes('primeraentradag')) {
        return {
          accessLabel: 'Entrada Sur (PrimeraEntradaG)',
          pos: findInteriorByKey('PrimeraEntrada') ?? new BABYLON.Vector3(-0.35, floor1Y, -9.50)
        };
      }
      if (keyNorm.includes('segundaentradag')) {
        return {
          accessLabel: 'Entrada Norte (SegundaEntradaG)',
          pos: findInteriorByKey('SegundaEntrada') ?? new BABYLON.Vector3(-0.35, floor1Y, 10.00)
        };
      }
    }

    // Emparejamiento genérico por nombre (ej. PrimeraEntradaX -> PrimeraEntrada)
    const stripped = keyNorm.endsWith(bUpper.toLowerCase()) ? keyNorm.slice(0, -1) : keyNorm;
    const genericMatch = interiorAccesos.find(a => {
      const an = this.norm(a.name).replace(/\s+/g, '');
      return an === keyNorm || an === stripped || an.includes(stripped) || stripped.includes(an);
    });
    if (genericMatch) {
      return {
        accessLabel: genericMatch.name,
        pos: new BABYLON.Vector3(genericMatch.pos.x, floor1Y, genericMatch.pos.z)
      };
    }
    if (interiorAccesos.length > 0) {
      return {
        accessLabel: interiorAccesos[0].name,
        pos: new BABYLON.Vector3(interiorAccesos[0].pos.x, floor1Y, interiorAccesos[0].pos.z)
      };
    }

    const bldDef = this.buildingRegistry.getBuilding(bUpper);
    const fixed = bldDef?.corridorFixedCoord ?? 0;
    return {
      accessLabel: sedeAccessName,
      pos: bldDef?.corridorAxis === 'x'
        ? new BABYLON.Vector3(0, floor1Y, fixed)
        : new BABYLON.Vector3(fixed, floor1Y, 0)
    };
  }

  private getPiso1StairForBuilding(targetBuilding: BuildingId, floor1NavPath: any): { name: string; landing: BABYLON.Vector3; threshold: BABYLON.Vector3 } {
    const bUpper = targetBuilding.toUpperCase();
    const y = this.buildingRegistry.getFloorElevation('Piso 1', bUpper);
    const conexiones = this.extractNamedEntries(floor1NavPath?.Conexiones || floor1NavPath?.conexiones, 'Conexion');
    const stairConn = conexiones.find(c => /escalera|stair/i.test(c.name));

    if (bUpper === 'B') {
      const landing = stairConn
        ? new BABYLON.Vector3(stairConn.pos.x, y, stairConn.pos.z)
        : new BABYLON.Vector3(3.83, y, -2.60);
      return { name: 'Escalera Edificio B', landing, threshold: new BABYLON.Vector3(4.41, y, -1.64) };
    }
    if (bUpper === 'G') {
      return {
        name: 'Escalera Edificio G',
        landing: new BABYLON.Vector3(-3.80, y, -8.60),
        threshold: new BABYLON.Vector3(-0.35, y, -8.60)
      };
    }

    const stairs = this.buildingRegistry.getDefaultStairs(bUpper);
    if (stairs.length > 0) {
      const s = stairs[0];
      return {
        name: s.nombre,
        landing: new BABYLON.Vector3(s.landing.x, y, s.landing.z),
        threshold: new BABYLON.Vector3(s.threshold.x, y, s.threshold.z)
      };
    }
    return {
      name: `Escalera Edificio ${bUpper}`,
      landing: new BABYLON.Vector3(0, y, 0),
      threshold: new BABYLON.Vector3(0, y, 0)
    };
  }

  private buildInteriorLegFromEntry(
    targetBuilding: BuildingId,
    floorStr: string,
    entryPoint: BABYLON.Vector3,
    targetCoord: BABYLON.Vector3
  ): BABYLON.Vector3[] {
    const bUpper = targetBuilding.toUpperCase();
    const y = this.buildingRegistry.getFloorElevation(floorStr, bUpper);
    const floorNum = this.clavePiso(floorStr) ?? 1;
    const pts: BABYLON.Vector3[] = [new BABYLON.Vector3(entryPoint.x, y, entryPoint.z)];

    if (bUpper === 'B') {
      if (floorNum === 1) {
        // Piso 1 de Edificio B: entrada principal en (9.75, -1.33) hacia escalera en (3.83, -2.60) o conector A
        if (entryPoint.x > 7.5) {
          pts.push(
            new BABYLON.Vector3(7.91, y, -1.50),
            new BABYLON.Vector3(6.60, y, -1.54),
            new BABYLON.Vector3(4.41, y, -1.64)
          );
          if (targetCoord.z < -2.0 && targetCoord.x >= 3.0 && targetCoord.x <= 5.0) {
            pts.push(new BABYLON.Vector3(3.83, y, -2.60));
          } else if (targetCoord.x > 6.5 && targetCoord.z > 0) {
            pts.push(new BABYLON.Vector3(6.70, y, 1.30));
          } else {
            pts.push(new BABYLON.Vector3(targetCoord.x, y, -1.64));
          }
        } else {
          pts.push(new BABYLON.Vector3(entryPoint.x, y, -1.30));
          pts.push(new BABYLON.Vector3(targetCoord.x, y, -1.30));
        }
      } else if (floorNum === 2) {
        // Piso 2 de Edificio B: desde escalera (4.08, -3.15) -> (3.25, -3.18) -> (3.18, -2.85) -> pasillo Z = -1.90
        pts.push(
          new BABYLON.Vector3(3.25, y, -3.18),
          new BABYLON.Vector3(3.18, y, -2.85),
          new BABYLON.Vector3(3.18, y, -1.90),
          new BABYLON.Vector3(targetCoord.x, y, -1.90)
        );
      } else {
        // Piso 3 de Edificio B: pasillo longitudinal en X = -0.50
        pts.push(new BABYLON.Vector3(-0.50, y, -3.15));
        pts.push(new BABYLON.Vector3(-0.50, y, targetCoord.z));
      }
    } else if (bUpper === 'G') {
      // Edificio G: pasillo longitudinal en X = -0.35
      pts.push(new BABYLON.Vector3(-0.35, y, entryPoint.z));
      pts.push(new BABYLON.Vector3(-0.35, y, targetCoord.z));
    } else {
      const bldDef = this.buildingRegistry.getBuilding(bUpper);
      const fixed = bldDef?.corridorFixedCoord ?? 0;
      if (bldDef?.corridorAxis === 'x') {
        pts.push(new BABYLON.Vector3(entryPoint.x, y, fixed));
        pts.push(new BABYLON.Vector3(targetCoord.x, y, fixed));
      } else {
        pts.push(new BABYLON.Vector3(fixed, y, entryPoint.z));
        pts.push(new BABYLON.Vector3(fixed, y, targetCoord.z));
      }
    }

    pts.push(new BABYLON.Vector3(targetCoord.x, y, targetCoord.z));
    return this.cleanRoutePoints(pts);
  }

  private getUpperFloorStairLanding(targetBuilding: BuildingId, targetFloor: string): BABYLON.Vector3 {
    const bUpper = targetBuilding.toUpperCase();
    const targetY = this.buildingRegistry.getFloorElevation(targetFloor, bUpper);
    const floorNum = this.clavePiso(targetFloor) ?? 2;

    if (bUpper === 'B') {
      if (floorNum === 2) return new BABYLON.Vector3(4.08, targetY, -3.15);
      return new BABYLON.Vector3(-0.49, targetY, -11.40);
    }
    if (bUpper === 'G') {
      return new BABYLON.Vector3(-3.80, targetY, -8.60);
    }
    const stairs = this.buildingRegistry.getDefaultStairs(bUpper);
    if (stairs.length > 0) {
      return new BABYLON.Vector3(stairs[0].landing.x, targetY, stairs[0].landing.z);
    }
    return new BABYLON.Vector3(0, targetY, 0);
  }

  private async calculateSedeRoute(
    loc: any,
    destinationName: string,
    targetBuilding: BuildingId,
    targetPiso: string,
    sedeBuildingPosGetter?: (building: BuildingId) => BABYLON.Vector3 | null
  ): Promise<{
    coord: BABYLON.Vector3;
    routePoints: BABYLON.Vector3[];
    statusText: string;
    piso: string;
    edificio: BuildingId;
    isSedeNavigation: boolean;
    hasSedeAccess: boolean;
    isSedeOnlyDestination?: boolean;
    sedeAccessName?: string;
    sedeMissingAccessMessage?: string;
    targetBuilding?: BuildingId;
    sedeEntryBuilding?: BuildingId;
    lateralDirection?: 'left' | 'right' | 'lateral-right' | 'lateral-left';
    needsFloorChangeInTarget?: boolean;
    stairNameInTarget?: string;
    verticalDirection?: 'up' | 'down';
    targetFloor?: string;
    leg1Points?: BABYLON.Vector3[];
    leg2Points?: BABYLON.Vector3[];
    leg3Points?: BABYLON.Vector3[];
    leg4Points?: BABYLON.Vector3[];
  } | null> {
    const allNavPaths = await this.navegacionApiService.getNavigationPaths().catch(() => []);
    const sedePath = await this.getSedeNavPath(allNavPaths);
    const graph = this.buildSedeGraph(sedePath);

    // Determinar punto de inicio en Sede (EntradaPrincipal en NavPathEdificioS-Sede o SEDE_DEFAULT_START)
    const sedeAccesos = this.extractNamedEntries(sedePath?.Accesos || sedePath?.accesos, 'Acceso');
    const customStartAcc = sedeAccesos.find(a => /^(inicio|entradaprincipal|entradasede)$/i.test(this.norm(a.name).replace(/\s+/g, '')));
    const startPoint = customStartAcc ? customStartAcc.pos.clone() : MapNavigationService.SEDE_DEFAULT_START.clone();

    this.connectExternalPointToGraph(graph, 'sede_start', startPoint);

    // ── Caso 1: El destino está dentro de la misma Sede (Cafetería, La Minga, Achoclonados, Multicancha, etc.) ──
    if (targetBuilding === 'S') {
      let destCoord = this.extractVec3(loc);
      if (!destCoord) {
        const destNorm = this.norm(destinationName);
        const poiMatch = Array.from(graph.nodes.values()).find(
          n => this.norm(n.label).includes(destNorm) || destNorm.includes(this.norm(n.label))
        );
        if (poiMatch) destCoord = poiMatch.pos.clone();
      }
      if (!destCoord) return null;

      // Clamping de Y para locales exteriores sobre suelo (evitar subir al techo)
      const walkingDest = new BABYLON.Vector3(destCoord.x, destCoord.y > 1.5 ? 0.05 : destCoord.y, destCoord.z);

      let goalNodeId: string | null = null;
      if (/cafeteria|casino/i.test(this.norm(destinationName))) {
        const casinoAcc = Array.from(graph.nodes.values()).find(n => this.norm(n.label).includes('entradacasino'));
        if (casinoAcc) {
          goalNodeId = 'sede_dest_casino';
          graph.nodes.set(goalNodeId, { id: goalNodeId, label: destinationName, pos: walkingDest, kind: 'poi' });
          const w = BABYLON.Vector3.Distance(casinoAcc.pos, walkingDest);
          graph.edges.set(goalNodeId, [{ to: casinoAcc.id, weight: w }]);
          graph.edges.get(casinoAcc.id)!.push({ to: goalNodeId, weight: w });
        }
      }

      if (!goalNodeId) {
        goalNodeId = 'sede_dest';
        this.connectExternalPointToGraph(graph, goalNodeId, walkingDest);
      }

      const pathRes = this.dijkstraGraphPath(graph, 'sede_start', goalNodeId);
      if (!pathRes || pathRes.points.length < 2) return null;

      return {
        coord: walkingDest,
        routePoints: pathRes.points,
        statusText: `${destinationName} — Sede Renca (Coord: ${walkingDest.x.toFixed(2)}, ${walkingDest.y.toFixed(2)}, ${walkingDest.z.toFixed(2)})`,
        piso: 'Campus General',
        edificio: 'S',
        isSedeNavigation: true,
        hasSedeAccess: true,
        isSedeOnlyDestination: true
      };
    }

    // ── Caso 2: El destino está en otro edificio -> verificar ruta dedicada NavPathEdificio<X>-Sede o accesos en NavPathEdificioS-Sede ──
    const directBuildingSedeDoc = this.findBuildingSedeNavPath(allNavPaths, targetBuilding);
    const directSedeRoute = directBuildingSedeDoc
      ? this.buildDirectSedeLegFromDoc(directBuildingSedeDoc, targetBuilding)
      : null;
    const candidateAccesos = this.findSedeAccessesForBuilding(sedePath, targetBuilding);

    if (!directSedeRoute && candidateAccesos.length === 0) {
      // No hay acceso definido en NavPathEdificioS-Sede para este edificio:
      // acercarse lo más posible por el navpath de la Sede y mostrar mensaje informativo.
      const sceneCenter = sedeBuildingPosGetter ? sedeBuildingPosGetter(targetBuilding) : null;
      const fallback = MapNavigationService.SEDE_BUILDING_FALLBACK_CENTERS[targetBuilding.toUpperCase()];
      const buildingPos = sceneCenter
        ? new BABYLON.Vector3(sceneCenter.x, 0.05, sceneCenter.z)
        : (fallback ? new BABYLON.Vector3(fallback.x, fallback.y, fallback.z) : new BABYLON.Vector3(0, 0.05, 0));

      const { entryPoint: closestOnNavPath } = this.connectExternalPointToGraph(graph, 'sede_closest_target', buildingPos);
      // Enrutar hasta el punto más cercano SOBRE el navpath (sin atravesar paredes hacia el centro del edificio)
      const hitNodeId = graph.nodes.has('sede_closest_target_hit')
        ? 'sede_closest_target_hit'
        : (graph.edges.get('sede_closest_target')?.[0]?.to ?? 'sede_closest_target');

      const pathRes = this.dijkstraGraphPath(graph, 'sede_start', hitNodeId);
      const routePoints = pathRes?.points ?? this.cleanRoutePoints([startPoint, closestOnNavPath]);
      const reachedPoint = routePoints[routePoints.length - 1] ?? closestOnNavPath;

      return {
        coord: reachedPoint,
        routePoints,
        statusText: `Acceso al Edificio ${targetBuilding} no definido — Punto más cercano en Sede para ${destinationName}`,
        piso: targetPiso,
        edificio: targetBuilding,
        isSedeNavigation: true,
        hasSedeAccess: false,
        targetBuilding,
        sedeMissingAccessMessage: `El acceso al Edificio ${targetBuilding} no está definido en la Sede. Inacapito se acercó al punto más cercano del recorrido.`
      };
    }

    // ── Caso 3: El edificio SÍ tiene accesos definidos en NavPathEdificioS-Sede ──
    // Obtener coordenada final dentro del edificio destino
    let finalDestCoord: BABYLON.Vector3 | null = null;
    const backendTargetRoute = await this.navegacionApiService.getRutaEnriquecida(destinationName, {
      edificio: targetBuilding,
      piso: targetPiso
    }).catch(() => null);

    if (backendTargetRoute && Array.isArray(backendTargetRoute.coordinates) && backendTargetRoute.coordinates.length > 0) {
      const last = backendTargetRoute.coordinates[backendTargetRoute.coordinates.length - 1];
      finalDestCoord = new BABYLON.Vector3(last[0], last[1], last[2]);
    } else {
      const docCoord = this.extractLocWorldVec3(loc, targetBuilding, targetPiso);
      if (docCoord) {
        finalDestCoord = docCoord.clone();
      }
    }

    const targetFloorNum = this.clavePiso(targetPiso) ?? 1;
    const targetY = this.buildingRegistry.getFloorElevation(targetPiso, targetBuilding);
    if (!finalDestCoord) {
      const bldDef = this.buildingRegistry.getBuilding(targetBuilding);
      const fixed = bldDef?.corridorFixedCoord ?? 0;
      finalDestCoord = bldDef?.corridorAxis === 'x'
        ? new BABYLON.Vector3(0, targetY, fixed)
        : new BABYLON.Vector3(fixed, targetY, 0);
    } else {
      finalDestCoord.y = targetY;
    }

    const floor1Paths = await this.navegacionApiService.getNavigationPathsByEdificioYPiso(targetBuilding, 'Piso 1').catch(() => []);
    const floor1NavPath = floor1Paths[0] ?? null;

    const needsFloorChangeInTarget = targetFloorNum !== 1;
    const floor1Stair = needsFloorChangeInTarget
      ? this.getPiso1StairForBuilding(targetBuilding, floor1NavPath)
      : null;
    const piso1Objective = floor1Stair ? floor1Stair.landing : finalDestCoord;

    // ── Camino más corto hacia Edificio A desde Sede: entrar por Edificio B y cruzar conector B -> A ──
    if (targetBuilding === 'A') {
      const bSedeDoc = this.findBuildingSedeNavPath(allNavPaths, 'B');
      const bSedeRoute = bSedeDoc ? this.buildDirectSedeLegFromDoc(bSedeDoc, 'B') : null;
      if (bSedeRoute) {
        const bFloor1Paths = await this.navegacionApiService.getNavigationPathsByEdificioYPiso('B', 'Piso 1').catch(() => []);
        const bFloor1NavPath = bFloor1Paths[0] ?? null;
        const bEntry = this.resolveInteriorEntryPoint('ConectorEdificioB', 'B', bFloor1NavPath);
        const bY = this.buildingRegistry.getFloorElevation('Piso 1', 'B');
        const bExitToA = this.resolveInteriorEntryPoint('ConectorEdificioA', 'B', bFloor1NavPath);
        const bExitPos = new BABYLON.Vector3(bExitToA.pos.x, bY, bExitToA.pos.z);
        const leg2Points = this.buildInteriorLegFromEntry('B', 'Piso 1', bEntry.pos, bExitPos);

        const aY = this.buildingRegistry.getFloorElevation('Piso 1', 'A');
        const aEntry = this.resolveInteriorEntryPoint('ConectorEdificioB', 'A', floor1NavPath);
        const aEntryPos = new BABYLON.Vector3(aEntry.pos.x, aY, aEntry.pos.z);
        const lateralDirection = await this.getInterBuildingLateralDirection('B', 'A', 'Piso 1');

        if (needsFloorChangeInTarget && floor1Stair) {
          const leg3Points = this.buildInteriorLegFromEntry('A', 'Piso 1', aEntryPos, floor1Stair.landing);
          const upperLanding = this.getUpperFloorStairLanding('A', targetPiso);
          const leg4Points = this.buildInteriorLegFromEntry('A', targetPiso, upperLanding, finalDestCoord);
          const verticalDirection: 'up' | 'down' = targetFloorNum < 1 ? 'down' : 'up';

          return {
            coord: finalDestCoord,
            routePoints: bSedeRoute.points,
            statusText: `${destinationName} — Edificio A / ${targetPiso} (vía Edificio B)`,
            piso: targetPiso,
            edificio: 'A',
            isSedeNavigation: true,
            hasSedeAccess: true,
            sedeAccessName: 'Edificio B',
            sedeEntryBuilding: 'B',
            lateralDirection,
            targetBuilding: 'A',
            needsFloorChangeInTarget: true,
            stairNameInTarget: floor1Stair.name,
            verticalDirection,
            targetFloor: targetPiso,
            leg1Points: bSedeRoute.points,
            leg2Points,
            leg3Points,
            leg4Points
          };
        } else {
          const leg3Points = this.buildInteriorLegFromEntry('A', 'Piso 1', aEntryPos, finalDestCoord);
          return {
            coord: finalDestCoord,
            routePoints: bSedeRoute.points,
            statusText: `${destinationName} — Edificio A / ${targetPiso} (vía Edificio B)`,
            piso: targetPiso,
            edificio: 'A',
            isSedeNavigation: true,
            hasSedeAccess: true,
            sedeAccessName: 'Edificio B',
            sedeEntryBuilding: 'B',
            lateralDirection,
            targetBuilding: 'A',
            needsFloorChangeInTarget: false,
            targetFloor: targetPiso,
            leg1Points: bSedeRoute.points,
            leg2Points,
            leg3Points
          };
        }
      }
    }

    // Seleccionar la ruta exterior en Sede: priorizar documento dedicado NavPathEdificio<X>-Sede si existe
    let bestOption: {
      sedeAccessName: string;
      sedeAccessNodeId: string;
      interiorEntry: { accessLabel: string; pos: BABYLON.Vector3 };
      leg1Points: BABYLON.Vector3[];
      score: number;
    } | null = null;

    if (directSedeRoute) {
      const interiorEntry = this.resolveInteriorEntryPoint(directSedeRoute.accessName, targetBuilding, floor1NavPath);
      bestOption = {
        sedeAccessName: directSedeRoute.accessName,
        sedeAccessNodeId: 'direct_sede_doc',
        interiorEntry,
        leg1Points: directSedeRoute.points,
        score: 0
      };
    } else {
      for (const acc of candidateAccesos) {
        const sedeNodeId = graph.nameToId.get(this.norm(acc.name));
        if (!sedeNodeId) continue;
        const sedePathRes = this.dijkstraGraphPath(graph, 'sede_start', sedeNodeId);
        if (!sedePathRes) continue;

        const interiorEntry = this.resolveInteriorEntryPoint(acc.name, targetBuilding, floor1NavPath);
        const interiorDist = Math.hypot(
          interiorEntry.pos.x - piso1Objective.x,
          interiorEntry.pos.z - piso1Objective.z
        );
        const totalScore = interiorDist + 0.15 * sedePathRes.distance;

        if (!bestOption || totalScore < bestOption.score) {
          bestOption = {
            sedeAccessName: acc.name,
            sedeAccessNodeId: sedeNodeId,
            interiorEntry,
            leg1Points: sedePathRes.points,
            score: totalScore
          };
        }
      }
    }

    if (!bestOption) return null;

    if (needsFloorChangeInTarget && floor1Stair) {
      const leg2Points = this.buildInteriorLegFromEntry(
        targetBuilding,
        'Piso 1',
        bestOption.interiorEntry.pos,
        floor1Stair.landing
      );
      const upperLanding = this.getUpperFloorStairLanding(targetBuilding, targetPiso);
      const leg3Points = this.buildInteriorLegFromEntry(
        targetBuilding,
        targetPiso,
        upperLanding,
        finalDestCoord
      );
      const verticalDirection: 'up' | 'down' = targetFloorNum < 1 ? 'down' : 'up';

      return {
        coord: finalDestCoord,
        routePoints: bestOption.leg1Points,
        statusText: `${destinationName} — Edificio ${targetBuilding} / ${targetPiso} (acceso ${bestOption.sedeAccessName})`,
        piso: targetPiso,
        edificio: targetBuilding,
        isSedeNavigation: true,
        hasSedeAccess: true,
        sedeAccessName: bestOption.sedeAccessName,
        targetBuilding,
        needsFloorChangeInTarget: true,
        stairNameInTarget: floor1Stair.name,
        verticalDirection,
        targetFloor: targetPiso,
        leg1Points: bestOption.leg1Points,
        leg2Points,
        leg3Points
      };
    } else {
      let leg2Points = this.buildInteriorLegFromEntry(
        targetBuilding,
        'Piso 1',
        bestOption.interiorEntry.pos,
        finalDestCoord
      );
      if (leg2Points.length < 2) {
        const y1 = this.buildingRegistry.getFloorElevation('Piso 1', targetBuilding);
        const approachOffset = finalDestCoord.z >= 0 ? -5.0 : 5.0;
        leg2Points = this.cleanRoutePoints([
          new BABYLON.Vector3(finalDestCoord.x, y1, finalDestCoord.z + approachOffset),
          new BABYLON.Vector3(finalDestCoord.x, y1, finalDestCoord.z)
        ]);
      }

      return {
        coord: finalDestCoord,
        routePoints: bestOption.leg1Points,
        statusText: `${destinationName} — Edificio ${targetBuilding} / ${targetPiso} (acceso ${bestOption.sedeAccessName})`,
        piso: targetPiso,
        edificio: targetBuilding,
        isSedeNavigation: true,
        hasSedeAccess: true,
        sedeAccessName: bestOption.sedeAccessName,
        targetBuilding,
        needsFloorChangeInTarget: false,
        targetFloor: targetPiso,
        leg1Points: bestOption.leg1Points,
        leg2Points
      };
    }
  }

  public async calculateRoute(
    destinationName: string,
    meshPositionGetter?: (locName: string, cuerpoId?: string) => BABYLON.Vector3 | null,
    sedeBuildingPosGetter?: (building: BuildingId) => BABYLON.Vector3 | null
  ): Promise<{
    coord: BABYLON.Vector3;
    routePoints: BABYLON.Vector3[];
    statusText: string;
    piso: string;
    edificio: BuildingId;
    isMultiFloor?: boolean;
    leg1Points?: BABYLON.Vector3[];
    leg2Points?: BABYLON.Vector3[];
    leg4Points?: BABYLON.Vector3[];
    chosenStairName?: string;
    direction?: 'up' | 'down';
    isInterBuilding?: boolean;
    lateralDirection?: 'left' | 'right' | 'lateral-right' | 'lateral-left';
    targetBuilding?: BuildingId;
    connectorName?: string;
    intermediateBuilding?: BuildingId;
    intermediateFloor?: string;
    needsFloorChangeInTarget?: boolean;
    stairNameInTarget?: string;
    verticalDirection?: 'up' | 'down';
    targetFloor?: string;
    leg3Points?: BABYLON.Vector3[];
    connectionName?: string | null;
    isSedeNavigation?: boolean;
    hasSedeAccess?: boolean;
    isSedeOnlyDestination?: boolean;
    sedeAccessName?: string;
    sedeEntryBuilding?: BuildingId;
    sedeMissingAccessMessage?: string;
  } | null> {
    const loc = await this.findLocationByName(destinationName);
    if (!loc) {
      return null;
    }

    const piso = this.getPisoFromLoc(loc);
    const edificioField = (loc as any)._edificioNombre || (loc as any).Edificio || (loc as any).edificio || 'A';
    const clave = this.claveEdificio(edificioField);
    const edificio: BuildingId = clave === 'b' ? 'B' : clave === 'c' ? 'C' : clave === 'd' ? 'D' : clave === 'e' ? 'E' : clave === 'g' ? 'G' : /s|sede/.test(clave) ? 'S' : (clave.length === 1 ? clave.toUpperCase() as BuildingId : 'A');
    const cuerpoNum = (loc as any).Cuerpo ?? (loc as any).cuerpo;
    const cuerpoId = cuerpoNum != null ? `cuerpo${cuerpoNum}` : undefined;

    const currentBuilding = this.currentBuildingSubject.value;
    const currentFloorModel = this.currentFloorSubject.value;
    const currentPiso = this.getPisoFromModel(currentFloorModel);
    const isSameBuilding = currentBuilding === edificio;

    // 0a. Navegación desde el mapa principal (Sede) atravesando sus caminos y accesos
    if (currentBuilding === 'S') {
      const sedeRoute = await this.calculateSedeRoute(
        loc,
        destinationName,
        edificio,
        piso,
        sedeBuildingPosGetter
      );
      if (sedeRoute) {
        return sedeRoute;
      }
    }

    // 0b. Navegación genérica entre diferentes edificios (cualquier par de edificios)
    const isInterBuilding = !isSameBuilding && currentBuilding !== 'S' && edificio !== 'S';
    if (isInterBuilding) {
      const interRoute = await this.calculateInterBuildingRoute(
        loc,
        destinationName,
        currentBuilding,
        edificio,
        currentPiso,
        piso
      );
      if (interRoute) {
        return {
          coord: interRoute.destCoord,
          routePoints: interRoute.leg1Points,
          statusText: `${destinationName} — Edificio ${edificio} / ${piso} (vía ${interRoute.connectorName})`,
          piso,
          edificio,
          isMultiFloor: false,
          isInterBuilding: true,
          lateralDirection: interRoute.lateralDirection,
          targetBuilding: edificio,
          connectorName: interRoute.connectorName,
          intermediateBuilding: interRoute.intermediateBuilding,
          intermediateFloor: interRoute.intermediateFloor,
          needsFloorChangeInTarget: interRoute.needsFloorChangeInTarget,
          stairNameInTarget: interRoute.stairNameInTarget,
          verticalDirection: interRoute.verticalDirection,
          targetFloor: interRoute.targetFloor,
          leg1Points: interRoute.leg1Points,
          leg2Points: interRoute.leg2Points,
          leg3Points: interRoute.leg3Points
        };
      }
    }

    // Navegación genérica multi-piso dentro del mismo edificio (cualquier edificio)
    const isMultiFloor = isSameBuilding && currentPiso !== piso;

    if (isMultiFloor) {
      const multiFloorLegs = await this.calculateMultiFloorLegs(loc, destinationName, currentPiso, piso, edificio);
      if (multiFloorLegs) {
        const floorAction = multiFloorLegs.direction === 'up' ? 'Sube' : 'Baja';
        const destFloorNum = parseInt(piso.replace(/\D/g, ''), 10) || 1;
        const statusText = `${floorAction} hasta el ${destFloorNum}${destFloorNum === 1 ? 'er' : 'º'} piso — ${destinationName} — Edificio ${edificio} / ${piso} (vía ${multiFloorLegs.chosenStairName})`;
        return {
          coord: multiFloorLegs.destCoord,
          routePoints: multiFloorLegs.leg2Points,
          statusText,
          piso,
          edificio,
          isMultiFloor: true,
          direction: multiFloorLegs.direction,
          chosenStairName: multiFloorLegs.chosenStairName,
          leg1Points: multiFloorLegs.leg1Points,
          leg2Points: multiFloorLegs.leg2Points
        };
      }
    }

    // 1. Obtener posición del mesh SOLO si el piso de la escena coincide con el de la locación
    const currentFloor = this.currentFloorSubject.value.toLowerCase();
    const isSameFloor = (piso === 'Piso 1' && (currentFloor.includes('piso1') || currentFloor.includes('1.obj')))
      || (piso === 'Piso 2' && (currentFloor.includes('piso2') || currentFloor.includes('2.obj')))
      || (piso === 'Piso 3' && (currentFloor.includes('piso3') || currentFloor.includes('3.obj')));

    let meshPos: BABYLON.Vector3 | null = null;
    if (meshPositionGetter && isSameFloor) {
      meshPos = meshPositionGetter(destinationName, cuerpoId);
    }

    // 2. Consumir la ruta directamente desde el backend Hexagonal
    const backendRoute: any = await this.navegacionApiService.getRutaEnriquecida(destinationName, {
      edificio,
      piso
    }).catch(() => null);

    let routePoints: BABYLON.Vector3[] = [];

    if (backendRoute && Array.isArray(backendRoute.coordinates) && backendRoute.coordinates.length > 0) {
      routePoints = backendRoute.coordinates.map((c: number[]) => new BABYLON.Vector3(c[0], c[1], c[2]));
    }

    // Fallback de coordenadas de la locación
    const docCoord = this.extractLocWorldVec3(loc, edificio, piso);
    const destination = (routePoints.length > 0 ? routePoints[routePoints.length - 1] : null)
      ?? (docCoord ? new BABYLON.Vector3(docCoord.x, Math.max(docCoord.y, 0.05), docCoord.z) : null)
      ?? meshPos;

    if (!destination) {
      console.warn(`[MapNav Diagnostic] ⚠️ DATOS FALTANTES EN FIRESTORE:
  • Destino: '${destinationName}'
  • Edificio: ${edificio} | Piso: ${piso}
  • Causa: No se encontraron coordenadas 3D para la sala en Firestore ni en la escena 3D activa.
  • Dónde agregarlo: En la colección 'Edificios/${(loc as any)?._edificioId || edificio}/Locaciones' (o la subcolección correspondiente del piso), asignar el campo 'Coordenadas 3D' con { x: number, y: number, z: number }.
  • Efecto: No se puede generar la ruta de navegación hasta que la sala cuente con coordenadas.`);
      return null;
    }

    // Para Edificios B, C y D, asegurar que el recorrido en el mismo piso siga el pasillo longitudinal
    if (edificio === 'B') {
      const targetY = destination.y;
      if (currentFloor.includes('piso3') || currentFloor.includes('3.obj') || piso === 'Piso 3') {
        routePoints = this.cleanRoutePoints([
          new BABYLON.Vector3(-0.40, targetY, -8.70),
          new BABYLON.Vector3(-0.40, targetY, destination.z),
          destination.clone()
        ]);
      } else if (currentFloor.includes('piso2') || currentFloor.includes('2.obj') || piso === 'Piso 2') {
        routePoints = this.cleanRoutePoints([
          new BABYLON.Vector3(-3.50, targetY, -1.90),
          new BABYLON.Vector3(destination.x, targetY, -1.90),
          destination.clone()
        ]);
      } else {
        routePoints = this.cleanRoutePoints([
          new BABYLON.Vector3(-5.20, targetY, -1.30),
          new BABYLON.Vector3(destination.x, targetY, -1.30),
          destination.clone()
        ]);
      }
    } else if (edificio === 'C') {
      const targetY = destination.y;
      const isSecondFloor = currentFloor.includes('piso2') || currentFloor.includes('2.obj') || piso === 'Piso 2';
      if (isSecondFloor) {
        routePoints = this.cleanRoutePoints([
          new BABYLON.Vector3(-2.20, targetY, 9.70),
          new BABYLON.Vector3(-2.40, targetY, 8.00),
          new BABYLON.Vector3(-2.40, targetY, destination.z),
          destination.clone()
        ]);
      } else {
        routePoints = this.cleanRoutePoints([
          new BABYLON.Vector3(4.60, targetY, 10.00),
          new BABYLON.Vector3(1.30, targetY, 9.90),
          new BABYLON.Vector3(-2.40, targetY, 9.70),
          new BABYLON.Vector3(-2.40, targetY, destination.z),
          destination.clone()
        ]);
      }
    } else if (edificio === 'D') {
      const targetY = destination.y;
      const isSecondFloor = currentFloor.includes('piso2') || currentFloor.includes('2.obj') || piso === 'Piso 2';
      if (isSecondFloor) {
        routePoints = this.cleanRoutePoints([
          new BABYLON.Vector3(-1.00, targetY, 7.30),
          new BABYLON.Vector3(-0.05, targetY, 7.30),
          new BABYLON.Vector3(-0.05, targetY, destination.z),
          destination.clone()
        ]);
      } else {
        routePoints = this.cleanRoutePoints([
          new BABYLON.Vector3(-0.05, targetY, 11.10),
          new BABYLON.Vector3(-0.05, targetY, destination.z),
          destination.clone()
        ]);
      }
    } else if (edificio === 'A') {
      const targetY = destination.y;
      const startX = 0.00;
      routePoints = this.cleanRoutePoints([
        new BABYLON.Vector3(startX, targetY, 0.16),
        new BABYLON.Vector3(destination.x, targetY, 0.16),
        destination.clone()
      ]);
    }

    const finalRoute = routePoints.length > 0 ? routePoints : [destination.clone()];

    const chosenStairName: string | undefined = backendRoute?.chosenStairName;
    const direction: 'up' | 'down' | undefined =
      backendRoute?.direction === 'down' ? 'down' : (backendRoute?.direction === 'up' ? 'up' : undefined);

    const leg1Points = Array.isArray(backendRoute?.leg1)
      ? backendRoute.leg1.map((c: number[]) => new BABYLON.Vector3(c[0], c[1], c[2]))
      : undefined;
    const leg2Points = Array.isArray(backendRoute?.leg2)
      ? backendRoute.leg2.map((c: number[]) => new BABYLON.Vector3(c[0], c[1], c[2]))
      : undefined;

    // Build statusText with floor change indication
    let floorMessage = '';
    const currentFloorMatch = this.currentFloorSubject.value.match(/Piso\s*(\-?\d+)/i);
    const currentFloorNum = currentFloorMatch ? parseInt(currentFloorMatch[1], 10) : 1;
    const destFloorMatch = piso.match(/Piso\s*(\-?\d+)/i);
    const destFloorNum = destFloorMatch ? parseInt(destFloorMatch[1], 10) : null;
    if (destFloorNum !== null && destFloorNum !== currentFloorNum) {
      const floorDir = destFloorNum > currentFloorNum ? 'Sube' : 'Baja';
      if (chosenStairName) {
        floorMessage = `${floorDir} hasta el ${destFloorNum}${destFloorNum === 1 ? 'er' : 'º'} piso`;
      } else {
        floorMessage = `${floorDir} al ${destFloorNum}${destFloorNum === 1 ? 'er' : 'º'} piso`;
      }
    }

    // Handle inter-building transitions
    const hasInterBuilding = !!backendRoute?.interBuilding;
    const connectionName: string | null = backendRoute?.connectionName || null;
    let interBuildingMessage = '';
    if (hasInterBuilding && connectionName) {
      interBuildingMessage = `Cruzando al edificio ${edificio} vía ${connectionName}`;
    }

    const statusText = (floorMessage || interBuildingMessage)
      ? `${floorMessage || interBuildingMessage} — ${destinationName} — Edificio ${edificio} / ${piso} (Coord: ${destination.x.toFixed(2)}, ${destination.y.toFixed(2)}, ${destination.z.toFixed(2)})`
      : `${destinationName} — Edificio ${edificio} / ${piso} (Coord: ${destination.x.toFixed(2)}, ${destination.y.toFixed(2)}, ${destination.z.toFixed(2)})`;

    return {
      coord: destination,
      routePoints: finalRoute,
      statusText,
      piso,
      edificio,
      isMultiFloor: !!chosenStairName,
      leg1Points,
      leg2Points,
      chosenStairName,
      direction,
      isInterBuilding: hasInterBuilding,
      connectionName,
    };
  }
}
