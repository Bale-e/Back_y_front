/*
  Componente principal contenedor del visor 3D (Map3dContainerComponent).
  Orquesta renderizado 3D, navegación, búsqueda y marcadores proyectados en pantalla.
*/
import { Component, AfterViewInit, OnDestroy, ElementRef, ViewChild, ChangeDetectorRef, HostListener, NgZone } from '@angular/core';
import { BabylonSceneService, ScreenMarker } from '../services/babylon-scene.service';
import { MapNavigationService } from '../services/map-navigation.service';
import { BuildingId, SelectedLocationInfo } from '../../core/models/navegacion.model';
import { BuildingRegistryService } from '../../core/services/building-registry.service';
import { Subscription } from 'rxjs';
import { FloorSelectorComponent } from './floor-selector/floor-selector.component';

export interface BuildingPromptData {
  buildingId: BuildingId;
  buildingName: string;
  icon: string;
  description: string;
  floorsCount: string;
}

/** Escapa texto para insertarlo en HTML sin que se interprete como código. */
function escapeHtml(valor: unknown): string {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

@Component({
    selector: 'app-map3d',
    templateUrl: './map3d-container.component.html',
    styleUrls: ['./map3d-container.component.scss'],
    standalone: false
})
export class Map3dContainerComponent implements AfterViewInit, OnDestroy {
  @ViewChild('renderCanvas', { static: false })
  renderCanvasContainer!: ElementRef<HTMLDivElement>;

  @ViewChild(FloorSelectorComponent, { static: false })
  floorSelectorComponent?: FloorSelectorComponent;

  viewMode: '2d' | '3d' = '3d';
  currentBuilding: BuildingId = 'S';
  currentFloorModel = 'Instituto3D-color.obj';

  destinations: string[] = [];
  // Alias esperado por los tests
  get destinationOptions(): string[] { return this.destinations; }
  set destinationOptions(v: string[]) { this.destinations = v; }
  selectedDestination: string | null = null;
  destinationCoordinatesText = '';
  /** Mensaje bajo el buscador cuando no se puede trazar la ruta (antes no se mostraba nada). */
  searchStatus = '';
  selectedLocationInfo: SelectedLocationInfo | null = null;
  isDetailPanelOpen = false;
  pendingBuildingPrompt: BuildingPromptData | null = null;

  // Depuración y HUD de Coordenadas F12
  f12CoordsVisible = false;
  currentCoordinatesText = '';
  currentMeshNameText = '';
  currentCuerpoText = '';
  currentSalaText = '';
  lastCopiedText = '';
  private unsubCoords?: () => void;

  // Búsqueda/autocomplete esperado por spec
  searchQuery = '';
  filteredDestinations: string[] = [];
  searchInputElement: HTMLInputElement | null = null;
  searchSuggestionsPanel: HTMLDivElement | null = null;

  // Hover del viewport (evitar scroll de página cuando pointer esté sobre canvas)
  private viewportHovered = false;

  // Si las pruebas inyectan un servicio Firebase simple lo guardamos aquí
  private firebaseService: any = null;

  screenMarkers: ScreenMarker[] = [];
  /** Pasos de navegación para las tarjetas apiladas a la izquierda */
  navSteps: { icon: string; text: string; done: boolean; active: boolean }[] = [];
  activeStepIndex = -1;
  navStepsVisible = false;
  /** Índice del segmento de ruta actualmente visible (para navegación manual) */
  currentRouteSegment = 0;
  /** Callback de segmento activo guardado para usarlo en navNext/navPrev */
  private activeSegmentCb?: (segmentIndex: number, totalSegments: number, midpoint: any, isLast: boolean) => void;
  /**
   * Cuando es true, el botón → ya no avanza un segmento sino que dispara
   * la transición de piso en rutas multi-piso. Se habilita al llegar al
   * último paso del tramo 1 para que el usuario confirme manualmente.
   */
  navPendingFloorTransition = false;
  /** Etiqueta que describe la transición pendiente (p. ej. "Subir a Piso 2") */
  navPendingFloorLabel = '';
  /** Resolver interno de la promesa que bloquea la transición de piso */
  private pendingFloorResolve: (() => void) | null = null;
  currentFloor = 'Instituto3D-color.obj';


  /**
   * Último piso efectivamente cargado, actualizado SÓLO por la suscripción a currentFloor$.
   * A diferencia de currentFloor, no es pre-actualizado por onFloorSelected / goToBuildingX,
   * por lo que la suscripción puede compararlo con el valor entrante para detectar cambios reales.
   */
  private _lastLoadedFloor = '';
  /** Último edificio efectivamente cargado en escena */
  private _lastLoadedBuilding: BuildingId = 'S';
  /**
   * Flag para indicar que se está ejecutando una navegación multi-piso guiada.
   * Evita que la suscripción reactiva a currentFloor$ dispare recargas o transiciones duplicadas.
   */
  private isMultiFloorNavigating = false;
  floorDialogVisible = false;

  // ── Compass HUD & Navigation Stepper (Punto 2) ──────────────────────────
  public compassRotation = 0;
  private unsubCameraAngle?: () => void;
  public activeRouteBreadcrumb: string | null = null;
  public multiLegStepperVisible = false;
  public stepperSteps: Array<{ number: number; label: string; done: boolean; active: boolean }> = [];

  infoBox: HTMLDivElement | null = null;
  infoData: Record<string, { nombre: string; desc: string }> = {};
  boundaryNameRegExp = /boundary|border/i;
  engine: BABYLON.Engine | null = null;
  scene: BABYLON.Scene | null = null;
  camera: BABYLON.ArcRotateCamera | null = null;
  orthoSize = 50;
  defaultOrthoSize = 50;
  isTopDownView = false;
  topDownPanLimits = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
  cameraBeforeRenderObserver: any = null;
  modelRoot: BABYLON.TransformNode | null = null;
  renderLoopFn: () => void = () => {};
  private onDocumentClick = (_: MouseEvent): void => {};

  private subscriptions = new Subscription();

  private babylonSceneService: BabylonSceneService;
  private mapNavService: MapNavigationService;
  private cd: ChangeDetectorRef;

  private readonly firstFloorModel = 'Edifico A - Piso 1.obj';
  private readonly secondFloorModel = 'Edificio A - piso 2.obj';
  private readonly thirdFloorModel = 'Edificio A - piso 3.obj';

  private readonly buildingBFirstFloorModel = 'Edificio B - Piso 1.obj';
  private readonly buildingBSecondFloorModel = 'Edificio B - Piso 2.obj';
  private readonly buildingBThirdFloorModel = 'Edificio B - Piso 3.obj';

  private readonly buildingCFirstFloorModel = 'Edificio C - Piso 1.obj';
  private readonly buildingCSecondFloorModel = 'Edificio C - Piso 2.obj';

  private readonly buildingDFirstFloorModel = 'Edificio D - Piso1.obj';
  private readonly buildingDSecondFloorModel = 'Edificio D - Piso 2.obj';

  private readonly buildingEFirstFloorModel = 'Edificio E - Piso1 con Letras.obj';
  private readonly buildingESecondFloorModel = 'Edificio E - Piso2 con Letras.obj';

  private readonly buildingFFirstFloorModel = 'Edificio_F_Piso_1.obj';
  private readonly buildingFSecondFloorModel = 'Edificio_F_Piso_2.obj';

  private readonly buildingGFirstFloorModel = 'Edificio G - Piso 1.obj';
  private readonly buildingGEntrepisoFloorModel = 'Edificio G - Piso 2.obj'; // Lleva a salas de profesores
  private readonly buildingGSecondFloorModel = 'Edificio G - Entrepiso.obj'; // Lleva a salas del piso 2 (G201-G206)
  private readonly buildingGThirdFloorModel = 'Edificio G - Piso 3.obj';

  private readonly buildingHFirstFloorModel = 'Edificio_H_Piso_1.obj';
  private readonly buildingJFirstFloorModel = 'Edificio_J_Piso_1.obj';
  private readonly buildingJSecondFloorModel = 'Edificio_J_Piso_2.obj';
  private readonly buildingKFirstFloorModel = 'Edificio_K_Piso_1.obj';
  private readonly buildingKSecondFloorModel = 'Edificio_K_Piso_2.obj';
  private readonly buildingLFirstFloorModel = 'Edificio_L_Piso_1.obj';
  private readonly buildingMFirstFloorModel = 'Edificio_M_Piso_1.obj';

  private readonly sedeModel = 'Instituto3D-color.obj';
  private readonly legacySedeModel = 'MODELO_INACAP_FIXED.obj';
  private readonly oldSedeModel = 'INSTITUTO CON LETRAS CON BASE FORMATO SKP.obj';

  private isSedeModel(modelName: string | null | undefined): boolean {
    return !!modelName && (
      modelName === this.sedeModel ||
      modelName === this.legacySedeModel ||
      modelName === this.oldSedeModel ||
      modelName === 'INSTITUTO EN 3D.obj' ||
      modelName.includes('Instituto3D') ||
      modelName.includes('INSTITUTO')
    );
  }

  private meshPickSeq = 0;
  private activeFloorTransitionPromise: Promise<void> = Promise.resolve();

  constructor(
    babylonSceneService: BabylonSceneService,
    mapNavService: MapNavigationService,
    cd: ChangeDetectorRef,
    public buildingRegistry: BuildingRegistryService,
    private ngZone?: NgZone
  ) {
    this.babylonSceneService = babylonSceneService;
    this.mapNavService = mapNavService;
    this.cd = cd;
  }

  private updateUi(fn: () => void): void {
    if (this.ngZone) {
      this.ngZone.run(() => {
        fn();
        this.cd.detectChanges();
      });
    } else {
      fn();
      this.cd.detectChanges();
    }
  }

  // Factory helper para tests: crea una instancia usando stubs y asigna el mock de Firebase
  static createForTest(firebaseService: any, _ngZone: any, cd: ChangeDetectorRef): Map3dContainerComponent {
    const fakeBabylon = {
      initScene: () => {},
      loadModel: () => {},
      loadModelWithTransition: async () => {},
      setDestinationMarker: () => {},
      drawAnimatedRoute: async () => {},
      clearGuideArrows: () => {},
      clearDestinationMarker: () => {},
      zoomIn: () => {},
      zoomOut: () => {},
      resetCamera: () => {},
      focusOnMesh: () => {},
      getMeshByName: () => null,
      dispose: () => {}
    } as unknown as BabylonSceneService;

    const fakeMapNav = {
      currentFloor$: { subscribe: (_: any) => ({ unsubscribe: () => {} }) } as any,
      currentBuilding$: { subscribe: (_: any) => ({ unsubscribe: () => {} }) } as any,
      destinations$: { subscribe: (_: any) => ({ unsubscribe: () => {} }) } as any,
      loadDestinations: () => {},
      setFloor: (_: string) => {},
      calculateRoute: async (_: string) => null,
      getLocationInfoByMeshNameAsync: async (_: string) => null
    } as unknown as MapNavigationService;

    const comp = new Map3dContainerComponent(fakeBabylon, fakeMapNav, cd, new BuildingRegistryService());
    (comp as any).firebaseService = firebaseService;
    return comp;
  }

  // --- Métodos y utilidades que la spec espera ---
  public handleSearchInput(query: string): void {
    this.searchQuery = query;
    const q = (query || '').toLowerCase();
    this.filteredDestinations = this.destinationOptions.filter(d => (d || '').toLowerCase().includes(q));
  }

  public async loadLocationOptions(): Promise<void> {
    if (!this.firebaseService || typeof this.firebaseService.getLocacionesDeTodosLosEdificios !== 'function') return;
    const locs = await this.firebaseService.getLocacionesDeTodosLosEdificios();
    const namesSet = new Set<string>();
    for (const l of (locs || [])) {
      if (!l) continue;
      if (l.Nombre) namesSet.add(String(l.Nombre));
      if (l.nombre) namesSet.add(String(l.nombre));
    }
    const names = Array.from(namesSet) as string[];
    this.destinationOptions = names;
    // Inicializar filtered con todas las opciones (las specs esperan la lista completa tras cargar)
    this.filteredDestinations = [...this.destinationOptions];
    if (this.searchSuggestionsPanel) {
      // Los nombres vienen de la base de datos: se escapan antes de
      // insertarlos como HTML (antes un nombre con <script>/<img onerror>
      // se ejecutaba en el navegador de cada visitante).
      this.searchSuggestionsPanel.innerHTML = this.destinationOptions.map(d => `<div class="suggestion">${escapeHtml(d)}</div>`).join('');
    }
  }

  public getLocationSearchValues(location: any): string[] {
    const values: string[] = [];
    if (!location) return values;
    const pushOnce = (v: any) => { if (v != null) { const s = String(v); if (!values.includes(s)) values.push(s); } };
    pushOnce(location.Nombre ?? location.nombre);
    pushOnce(location.id);
    pushOnce(location.edificio);
    pushOnce(location.piso);
    pushOnce(location.descripcion ?? location.desc);
    return values;
  }

  public extractCoordinateFromLocation(location: any): { x: number; y: number; z: number } | null {
    if (!location) return null;
    const c = location.Coordenadas ?? location.coordenadas ?? location.coordinate ?? null;
    if (!c) return null;
    const x = c.X ?? c.x ?? null;
    const y = c.Y ?? c.y ?? null;
    const z = c.Z ?? c.z ?? null;
    if (x == null || y == null || z == null) return null;
    return { x: Number(x), y: Number(y), z: Number(z) };
  }

  public calculateOrthoSizeForFocus(size: number): number {
    // Base simple: garantizar al menos 6 y escalar según tamaño
    return Math.max(6, Math.ceil(size * 5));
  }

  public handleViewportWheel(e: WheelEvent): void {
    if (this.viewportHovered) {
      if (e.cancelable) e.preventDefault();
      // no stopPropagation según spec
    }
  }

  public setViewportHoverState(state: boolean): void {
    this.viewportHovered = !!state;
  }

  ngAfterViewInit(): void {
    if (this.renderCanvasContainer?.nativeElement) {
      this.babylonSceneService.initScene(
        this.renderCanvasContainer.nativeElement,
        (meshName, pickResult) => this.onMeshPicked(meshName, pickResult),
        (markers) => this.onMarkersUpdated(markers)
      );

      // Sincronizar el Compass HUD con la rotación de la cámara 3D
      this.unsubCameraAngle = this.babylonSceneService.onCameraAngleChange((deg) => {
        this.compassRotation = deg;
        this.cd.detectChanges();
      });

      // Sincronizar coordenadas en tiempo real para HUD y F12
      this.unsubCoords = this.babylonSceneService.onCoordinatesChange((data) => {
        if (data.coords) {
          this.currentCoordinatesText = `X: ${data.coords.x.toFixed(2)}, Y: ${data.coords.y.toFixed(2)}, Z: ${data.coords.z.toFixed(2)}`;
          this.currentMeshNameText = data.meshName;
          this.currentCuerpoText = data.cuerpo || 'Sin cuerpo asignado';
          this.currentSalaText = data.sala || '';
          this.cd.detectChanges();
        }
      });
      // Recorrido automático de Inacapito: repetir en bucle mientras la ruta espera una confirmación
      // (entrar al edificio, subir escalera...) y cerrar el panel al terminar la ruta final.
      this.babylonSceneService.setRouteAutoPlayHandlers(
        () => !!this.pendingFloorResolve,
        () => this.onRouteAutoPlayFinished()
      );
    }

    this.subscriptions.add(
      this.mapNavService.currentBuilding$.subscribe(bld => {
        this.currentBuilding = bld;
        this.cd.detectChanges();
      })
    );

    this.subscriptions.add(
      this.mapNavService.destinations$.subscribe(dests => {
        this.destinations = dests;
        this.cd.detectChanges();
      })
    );

    this.subscriptions.add(
      this.mapNavService.currentFloor$.subscribe(async floorModel => {
        // Si se está ejecutando una navegación multi-piso secuencial, la transición 3D
        // y carga del nuevo modelo la gestiona directamente onDestinationSelected.
        if (this.isMultiFloorNavigating) {
          return;
        }

        let finishTransition!: () => void;
        this.activeFloorTransitionPromise = new Promise<void>(resolve => {
          finishTransition = resolve;
        });

        try {
          const previousLoadedFloor = this._lastLoadedFloor;
          const previousLoadedBuilding = this._lastLoadedBuilding;
          const currentBld = this.currentBuilding;

          this._lastLoadedFloor    = floorModel;
          this._lastLoadedBuilding = currentBld;
          this.currentFloorModel   = floorModel;
          this.currentFloor        = floorModel;

          const extractFloorNum = (name: string): number => {
            const m = name.match(/piso\s*(\d)/i);
            return m ? parseInt(m[1], 10) : 1;
          };

          // Solo cargar si no había nada cargado (primera carga) o si el piso o edificio realmente cambiaron
          if (!previousLoadedFloor) {
            await this.babylonSceneService.loadModel(floorModel, currentBld);
          } else if (previousLoadedFloor !== floorModel || previousLoadedBuilding !== currentBld) {
            const prevNum = extractFloorNum(previousLoadedFloor);
            const nextNum = extractFloorNum(floorModel);

            const wasSede = previousLoadedBuilding === 'S' || previousLoadedFloor.includes('Instituto3D') || previousLoadedFloor === 'Instituto3D-color.obj';
            const isSede = currentBld === 'S' || floorModel.includes('Instituto3D') || floorModel === 'Instituto3D-color.obj';

            let direction: 'up' | 'down' | 'left' | 'right' | 'lateral-right' | 'lateral-left' = 'up';
            let connectorOut: { x: number; y: number; z: number } | undefined;
            let connectorIn: { x: number; y: number; z: number } | undefined;

            if (wasSede || isSede) {
              // Sede -> Edificio o Edificio -> Sede
              direction = isSede ? 'down' : 'up';
            } else if (previousLoadedBuilding !== currentBld) {
              // Moverse de un edificio a otro (ej. A -> B, B -> A, C -> D, D -> C)
              // Si está en el mismo piso (o cruzando alas conectadas): TRANSICIÓN HORIZONTAL
              direction = await this.mapNavService.getInterBuildingLateralDirection(
                previousLoadedBuilding,
                currentBld,
                prevNum
              );
              try {
                const cOut = await this.mapNavService.findConnectorToBuilding(previousLoadedBuilding, currentBld, `Piso ${prevNum}`);
                const cIn = await this.mapNavService.findConnectorToBuilding(currentBld, previousLoadedBuilding, `Piso ${nextNum}`);
                if (cOut?.position && cIn?.position) {
                  connectorOut = { x: cOut.position.x, y: cOut.position.y, z: cOut.position.z };
                  connectorIn = { x: cIn.position.x, y: cIn.position.y, z: cIn.position.z };
                }
              } catch {
                // Fallback automático integrado en babylonSceneService
              }
            } else {
              // Mismo edificio, diferente piso: TRANSICIÓN VERTICAL
              direction = nextNum >= prevNum ? 'up' : 'down';
            }

            await this.babylonSceneService.loadModelWithTransition(floorModel, currentBld, direction, connectorOut, connectorIn);
          }

          this.cd.detectChanges();
        } finally {
          finishTransition();
        }
      })
    );

    this.mapNavService.loadDestinations();
  }
  onMarkersUpdated(markers: ScreenMarker[]): void {
    this.screenMarkers = markers;
    this.cd.detectChanges();
  }

  onMarkerClicked(marker: ScreenMarker): void {
    if (marker.type === 'sede') {
      this.onBuildingSelected('S');
    } else {
      const match = marker.type.match(/building-([a-z0-9]+)/i);
      if (match) {
        this.goToBuildingSameFloor(match[1].toUpperCase() as BuildingId);
      }
    }
  }

  public getBuildingDisplayName(): string {
    if (this.currentBuilding === 'S') return 'Sede Renca';
    const bld = this.buildingRegistry.getBuilding(this.currentBuilding);
    return bld ? bld.name : `Edificio ${this.currentBuilding}`;
  }

  public getBuildingIcon(): string {
    switch (this.currentBuilding) {
      case 'A': return '🏛️';
      case 'B': return '🏢';
      case 'C': return '🔬';
      case 'D': return '💻';
      case 'E': return '📐';
      case 'S': return '🎓';
      default: return '📍';
    }
  }

  public getCurrentFloorLabel(): string {
    if (this.currentBuilding === 'S') return 'Campus General';
    const floorDef = this.buildingRegistry.getFloor(this.currentBuilding, this.currentFloor);
    if (floorDef?.label) return floorDef.label;
    const m = (this.currentFloor || '').match(/piso\s*(\d)/i);
    return m ? `Piso ${m[1]}` : 'Piso 1';
  }

  private getCurrentFloorNumber(): 'first' | 'second' | 'third' {
    const floorDef = this.buildingRegistry.getFloor(this.currentBuilding, this.currentFloor);
    if (floorDef?.number === 3) return 'third';
    if (floorDef?.number === 2) return 'second';
    return 'first';
  }

  public getFloorColorClass(): string {
    const floorKey = this.getCurrentFloorNumber();
    if (floorKey === 'second') return 'floor-color-second';
    if (floorKey === 'third') return 'floor-color-third';
    return '';
  }

  private goToBuildingSameFloor(buildingId: BuildingId): void {
    const floorKey = this.getCurrentFloorNumber();
    const floorNum = floorKey === 'third' ? 3 : (floorKey === 'second' ? 2 : 1);
    this.goToFloor(buildingId, floorNum);
  }
async onMeshPicked(meshName: string, pickResult?: any): Promise<void> {
    const pickSeq = ++this.meshPickSeq;
    try {
      const pt = pickResult?.pickedPoint;
      // Extraer estrictamente el cuerpo (número) y la sala por separado
      const cMatch = meshName.match(/cuerpo\s*(\d+)/i)
        || meshName.match(/^[a-z]_p\d+_grupo_?(\d+)/i)
        || meshName.match(/^grupo_?(\d+)/i);
      const mMatch = meshName.match(/^mesh(\d+)/i);
      const roomMatch = meshName.match(/^([a-z])(\d{3})/i);

      let cLabel = '';
      if (cMatch) {
        cLabel = `Cuerpo ${cMatch[1]}`;
      } else if (mMatch) {
        cLabel = `Cuerpo ${mMatch[1]}`;
      } else if (roomMatch) {
        cLabel = `Cuerpo ${roomMatch[2]}`;
      }

      const salaLabel = roomMatch ? `Sala ${roomMatch[0].toUpperCase()}` : '';

      if (pt) {
        this.currentCoordinatesText = `X: ${pt.x.toFixed(2)}, Y: ${pt.y.toFixed(2)}, Z: ${pt.z.toFixed(2)}`;
        this.currentMeshNameText = meshName;
        this.currentCuerpoText = cLabel || 'Sin cuerpo asignado';
        this.currentSalaText = salaLabel;
        console.log('Mesh seleccionado:', meshName, '| Cuerpo:', cLabel || 'Sin cuerpo asignado', '| Sala:', salaLabel || 'N/A', '| Coordenadas:', pt);

        const cuerpoPart = cLabel ? ` | %c${cLabel}%c` : '';
        const salaPart = salaLabel ? ` | %c${salaLabel}%c` : '';
        console.log(
          `%c📍 COORDENADAS 3D [F12] %c Mesh: %c${meshName}%c${cuerpoPart}${salaPart} | X: ${pt.x.toFixed(2)}, Y: ${pt.y.toFixed(2)}, Z: ${pt.z.toFixed(2)} (Edificio: ${this.currentBuilding})`,
          'background: #111; color: #00ffaa; font-weight: bold; padding: 3px 8px; border-radius: 4px;',
          'color: #aaa;',
          'color: #ffaa00; font-weight: bold;',
          'color: #aaa;',
          ...(cLabel ? ['color: #00ccff; font-weight: bold; font-size: 13px;', 'color: #aaa;'] : []),
          ...(salaLabel ? ['color: #68d391; font-weight: bold; font-size: 13px;', 'color: #aaa;'] : []),
          'color: #ffffff; font-weight: bold;'
        );
      }
      const normalizedMeshName = meshName.replace(/[^a-z0-9]/gi, '').toLowerCase();

      const isSede =
        this.currentBuilding === 'S' ||
        this.isSedeModel(this.currentFloor) ||
        normalizedMeshName.includes('sede') ||
        normalizedMeshName.includes('instituto') ||
        normalizedMeshName.includes('untitled') ||
        normalizedMeshName.includes('fixed');

      if (isSede) {
        const clickedBuilding = this.babylonSceneService.identifyBuildingFromMesh(meshName, pickResult?.pickedMesh);
        if (clickedBuilding) {
          console.log('[Menú Edificio] Malla detectada:', clickedBuilding, '-> Abriendo menú para entrar al Edificio', clickedBuilding);
          this.openBuildingPrompt(clickedBuilding);
          return;
        }

        // Si se hace clic en otra parte de la Sede (suelo, accesos, etc.), cerramos el cartel si estaba abierto
        this.closeBuildingPrompt();
        this.closeDetailPanel();
        if (this.infoBox) this.infoBox.style.display = 'none';
        return;
      }

      // Mallas de estructura pura (suelo, cielo, estructura metálica)
      if (this.isStructureMesh(meshName)) {
        this.closeDetailPanel();
        if (this.infoBox) this.infoBox.style.display = 'none';
        return;
      }

      // Losas de suelo/techo excluidas en modelos antiguos
      const isExcludedFirstFloorSurface = this.currentBuilding === 'A'
        && this.currentFloor === this.firstFloorModel
        && ['cuerpo43', 'cuerpo44', 'cuerpo45'].includes(normalizedMeshName);
      const isExcludedBuildingBFirstFloorSurface = this.currentBuilding === 'B'
        && this.currentFloor === this.buildingBFirstFloorModel
        && ['cuerpo98', 'cuerpo75', 'cuerpo69', 'cuerpo72', 'cuerpo74', 'cuerpo73'].includes(normalizedMeshName);
      const isExcludedSecondFloorBody = (this.currentFloor === this.secondFloorModel
        || this.currentFloor === this.buildingBSecondFloorModel)
        && ['cuerpo40', 'cuerpo41', 'cuerpo32'].includes(normalizedMeshName);
      const isExcludedThirdFloorBody = (this.currentFloor === this.thirdFloorModel
        || this.currentFloor === this.buildingBThirdFloorModel)
        && ['cuerpo48', 'cuerpo47', 'cuerpo27'].includes(normalizedMeshName);

      if (isExcludedFirstFloorSurface || isExcludedBuildingBFirstFloorSurface || isExcludedSecondFloorBody || isExcludedThirdFloorBody) {
        this.closeDetailPanel();
        if (this.infoBox) this.infoBox.style.display = 'none';
        return;
      }

      // Disparador directo de escalera por nombre o fallback
      if (this.isFloorSelectionTrigger(meshName)) {
        this.floorSelectorComponent?.openDialog();
        this.closeDetailPanel();
        if (this.infoBox) this.infoBox.style.display = 'none';
        return;
      }

      // Verificación directa para la Biblioteca en Edificio A, Piso 2 (Cuerpo 31 y mallas internas)
      const isEdificioA = this.currentBuilding === 'A' || this.currentFloor === this.secondFloorModel;
      const isPiso2A = this.currentFloor === this.secondFloorModel || (this.currentFloor || '').toLowerCase().includes('piso 2') || (this.currentFloor || '').toLowerCase().includes('piso2');
      const libraryMeshNames = ['cuerpo31', 'cuerpo23', 'cuerpo26', 'cuerpo27', 'cuerpo28', 'cuerpo64', 'cuerpo65'];
      const isBibliotecaClick = isEdificioA && isPiso2A && (libraryMeshNames.includes(normalizedMeshName) || normalizedMeshName.includes('biblioteca'));

      if (isBibliotecaClick) {
        this.focusOnMeshIfNeeded(meshName);
        this.updateUi(() => {
          this.selectedLocationInfo = {
            nombre: 'Biblioteca',
            desc: 'Biblioteca INACAP — Centro de Recursos para el Aprendizaje. Libros, computadores, salas de estudio y préstamo de material bibliográfico.',
            edificio: 'A',
            piso: 'Piso 2',
            cuerpo: 31,
            tipo: 'Servicio',
            isStair: false
          };
          this.isDetailPanelOpen = true;
          this.currentSalaText = 'Biblioteca';
          this.currentCuerpoText = 'Cuerpo 31';
        });
        if (pt) {
          console.log(
            `%c🏛️ ESPACIO IDENTIFICADO %c Biblioteca %c | Cuerpo: %cCuerpo 31%c | Tipo: Servicio | Edificio A - Piso 2`,
            'background: #1565c0; color: #fff; font-weight: bold; padding: 3px 6px; border-radius: 3px;',
            'color: #00ffaa; font-weight: bold; font-size: 13px;',
            'color: #fff;',
            'color: #ffeb3b; font-weight: bold; font-size: 13px;',
            'color: #ccc;'
          );
        }
        return;
      }

      // Consultar información dinámica de la locación en Firestore
      const info = await this.mapNavService.getLocationInfoByMeshNameAsync(meshName);
      if (pickSeq !== this.meshPickSeq) {
        return;
      }

      if (info && info.nombre !== 'Espacio no registrado') {
        // Si el documento en Firestore es de tipo Escalera, abrir el selector de pisos
        if (info.isStair || /escalera|stair/i.test(info.tipo || '') || /escalera|stair/i.test(info.nombre || '')) {
          this.floorSelectorComponent?.openDialog();
          this.closeDetailPanel();
          if (this.infoBox) this.infoBox.style.display = 'none';
          return;
        }

        // Es una sala, laboratorio, oficina o servicio registrado
        this.focusOnMeshIfNeeded(meshName);
        this.updateUi(() => {
          this.selectedLocationInfo = { ...info };
          this.isDetailPanelOpen = true;

          // Separar estrictamente la sala del cuerpo
          this.currentSalaText = info.nombre || salaLabel || '';
          if (info.cuerpo !== undefined && info.cuerpo !== null && info.cuerpo !== '' && info.cuerpo !== 0 && info.cuerpo !== '0') {
            this.currentCuerpoText = `Cuerpo ${info.cuerpo}`;
          } else if (cLabel) {
            this.currentCuerpoText = cLabel;
          } else {
            this.currentCuerpoText = 'Sin cuerpo asignado';
          }
        });

        if (pt) {
          console.log(
            `%c🏛️ ESPACIO IDENTIFICADO %c ${info.nombre} %c | Cuerpo: %c${this.currentCuerpoText}%c | Tipo: ${info.tipo} | ${info.edificio} - ${info.piso}`,
            'background: #1565c0; color: #fff; font-weight: bold; padding: 3px 6px; border-radius: 3px;',
            'color: #00ffaa; font-weight: bold; font-size: 13px;',
            'color: #fff;',
            'color: #ffeb3b; font-weight: bold; font-size: 13px;',
            'color: #ccc;'
          );
        }
      } else {
        // No está en Firestore para este edificio/piso
        this.currentSalaText = salaLabel || '';
        this.currentCuerpoText = cLabel || 'Sin cuerpo asignado';
        console.warn(`[Map3D Diagnostic] ⚠️ Malla clickeada "${meshName}" (${cLabel || 'Sin cuerpo'}) no tiene locación asociada en Firestore para Edificio ${this.currentBuilding} / Piso ${this.currentFloor}.`);
        if (pt) {
          console.log(
            `%c📍 COORDENADAS PARA FIRESTORE: %c { "X": ${Number(pt.x.toFixed(2))}, "Y": ${Number(pt.y.toFixed(2))}, "Z": ${Number(pt.z.toFixed(2))} } %c (Malla: ${meshName}, Cuerpo: ${cLabel || 'Sin cuerpo'})`,
            'background: #ff9800; color: #000; font-weight: bold; padding: 2px 6px; border-radius: 3px;',
            'color: #ffff00; font-family: monospace; font-weight: bold;',
            'color: #aaa;'
          );
        }
        this.closeDetailPanel();
        if (this.infoBox) this.infoBox.style.display = 'none';
      }
    } catch (err) {
      console.error('ERROR en onMeshPicked:', err);
    }
  }

  private focusOnMeshIfNeeded(meshName: string): void {
    const meshNumberMatch = (meshName || '').match(/Mesh(\d+)/i);
    const grupoMatch = (meshName || '').match(/^[a-zA-Z]_P\d+_Grupo_?(\d+)/i) || (meshName || '').match(/^Grupo_?(\d+)/i);
    const baseNameMatch = (meshName || '').match(/^[a-zA-Z]+\d+/);
    const normalizedMeshName = meshNumberMatch
      ? `cuerpo${meshNumberMatch[1]}`
      : grupoMatch
        ? `cuerpo${grupoMatch[1]}`
        : baseNameMatch
          ? baseNameMatch[0].toLowerCase()
          : (meshName || '').replace(/[^a-z0-9]/gi, '').toLowerCase();

    const isFirstFloor = [
      this.firstFloorModel,
      this.buildingBFirstFloorModel,
      this.buildingCFirstFloorModel,
      this.buildingDFirstFloorModel,
      this.buildingEFirstFloorModel,
      this.buildingFFirstFloorModel,
      this.buildingGFirstFloorModel,
      this.buildingHFirstFloorModel,
      this.buildingJFirstFloorModel,
      this.buildingKFirstFloorModel,
      this.buildingLFirstFloorModel,
      this.buildingMFirstFloorModel
    ].includes(this.currentFloor);
    const isSecondFloor = [
      this.secondFloorModel,
      this.buildingBSecondFloorModel,
      this.buildingCSecondFloorModel,
      this.buildingDSecondFloorModel,
      this.buildingESecondFloorModel,
      this.buildingFSecondFloorModel,
      this.buildingGEntrepisoFloorModel,
      this.buildingGSecondFloorModel,
      this.buildingJSecondFloorModel,
      this.buildingKSecondFloorModel
    ].includes(this.currentFloor);
    const isThirdFloor = this.currentFloor === this.thirdFloorModel || this.currentFloor === this.buildingBThirdFloorModel || this.currentFloor === this.buildingGThirdFloorModel;

    const shouldFocus = (
      /^cuerpo\d+/i.test(normalizedMeshName) ||
      /^[a-z]\d{3}/i.test(normalizedMeshName)
    );

    if (!shouldFocus) {
      return;
    }

    // En Edificio C Piso 2, cuerpo18 (C_P2_Grupo_18) corresponde a la envolvente general, sin animación de enfoque
    if (this.currentBuilding === 'C' && !isFirstFloor && normalizedMeshName === 'cuerpo18') {
      return;
    }

    // En Edificio E, cuerpo13 (Piso 1) y cuerpo4 (Piso 2) corresponden a la envolvente general
    if (this.currentBuilding === 'E' && ((isFirstFloor && normalizedMeshName === 'cuerpo13') || (isSecondFloor && normalizedMeshName === 'cuerpo4'))) {
      return;
    }

    // En Edificio D, cuerpo3 (Piso 1) y cuerpo13 (Piso 2) corresponden a la envolvente general
    if (this.currentBuilding === 'D' && ((isFirstFloor && normalizedMeshName === 'cuerpo3') || (isSecondFloor && normalizedMeshName === 'cuerpo13'))) {
      return;
    }

    const flippedBodiesFirstFloor = ['cuerpo3', 'cuerpo7', 'cuerpo18', 'cuerpo15', 'cuerpo4', 'cuerpo6',
    'cuerpo17', 'cuerpo16', 'cuerpo5', 'cuerpo79', 'cuerpo77', 'cuerpo76', 'cuerpo78']; // sin cambios, piso 1 funciona bien; B piso 1 internos

    const flippedBodiesSecondFloor = ['cuerpo2', 'cuerpo4', 'cuerpo1', 'cuerpo3', 'cuerpo5', 'cuerpo16', 'cuerpo9', 'cuerpo19', 'cuerpo10', 'cuerpo17', 'cuerpo15', 'cuerpo20', 'cuerpo21', 'cuerpo22'];
    const flippedBodiesThirdFloor = ['cuerpo40', 'cuerpo72', 'cuerpo4', 'cuerpo3', 'cuerpo67', 'cuerpo68',
    'cuerpo57', 'cuerpo59'];

    let shouldFlip = false;
    if (this.currentBuilding === 'C') {
      const buildingCFlipped = isFirstFloor ? ['cuerpo10', 'cuerpo11'] : ['cuerpo1', 'cuerpo9'];
      shouldFlip = buildingCFlipped.includes(normalizedMeshName);
    } else if (this.currentBuilding === 'D' || this.currentBuilding === 'E') {
      shouldFlip = false;
    } else if (this.currentBuilding === 'B' && isSecondFloor) {
      shouldFlip = false;
    } else if (isFirstFloor) {
      shouldFlip = flippedBodiesFirstFloor.includes(normalizedMeshName);
    } else if (isThirdFloor && this.currentBuilding === 'B') {
      const buildingBThirdFloorFlipped = ['cuerpo7', 'cuerpo4', 'cuerpo1', 'cuerpo5'];
      shouldFlip = buildingBThirdFloorFlipped.includes(normalizedMeshName);
    } else if (isSecondFloor || isThirdFloor) {
      const side = this.babylonSceneService.getMeshFacingSide(meshName, 'z');
      shouldFlip = side === 1;
    }

    const baseAlphaSecondFloor = this.currentBuilding === 'B' ? -Math.PI / 2 : Math.PI / 2;
    const baseAlphaThirdFloorA = Math.PI / 2;
    const baseAlphaThirdFloorB = 0;
    const baseAlphaBuildingC = Math.PI;
    const buildingCPerpendicularBodies = isFirstFloor ? ['cuerpo13', 'cuerpo14'] : ['cuerpo12', 'cuerpo13'];
    const buildingDSide = this.currentBuilding === 'D'
      ? this.babylonSceneService.getMeshFacingSide(meshName, 'x')
      : null;
    const buildingESide = this.currentBuilding === 'E'
      ? this.babylonSceneService.getMeshFacingSide(meshName, 'z')
      : null;
    const currentBaseAlpha = this.currentBuilding === 'C'
      ? (isFirstFloor && normalizedMeshName === 'cuerpo3'
        ? -Math.PI / 2
        : (buildingCPerpendicularBodies.includes(normalizedMeshName) ? Math.PI / 2 : baseAlphaBuildingC))
      : (this.currentBuilding === 'E'
        ? (buildingESide === 1 ? -Math.PI / 2 : Math.PI / 2)
        : (this.currentBuilding === 'D'
          ? (buildingDSide === 1 ? Math.PI : 0)
          : (isSecondFloor
            ? baseAlphaSecondFloor
            : (isThirdFloor
              ? (this.currentBuilding === 'B' ? baseAlphaThirdFloorB : baseAlphaThirdFloorA)
              : Math.PI / 2))));

    const zoomRadius = this.currentBuilding === 'C' ? 9 : ((this.currentBuilding === 'D' || this.currentBuilding === 'E') ? 11 : 15);

    if (isFirstFloor && this.currentBuilding !== 'C' && this.currentBuilding !== 'D' && this.currentBuilding !== 'E') {
      this.babylonSceneService.focusOnMesh(meshName, zoomRadius, 1800, shouldFlip);
    } else {
      this.babylonSceneService.focusOnMesh(meshName, zoomRadius, 1800, shouldFlip, currentBaseAlpha);
    }
  }

  private animateCameraFocus(targetVector: BABYLON.Vector3, targetOrthoSize: number, durationMs = 700): void {
    if (!this.camera) return;

    const startTarget = this.camera.target.clone();
    const startOrthoSize = this.orthoSize;
    const startTime = performance.now();

    const animateStep = () => {
      const elapsed = performance.now() - startTime;
      const t = Math.min(elapsed / durationMs, 1);
      const eased = 1 - Math.pow(1 - t, 3); // ease-out

      if (this.camera) {
        const newTarget = BABYLON.Vector3.Lerp(startTarget, targetVector, eased);
        this.camera.setTarget(newTarget);
      }

      this.orthoSize = startOrthoSize + (targetOrthoSize - startOrthoSize) * eased;
      this.updateOrthoCamera();

      if (t < 1) {
        requestAnimationFrame(animateStep);
      }
    };

    requestAnimationFrame(animateStep);
  }


  /**
   * Devuelve el nombre del modelo .obj correspondiente a un edificio y piso dados.
   * Permite comparar si el usuario ya está viendo ese piso antes de disparar una recarga.
   */
  public resolveFloorModel(edificio: BuildingId, pisoStr: string): string {
    return this.buildingRegistry.resolveFloorModel(edificio, pisoStr);
  }

  private switchFloorByPisoName(pisoStr: string, edificio?: BuildingId): void {
    const targetBuilding = edificio || this.currentBuilding;
    const pisoLower = pisoStr.toLowerCase().replace(/\s+/g, '');
    let floorNumber = 1;
    if (/3/i.test(pisoLower)) {
      floorNumber = 3;
    } else if (/2/i.test(pisoLower)) {
      floorNumber = 2;
    } else if (/1/i.test(pisoLower)) {
      floorNumber = 1;
    }

    this.goToFloor(targetBuilding, floorNumber);
  }

  async onDestinationSelected(destinationName: string): Promise<void> {
    this.closeBuildingPrompt(false);
    this.selectedDestination = destinationName;
    this.searchStatus = '';
    this.clearNavSteps();
    const result = await this.mapNavService.calculateRoute(
      destinationName,
      (locName, cuerpoId) => this.babylonSceneService.getMeshWorldPosition(locName, cuerpoId),
      (building) => this.babylonSceneService.getBuildingWorldCenterInSede(building)
    );
    if (!result) {
      this.destinationCoordinatesText = `No se encontró la locación '${destinationName}'.`;
      // Ej.: salas sin coordenadas en Firestore (36 de 202 al 2026-11-24): antes
      // el usuario elegía la sala y no pasaba nada, sin ningún aviso.
      this.searchStatus = `No se pudo trazar una ruta hacia «${destinationName}»: esta ubicación todavía no está marcada en el mapa.`;
      this.cd.detectChanges();
      return;
    }

    // Cerrar el panel de detalle de locación al iniciar la ruta,
    // para dejar libre el espacio de las indicaciones a la izquierda.
    this.closeDetailPanel();

    if (result.isSedeNavigation) {
      // ══════════════════════════════════════════════════════════════════════
      // NAVEGACIÓN DESDE LA SEDE PRINCIPAL
      // ══════════════════════════════════════════════════════════════════════
      if (!result.hasSedeAccess) {
        this.activeRouteBreadcrumb = `Sede Renca ➔ Edif. ${result.edificio} (Acceso no definido)`;
        this.multiLegStepperVisible = false;
        this.stepperSteps = [];
        this.searchStatus = result.sedeMissingAccessMessage || `El acceso al Edificio ${result.edificio} no está definido en la Sede.`;
        this.destinationCoordinatesText = result.statusText;
        this.babylonSceneService.setDestinationMarker(result.coord);

        const cb = this.buildNavSteps(result.routePoints, destinationName);
        this.cd.detectChanges();
        await this.babylonSceneService.drawAnimatedRoute(result.routePoints, true, cb, false, {
          preserveIndividualY: true,
          straightSegments: true,
          isSedeRoute: true
        });
        this.cd.detectChanges();
        return;
      }

      if (result.isSedeOnlyDestination) {
        this.activeRouteBreadcrumb = `Sede Renca ➔ ${destinationName}`;
        this.multiLegStepperVisible = false;
        this.stepperSteps = [];
        this.destinationCoordinatesText = result.statusText;
        this.babylonSceneService.setDestinationMarker(result.coord);

        const cb = this.buildNavSteps(result.routePoints, destinationName);
        this.cd.detectChanges();
        await this.babylonSceneService.drawAnimatedRoute(result.routePoints, true, cb, false, {
          preserveIndividualY: true,
          straightSegments: true,
          isSedeRoute: true
        });
      } else if (result.leg1Points && result.leg2Points && result.targetBuilding) {
        this.isMultiFloorNavigating = true;
        try {
          this.babylonSceneService.clearDestinationMarker();

          const targetBld = result.targetBuilding;
          const targetFloor = result.targetFloor || result.piso;
          const accessLabel = result.sedeAccessName || 'Acceso';

          this.activeRouteBreadcrumb = `Sede Renca ➔ ${accessLabel} ➔ Edif. ${targetBld} (${targetFloor})`;
          this.multiLegStepperVisible = true;

          if (result.needsFloorChangeInTarget && result.leg3Points) {
            this.stepperSteps = [
              { number: 1, label: `Sede → ${accessLabel}`, done: false, active: true },
              { number: 2, label: `Edif. ${targetBld} (Escalera)`, done: false, active: false },
              { number: 3, label: `Destino ${targetFloor}`, done: false, active: false }
            ];
          } else {
            this.stepperSteps = [
              { number: 1, label: `Sede → ${accessLabel}`, done: false, active: true },
              { number: 2, label: `Entrada Edif. ${targetBld}`, done: false, active: false },
              { number: 3, label: `Llegada a Destino`, done: false, active: false }
            ];
          }

          // Tramo 1: Recorrido por la Sede hasta el acceso del edificio
          this.destinationCoordinatesText = `Camina por la Sede hacia ${accessLabel} (Edificio ${targetBld})...`;
          const cb1 = this.buildNavSteps(
            result.leg1Points,
            destinationName,
            `Paso 1: Sede hacia ${accessLabel}`
          );
          this.cd.detectChanges();
          await this.babylonSceneService.drawAnimatedRoute(result.leg1Points, true, cb1, false, {
            preserveIndividualY: true,
            straightSegments: true,
            isSedeRoute: true
          });

          const entryBld = result.sedeEntryBuilding || targetBld;
          const viaOtherBuilding = entryBld !== targetBld;

          // Pausar en el acceso del edificio esperando confirmación manual →
          await this.waitForFloorTransition(`Entrar al Edificio ${entryBld} →`);

          if (this.stepperSteps.length > 1) {
            this.stepperSteps[0].done = true;
            this.stepperSteps[0].active = false;
            this.stepperSteps[1].active = true;
          }

          // Transición 3D desde Sede hacia Piso 1 del edificio de entrada
          this.destinationCoordinatesText = `Entrando al Edificio ${entryBld} por ${accessLabel}...`;
          this.cd.detectChanges();

          const entryFloorModel = this.resolveFloorModel(entryBld, 'Piso 1');
          this.currentBuilding = entryBld;
          this.currentFloor = entryFloorModel;
          this.currentFloorModel = entryFloorModel;
          this._lastLoadedFloor = entryFloorModel;
          this._lastLoadedBuilding = entryBld;
          this.mapNavService.setBuilding(entryBld);
          this.mapNavService.setFloor(entryFloorModel);
          this.cd.detectChanges();

          await this.babylonSceneService.loadModelWithTransition(entryFloorModel, entryBld, 'up');

          if (viaOtherBuilding && result.leg3Points) {
            // Tramo 2: Cruzar desde el edificio de entrada (ej. B) hacia el edificio destino (ej. A)
            this.destinationCoordinatesText = `Paso 2: Dirígete al conector hacia el Edificio ${targetBld}...`;
            const cbEntry = this.buildNavSteps(
              result.leg2Points,
              destinationName,
              `Paso 2: Edif. ${entryBld} → Edif. ${targetBld}`
            );
            this.cd.detectChanges();
            await this.babylonSceneService.drawAnimatedRoute(result.leg2Points, true, cbEntry, true);

            await this.waitForFloorTransition(`Ir al Edificio ${targetBld} →`);

            const targetPiso1Model = this.resolveFloorModel(targetBld, 'Piso 1');
            this.currentBuilding = targetBld;
            this.currentFloor = targetPiso1Model;
            this.currentFloorModel = targetPiso1Model;
            this._lastLoadedFloor = targetPiso1Model;
            this._lastLoadedBuilding = targetBld;
            this.mapNavService.setBuilding(targetBld);
            this.mapNavService.setFloor(targetPiso1Model);
            this.cd.detectChanges();

            await this.babylonSceneService.loadModelWithTransition(
              targetPiso1Model,
              targetBld,
              result.lateralDirection || 'right'
            );

            if (result.needsFloorChangeInTarget && result.leg4Points) {
              this.destinationCoordinatesText = `Dirígete a la ${result.stairNameInTarget || 'escalera'}...`;
              const cbStair = this.buildNavSteps(
                result.leg3Points,
                destinationName,
                `Edif. ${targetBld}: Escalera hacia ${targetFloor}`
              );
              this.cd.detectChanges();
              await this.babylonSceneService.drawAnimatedRoute(result.leg3Points, true, cbStair, true);

              const vertAction = result.verticalDirection === 'up' ? 'Subir' : 'Bajar';
              await this.waitForFloorTransition(`${vertAction} a ${targetFloor} →`);

              if (this.stepperSteps.length > 2) {
                this.stepperSteps[1].done = true;
                this.stepperSteps[1].active = false;
                this.stepperSteps[2].active = true;
              }

              const finalFloorModel = this.resolveFloorModel(targetBld, targetFloor);
              this.currentFloor = finalFloorModel;
              this.currentFloorModel = finalFloorModel;
              this._lastLoadedFloor = finalFloorModel;
              this._lastLoadedBuilding = targetBld;
              this.mapNavService.setFloor(finalFloorModel);
              this.cd.detectChanges();

              await this.babylonSceneService.loadModelWithTransition(
                finalFloorModel,
                targetBld,
                result.verticalDirection || 'up'
              );

              this.destinationCoordinatesText = `Continúa hacia ${destinationName}`;
              const cbFinal = this.buildNavSteps(
                result.leg4Points,
                destinationName,
                `Paso final: en ${targetFloor}`
              );
              this.cd.detectChanges();
              this.babylonSceneService.setDestinationMarker(result.coord);
              await this.babylonSceneService.drawAnimatedRoute(result.leg4Points, true, cbFinal);
              this.stepperSteps.forEach(s => { s.done = true; s.active = false; });
              this.destinationCoordinatesText = result.statusText;
            } else {
              this.destinationCoordinatesText = `Continúa hacia ${destinationName}`;
              const cbFinal = this.buildNavSteps(
                result.leg3Points,
                destinationName,
                `Edif. ${targetBld} (Piso 1)`
              );
              this.cd.detectChanges();
              this.babylonSceneService.setDestinationMarker(result.coord);
              await this.babylonSceneService.drawAnimatedRoute(result.leg3Points, true, cbFinal, true);
              this.stepperSteps.forEach(s => { s.done = true; s.active = false; });
              this.destinationCoordinatesText = result.statusText;
            }
          } else if (result.needsFloorChangeInTarget && result.leg3Points) {
            // Tramo 2: Desde el acceso de entrada en Piso 1 hacia la escalera
            this.destinationCoordinatesText = `Paso 2: Dirígete a la ${result.stairNameInTarget || 'escalera'}...`;
            const cb2 = this.buildNavSteps(
              result.leg2Points,
              destinationName,
              `Paso 2: Escalera hacia ${targetFloor}`
            );
            this.cd.detectChanges();
            await this.babylonSceneService.drawAnimatedRoute(result.leg2Points, true, cb2, true);

            const vertAction = result.verticalDirection === 'up' ? 'Subir' : 'Bajar';
            await this.waitForFloorTransition(`${vertAction} a ${targetFloor} →`);

            if (this.stepperSteps.length > 2) {
              this.stepperSteps[1].done = true;
              this.stepperSteps[1].active = false;
              this.stepperSteps[2].active = true;
            }

            this.destinationCoordinatesText = `${vertAction === 'Subir' ? 'Subiendo' : 'Bajando'} a ${targetFloor}...`;
            this.cd.detectChanges();

            const finalFloorModel = this.resolveFloorModel(targetBld, targetFloor);
            this.currentFloor = finalFloorModel;
            this.currentFloorModel = finalFloorModel;
            this._lastLoadedFloor = finalFloorModel;
            this._lastLoadedBuilding = targetBld;
            this.mapNavService.setFloor(finalFloorModel);
            this.cd.detectChanges();

            await this.babylonSceneService.loadModelWithTransition(
              finalFloorModel,
              targetBld,
              result.verticalDirection || 'up'
            );

            // Tramo 3: Desde la escalera hasta la sala destino
            this.destinationCoordinatesText = `Paso 3: Continúa hacia ${destinationName}`;
            const cb3 = this.buildNavSteps(
              result.leg3Points,
              destinationName,
              `Paso 3: en ${targetFloor}`
            );
            this.cd.detectChanges();

            this.babylonSceneService.setDestinationMarker(result.coord);
            await this.babylonSceneService.drawAnimatedRoute(result.leg3Points, true, cb3);
            this.stepperSteps.forEach(s => { s.done = true; s.active = false; });
            this.destinationCoordinatesText = result.statusText;
          } else {
            // Tramo 2: Desde el acceso de entrada en Piso 1 directo a la sala destino
            this.destinationCoordinatesText = `Paso 2: Continúa hacia ${destinationName}`;
            const cb2 = this.buildNavSteps(
              result.leg2Points,
              destinationName,
              `Paso 2: desde ${accessLabel}`
            );
            this.cd.detectChanges();

            this.babylonSceneService.setDestinationMarker(result.coord);
            await this.babylonSceneService.drawAnimatedRoute(result.leg2Points, true, cb2, true);
            this.stepperSteps.forEach(s => { s.done = true; s.active = false; });
            this.destinationCoordinatesText = result.statusText;
          }
        } finally {
          this.isMultiFloorNavigating = false;
        }
      }
    } else if (result.isInterBuilding && result.leg1Points && result.leg2Points) {
      // ══════════════════════════════════════════════════════════════════════
      // NAVEGACIÓN INTER-EDIFICIO SECUENCIAL (TRANSICIÓN LATERAL)
      // ══════════════════════════════════════════════════════════════════════
      this.isMultiFloorNavigating = true;
      try {
        this.babylonSceneService.clearDestinationMarker();

        const targetBld = result.targetBuilding || 'B';
        const sourceBld = this.currentBuilding;
        const sourceFloor = this.currentFloorModel;
        const targetFloor = result.targetFloor || result.piso;

        this.activeRouteBreadcrumb = `Edif. ${sourceBld} (${sourceFloor}) ➔ Pasillo de Conexión ➔ Edif. ${targetBld} (${targetFloor})`;
        this.multiLegStepperVisible = true;

        if (result.needsFloorChangeInTarget && result.leg3Points) {
          this.stepperSteps = [
            { number: 1, label: `Salida Edif. ${sourceBld}`, done: false, active: true },
            { number: 2, label: `Cruce & Escalera ${targetBld}`, done: false, active: false },
            { number: 3, label: `Destino ${targetFloor}`, done: false, active: false }
          ];
        } else {
          this.stepperSteps = [
            { number: 1, label: `Salida Edif. ${sourceBld}`, done: false, active: true },
            { number: 2, label: `Entrada Edif. ${targetBld}`, done: false, active: false },
            { number: 3, label: `Llegada a Destino`, done: false, active: false }
          ];
        }

        // Tramo 1: En edificio origen hacia la salida/conector
        this.destinationCoordinatesText = `Dirígete a la salida hacia Edificio ${result.targetBuilding} (${result.connectorName})...`;
        const cb1 = this.buildNavSteps(
          result.leg1Points,
          destinationName,
          `Paso 1: Salida hacia Edificio ${result.targetBuilding}`
        );
        this.cd.detectChanges();
        await this.babylonSceneService.drawAnimatedRoute(result.leg1Points, true, cb1);

        // Esperar a que el usuario complete el tramo 1 y confirme el cruce
        await this.waitForFloorTransition(`Cruzar al Edificio ${result.targetBuilding} →`);

        // Avanzar estado del stepper al tramo 2
        if (this.stepperSteps.length > 1) {
          this.stepperSteps[0].done = true;
          this.stepperSteps[0].active = false;
          this.stepperSteps[1].active = true;
        }

        // Transición LATERAL 3D al nuevo edificio
        this.destinationCoordinatesText = `Cruzando al Edificio ${result.targetBuilding}...`;
        this.cd.detectChanges();

        const interBuilding = result.intermediateBuilding || result.targetBuilding!;
        const interFloor = result.intermediateFloor || result.piso;
        const interFloorModel = this.resolveFloorModel(interBuilding, interFloor);

        this.currentBuilding = interBuilding;
        this.currentFloor = interFloorModel;
        this.currentFloorModel = interFloorModel;
        this._lastLoadedFloor = interFloorModel;
        this._lastLoadedBuilding = interBuilding;
        this.mapNavService.setBuilding(interBuilding);
        this.mapNavService.setFloor(interFloorModel);
        this.cd.detectChanges();

        const lastP = result.leg1Points[result.leg1Points.length - 1];
        const firstP = result.leg2Points[0];
        const connectorOut = lastP ? { x: lastP.x, y: lastP.y, z: lastP.z } : undefined;
        const connectorIn = firstP ? { x: firstP.x, y: firstP.y, z: firstP.z } : undefined;

        await this.babylonSceneService.loadModelWithTransition(
          interFloorModel,
          interBuilding,
          result.lateralDirection || 'right',
          connectorOut,
          connectorIn
        );

        if (result.needsFloorChangeInTarget && result.leg3Points) {
          // Tramo 2: Desde entrada en edificio destino hacia la escalera
          this.destinationCoordinatesText = `Paso 2: Dirígete a la ${result.stairNameInTarget || 'escalera'}...`;
          const cb2 = this.buildNavSteps(
            result.leg2Points,
            destinationName,
            `Paso 2: Escalera hacia ${result.targetFloor || result.piso}`
          );
          this.cd.detectChanges();
          await this.babylonSceneService.drawAnimatedRoute(result.leg2Points, true, cb2, true);

          // Esperar confirmación de cambio de piso
          const vertAction = result.verticalDirection === 'up' ? 'Subir' : 'Bajar';
          await this.waitForFloorTransition(`${vertAction} a ${result.targetFloor || result.piso} →`);

          // Avanzar estado del stepper al tramo 3
          if (this.stepperSteps.length > 2) {
            this.stepperSteps[1].done = true;
            this.stepperSteps[1].active = false;
            this.stepperSteps[2].active = true;
          }

          // Transición VERTICAL 3D al piso final del edificio destino
          this.destinationCoordinatesText = `${vertAction === 'Subir' ? 'Subiendo' : 'Bajando'} a ${result.targetFloor || result.piso}...`;
          this.cd.detectChanges();

          const finalFloorModel = this.resolveFloorModel(result.targetBuilding!, result.targetFloor || result.piso);
          this.currentFloor = finalFloorModel;
          this.currentFloorModel = finalFloorModel;
          this._lastLoadedFloor = finalFloorModel;
          this._lastLoadedBuilding = result.targetBuilding!;
          this.mapNavService.setFloor(finalFloorModel);
          this.cd.detectChanges();

          await this.babylonSceneService.loadModelWithTransition(
            finalFloorModel,
            result.targetBuilding!,
            result.verticalDirection || 'up'
          );

          // Tramo 3: Desde la escalera hasta la sala destino
          this.destinationCoordinatesText = `Paso 3: Continúa hacia ${destinationName}`;
          const cb3 = this.buildNavSteps(
            result.leg3Points,
            destinationName,
            `Paso 3: en ${result.targetFloor || result.piso}`
          );
          this.cd.detectChanges();

          this.babylonSceneService.setDestinationMarker(result.coord);
          await this.babylonSceneService.drawAnimatedRoute(result.leg3Points, true, cb3);
          this.stepperSteps.forEach(s => { s.done = true; s.active = false; });
          this.destinationCoordinatesText = result.statusText;
        } else {
          // Tramo 2: Directo a la sala destino en el mismo piso del edificio destino
          this.destinationCoordinatesText = `Paso 2: Continúa hacia ${destinationName}`;
          const cb2 = this.buildNavSteps(
            result.leg2Points,
            destinationName,
            `Paso 2: en ${result.piso}`
          );
          this.cd.detectChanges();

          this.babylonSceneService.setDestinationMarker(result.coord);
          await this.babylonSceneService.drawAnimatedRoute(result.leg2Points, true, cb2, true);
          this.stepperSteps.forEach(s => { s.done = true; s.active = false; });
          this.destinationCoordinatesText = result.statusText;
        }
      } finally {
        this.isMultiFloorNavigating = false;
      }
    } else if (result.isMultiFloor && result.leg1Points && result.leg2Points) {
      // ══════════════════════════════════════════════════════════════════════
      // NAVEGACIÓN MULTI-PISO SECUENCIAL
      // ══════════════════════════════════════════════════════════════════════
      this.isMultiFloorNavigating = true;
      try {
        this.babylonSceneService.clearDestinationMarker();

        this.activeRouteBreadcrumb = `Edif. ${result.edificio} (${this.currentFloorModel}) ➔ ${result.chosenStairName} ➔ ${result.piso}`;
        this.multiLegStepperVisible = true;
        this.stepperSteps = [
          { number: 1, label: `Hacia ${result.chosenStairName}`, done: false, active: true },
          { number: 2, label: `${result.direction === 'up' ? 'Subir' : 'Bajar'} a ${result.piso}`, done: false, active: false },
          { number: 3, label: `Llegada a Destino`, done: false, active: false }
        ];

        // Tramo 1: Dirigirse a la escalera
        this.destinationCoordinatesText = `Dirígete a la ${result.chosenStairName}...`;
        const cb1 = this.buildNavSteps(
          result.leg1Points,
          destinationName,
          `Paso 1: ir a ${result.piso} por ${result.chosenStairName}`
        );
        this.cd.detectChanges();
        await this.babylonSceneService.drawAnimatedRoute(result.leg1Points, true, cb1);

        // Esperar a que el usuario navegue manualmente el tramo 1 y pulse →
        // para confirmar que desea pasar al siguiente piso.
        const floorAction = result.direction === 'up' ? 'Subir' : 'Bajar';
        await this.waitForFloorTransition(`${floorAction} a ${result.piso} →`);

        // Avanzar estado del stepper al tramo 2
        if (this.stepperSteps.length > 1) {
          this.stepperSteps[0].done = true;
          this.stepperSteps[0].active = false;
          this.stepperSteps[1].active = true;
        }

        // Transición de piso
        this.destinationCoordinatesText = `${result.direction === 'up' ? 'Subiendo' : 'Bajando'} a ${result.piso}...`;
        this.cd.detectChanges();

        const targetFloorModel = this.resolveFloorModel(result.edificio, result.piso);
        this._lastLoadedFloor = targetFloorModel;
        this._lastLoadedBuilding = result.edificio;
        this.currentFloor = targetFloorModel;
        this.currentFloorModel = targetFloorModel;
        this.mapNavService.setFloor(targetFloorModel);

        await this.babylonSceneService.loadModelWithTransition(
          targetFloorModel,
          result.edificio,
          result.direction || 'up'
        );

        // Tramo 2: Desde escalera hasta la sala en el piso destino
        this.destinationCoordinatesText = `Paso 2: Continúa hacia ${destinationName}`;
        const cb2 = this.buildNavSteps(
          result.leg2Points,
          destinationName,
          `Paso 2: en ${result.piso}`
        );
        this.cd.detectChanges();

        this.babylonSceneService.setDestinationMarker(result.coord);
        await this.babylonSceneService.drawAnimatedRoute(result.leg2Points, true, cb2);
        this.stepperSteps.forEach(s => { s.done = true; s.active = false; });

        this.destinationCoordinatesText = result.statusText;
      } finally {
        this.isMultiFloorNavigating = false;
      }
    } else {
      // ══════════════════════════════════════════════════════════════════════
      // RUTA EN EL MISMO PISO (O DIFERENTE EDIFICIO)
      // ══════════════════════════════════════════════════════════════════════
      this.activeRouteBreadcrumb = `Edif. ${result.edificio} (${result.piso}) ➔ ${destinationName}`;
      this.multiLegStepperVisible = false;
      this.stepperSteps = [];

      if (result.piso) {
        const targetFloorModel = this.resolveFloorModel(result.edificio, result.piso);
        const alreadyOnCorrectFloor =
          this.currentBuilding === result.edificio &&
          this.currentFloor === targetFloorModel;

        if (!alreadyOnCorrectFloor) {
          this.switchFloorByPisoName(result.piso, result.edificio);
          await this.activeFloorTransitionPromise;
        }
      }
      this.destinationCoordinatesText = result.statusText;
      this.babylonSceneService.setDestinationMarker(result.coord);

      const rawPoints = result.routePoints;
      const worldPoints = rawPoints.map((pt, i) => {
        if (i === rawPoints.length - 1 && result.coord) {
          return result.coord.clone();
        }
        return pt.clone();
      });

      const cb = this.buildNavSteps(worldPoints, destinationName);
      this.babylonSceneService.drawAnimatedRoute(worldPoints, true, cb);
    }

    const loc = await this.mapNavService.findLocationByName(destinationName);
    if (loc) {
      this.selectedLocationInfo = {
        nombre: loc.Nombre || loc.nombre || destinationName,
        desc: `${loc.Tipo || loc.tipo || 'Espacio académico'} — Edificio ${result.edificio}, ${result.piso}.`,
        edificio: result.edificio,
        piso: result.piso,
      };
      this.mapNavService.setSelectedLocation(this.selectedLocationInfo);
    }

    this.cd.detectChanges();
  }

  /**
   * Genera la instrucción textual de navegación para un segmento dado.
   * Usa la geometría del segmento (eje dominante) y la del segmento anterior para detectar giros.
   */
  public getStepInstruction(
    segmentIndex: number,
    totalSegments: number,
    from: any,
    to: any,
    prevFrom?: any,
    prevTo?: any
  ): string {
    const isLast = segmentIndex + 1 >= totalSegments;

    if (isLast) {
      return 'Has llegado a tu destino 🎯';
    }

    if (segmentIndex === 0) {
      return this.currentBuilding === 'S'
        ? 'Dirígete hacia la ruta principal de la Sede'
        : 'Sal por la entrada principal';
    }

    // Detectar eje dominante del segmento actual
    const dx = to.x - from.x;
    const dz = to.z - from.z;

    // Detectar cambio de dirección respecto al segmento anterior
    if (prevFrom && prevTo) {
      const prevDx = prevTo.x - prevFrom.x;
      const prevDz = prevTo.z - prevFrom.z;

      const prevAxisIsX = Math.abs(prevDx) >= Math.abs(prevDz);
      const currAxisIsX = Math.abs(dx) >= Math.abs(dz);

      // Hubo un cambio de eje dominante → hay giro
      if (prevAxisIsX !== currAxisIsX) {
        // Determinar si es izquierda o derecha usando producto cruzado 2D
        // cross = prevDx * dz - prevDz * dx  (componente Y del cross product)
        const cross = prevDx * dz - prevDz * dx;
        if (cross > 0) {
          return 'Gira a la izquierda';
        } else {
          return 'Gira a la derecha';
        }
      }
    }

    return 'Avanza por el pasillo';
  }

  /**
   * Genera el array completo de tarjetas de navegación a partir de los puntos de ruta,
   * guarda el callback en activeSegmentCb para poder reutilizarlo en navNext/navPrev,
   * y retorna el callback que sincroniza la tarjeta activa con el segmento mostrado.
   */
  private buildNavSteps(
    routePoints: any[],
    destinationName: string,
    phaseLabel?: string
  ): (segmentIndex: number, totalSegments: number, midpoint: any, isLast: boolean) => void {
    const totalSegments = routePoints.length - 1;

    // Generar todas las tarjetas de una vez
    const steps = routePoints.slice(0, -1).map((from, i) => {
      const to = routePoints[i + 1];
      const prevFrom = i > 0 ? routePoints[i - 1] : undefined;
      const prevTo   = i > 0 ? routePoints[i]     : undefined;
      const text = this.getStepInstruction(i, totalSegments, from, to, prevFrom, prevTo);
      const icon = i === 0 ? '🚶' : (i + 1 >= totalSegments) ? '🎯' : text.includes('Gira') ? '↩️' : '➡️';
      return { icon, text, done: false, active: false };
    });

    // Si hay etiqueta de fase (multi-piso), añadir tarjeta de fase al inicio
    // En celular no se muestra la tarjeta final "Has llegado a tu destino" (si hay más de un paso):
    // la tarjeta anterior queda activa durante el último tramo.
    const visibleSteps = (this.isCompactView && steps.length > 1) ? steps.slice(0, -1) : steps;
    const phaseStep = phaseLabel ? [{ icon: '🏢', text: phaseLabel, done: false, active: false }] : [];
    this.navSteps = [...phaseStep, ...visibleSteps];
    this.navStepsVisible = true;

    // Reiniciar el índice de segmento activo para la navegación manual
    this.currentRouteSegment = 0;

    const phaseOffset = phaseLabel ? 1 : 0;
    const maxIdx = this.navSteps.length - 1;

    // Activar el primer paso real inmediatamente (antes de que llegue el primer callback)
    const firstRealIdx = phaseOffset;
    if (this.navSteps[firstRealIdx]) {
      this.navSteps[firstRealIdx] = { ...this.navSteps[firstRealIdx], active: true };
    }
    this.activeStepIndex = firstRealIdx;
    this.cd.detectChanges();

    const cb = (_segmentIndex: number, _totalSegments: number, _midpoint: any, isLast: boolean) => {
      // Clampear el índice real al rango del array de pasos.
      // Esto protege contra el punto de codo extra que insertElbowPoint puede agregar.
      const rawIdx = _segmentIndex + phaseOffset;
      const realIdx = Math.min(rawIdx, maxIdx);

      // Resetear estados de todos los pasos
      this.navSteps = this.navSteps.map((s, idx) => {
        if (idx < realIdx) {
          return { ...s, done: true, active: false };
        } else if (idx === realIdx) {
          return { ...s, done: false, active: true };
        } else {
          return { ...s, done: false, active: false };
        }
      });

      this.activeStepIndex = realIdx;
      this.currentRouteSegment = _segmentIndex;

      // Auto-scroll fluido de la tarjeta de navegación activa
      if (typeof document !== 'undefined') {
        setTimeout(() => {
          const activeCard = document.querySelector('.nav-step-card.is-active');
          if (activeCard) {
            activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }, 40);
      }

      if (isLast) {
        if (this.pendingFloorResolve) {
          // Hay una transición de piso esperando: activar el botón verde
          // en lugar de marcar los pasos como completados.
          this.navPendingFloorTransition = true;
        } else if (!this.babylonSceneService.isRouteAutoPlaying()) {
          // Ruta normal sin cambio de piso y sin recorrido automático: marcar todos como completados.
          // Con recorrido automático el cierre lo hace onRouteAutoPlayFinished al terminar de caminar
          setTimeout(() => {
            this.navSteps = this.navSteps.map(s => ({ ...s, done: true, active: false }));
            this.cd.detectChanges();
          }, 400);
          // Ocultar tarjetas, flechas y marcador tras mostrar brevemente el mensaje de llegada
          setTimeout(() => {
            this.clearNavSteps();
            this.babylonSceneService.clearGuideArrows();
            this.babylonSceneService.clearDestinationMarker();
            this.babylonSceneService.zoomOutToBuildingOverview();
            this.cd.detectChanges();
          }, 3500);
        }
      }

      this.cd.detectChanges();
    };


    // Guardar el callback para reutilizarlo en navNext/navPrev
    this.activeSegmentCb = cb;

    return cb;
  }
  /** Fin del recorrido automático de la ruta final: marca los pasos como completados y cierra el panel. */
  private onRouteAutoPlayFinished(): void {
    // Si la ruta espera una confirmación (entrar al edificio, subir escalera) no se cierra nada
    if (this.pendingFloorResolve) return;

    this.navSteps = this.navSteps.map(s => ({ ...s, done: true, active: false }));
    const doneSteps = this.navSteps;
    this.cd.detectChanges();

    setTimeout(() => {
      if (this.navSteps !== doneSteps) return; // el usuario empezó otra ruta mientras tanto
      this.clearNavSteps();
      this.babylonSceneService.clearGuideArrows();
      this.babylonSceneService.clearDestinationMarker();
      this.babylonSceneService.zoomOutToBuildingOverview();
      this.cd.detectChanges();
    }, 1500);
  }

  /** Avanza al siguiente segmento de la ruta (navegación manual).
   *  Si hay una transición de piso pendiente y el usuario está en el último
   *  paso, este botón la dispara en lugar de avanzar un segmento más. */
  public navNext(): void {
    // Caso especial: transición de piso pendiente → resolverla
    if (this.navPendingFloorTransition && this.pendingFloorResolve) {
      const resolve = this.pendingFloorResolve;
      this.pendingFloorResolve = null;
      this.navPendingFloorTransition = false;
      this.navPendingFloorLabel = '';
      this.cd.detectChanges();
      resolve();
      return;
    }

    const total = this.babylonSceneService.getRouteSegmentCount();
    if (total === 0 || this.currentRouteSegment >= total - 1) return;
    const next = this.currentRouteSegment + 1;
    this.babylonSceneService.showRouteStep(next, total, this.activeSegmentCb);
  }

  /** Retrocede al segmento anterior de la ruta (navegación manual) */
  public navPrev(): void {
    // No se puede retroceder si hay una transición de piso pendiente
    if (this.navPendingFloorTransition) return;
    const total = this.babylonSceneService.getRouteSegmentCount();
    if (total === 0 || this.currentRouteSegment <= 0) return;
    const prev = this.currentRouteSegment - 1;
    this.babylonSceneService.showRouteStep(prev, total, this.activeSegmentCb);
  }
 /** Total real de tramos de la ruta en pantalla: el mismo que usan las flechas, así el contador nunca se pasa. */
  public get routeSegmentTotal(): number {
    return Math.max(this.babylonSceneService.getRouteSegmentCount(), this.currentRouteSegment + 1);
  }
    /** Vista de celular (mismo corte que los estilos @media (max-width: 600px)). */
  private get isCompactView(): boolean {
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 600px)').matches;
  }
  /** Indica si hay un paso anterior al que retroceder */
  public get canNavPrev(): boolean {
    if (this.navPendingFloorTransition) return false;
    return this.navStepsVisible && this.currentRouteSegment > 0;
  }

  /** Indica si hay un paso siguiente al que avanzar (o una transición de piso que confirmar) */
  public get canNavNext(): boolean {
    if (this.navPendingFloorTransition) return true;
    const total = this.babylonSceneService.getRouteSegmentCount();
    return this.navStepsVisible && this.currentRouteSegment < total - 1;
  }

  /**
   * Pausa la navegación multi-piso esperando que el usuario pulse → manualmente.
   * Muestra una etiqueta especial en el botón de avance.
   * @param label Texto descriptivo de la transición, p. ej. "Subir a Piso 2"
   */
  public waitForFloorTransition(label: string): Promise<void> {
    // Solo guarda la etiqueta y el resolver.
    // navPendingFloorTransition se activará cuando el callback del último
    // segmento del tramo 1 detecte isLast=true.
    this.navPendingFloorLabel = label;
    const total = this.babylonSceneService.getRouteSegmentCount();
    if (total <= 1 || this.currentRouteSegment >= total - 1) {
      this.navPendingFloorTransition = true;
    }
    this.cd.detectChanges();
    return new Promise<void>(resolve => {
      this.pendingFloorResolve = resolve;
    });
  }


  /** Limpia el panel de tarjetas de navegación y el estado de transición de piso */
  private clearNavSteps(): void {
    this.navSteps = [];
    this.navStepsVisible = false;
    this.activeStepIndex = -1;
    this.currentRouteSegment = 0;
    this.activeSegmentCb = undefined;
    this.navPendingFloorTransition = false;
    this.navPendingFloorLabel = '';
    this.multiLegStepperVisible = false;
    this.stepperSteps = [];
    this.activeRouteBreadcrumb = null;
    // Si había una transición pendiente, descartarla
    if (this.pendingFloorResolve) {
      this.pendingFloorResolve = null;
    }
  }

  public onCompassClick(): void {
    this.babylonSceneService.resetCameraToNorth();
  }




  onSearchCleared(): void {
    this.selectedDestination = null;
    this.searchStatus = '';
    this.destinationCoordinatesText = '';
    this.clearNavSteps();
    this.babylonSceneService.clearGuideArrows();
    this.babylonSceneService.clearDestinationMarker();
  }
  /**
  * Cancela la ruta en curso desde el botón ✕ del panel de indicaciones.
  * En celular el buscador se oculta mientras hay ruta, así que la salida es desde aquí.
  */
  public cancelRoute(): void {
    this.onSearchCleared();
    // Si la ruta esperaba confirmar un cambio de piso o edificio, ese flujo queda detenido:
    // se libera el bloqueo para que el selector de pisos siga funcionando.
    this.isMultiFloorNavigating = false;
    this.cd.detectChanges();
  }

  onZoomIn(): void {
    this.babylonSceneService.zoomIn();
    if (this.camera && this.camera.mode === BABYLON.Camera.ORTHOGRAPHIC_CAMERA) {
      this.orthoSize = Math.max(2, this.orthoSize - 3);
      this.updateOrthoCamera();
    } else if (this.camera) {
      this.camera.radius = Math.max(2, this.camera.radius - 3);
    }
  }

  onFloorSelected(floorKey: string): void {
    this.closeBuildingPrompt();

    // Si ya viene con el nombre del modelo .obj, usarlo directamente
    if (floorKey && floorKey.toLowerCase().endsWith('.obj')) {
      this.currentFloor = floorKey;
      this.currentFloorModel = floorKey;
      this.mapNavService.setFloor(floorKey);
      return;
    }

    const targetFloor = this.currentBuilding === 'C'
      ? floorKey === 'second'
        ? this.buildingCSecondFloorModel
        : this.buildingCFirstFloorModel
      : this.currentBuilding === 'D'
        ? floorKey === 'second'
          ? this.buildingDSecondFloorModel
          : this.buildingDFirstFloorModel
        : this.currentBuilding === 'E'
          ? floorKey === 'second'
            ? this.buildingESecondFloorModel
            : this.buildingEFirstFloorModel
        : this.currentBuilding === 'F'
          ? floorKey === 'second'
            ? this.buildingFSecondFloorModel
            : this.buildingFFirstFloorModel
        : this.currentBuilding === 'H'
          ? this.buildingHFirstFloorModel
        : this.currentBuilding === 'J'
          ? floorKey === 'second'
            ? this.buildingJSecondFloorModel
            : this.buildingJFirstFloorModel
        : this.currentBuilding === 'K'
          ? floorKey === 'second'
            ? this.buildingKSecondFloorModel
            : this.buildingKFirstFloorModel
        : this.currentBuilding === 'L'
          ? this.buildingLFirstFloorModel
        : this.currentBuilding === 'M'
          ? this.buildingMFirstFloorModel
        : this.currentBuilding === 'G'
          ? (floorKey === 'third' || floorKey === 'floor_3' || floorKey === '3')
            ? this.buildingGThirdFloorModel
            : (floorKey === 'second' || floorKey === 'floor_2' || floorKey === '2')
              ? this.buildingGSecondFloorModel
              : (floorKey === 'entrepiso' || floorKey === 'floor_1.5' || floorKey === '1.5')
                ? this.buildingGEntrepisoFloorModel
                : this.buildingGFirstFloorModel
          : this.currentBuilding === 'B'
          ? floorKey === 'first'
            ? this.buildingBFirstFloorModel
            : floorKey === 'second'
              ? this.buildingBSecondFloorModel
              : this.buildingBThirdFloorModel
          : floorKey === 'first'
            ? this.firstFloorModel
            : floorKey === 'second'
              ? this.secondFloorModel
              : this.thirdFloorModel;

    this.currentFloor = targetFloor;
    this.mapNavService.setFloor(targetFloor);
  }


  closeFloorDialog(): void {
    this.floorDialogVisible = false;
  }

  private handleBuildingBMarkerClick(): void {
    this.goToBuildingSameFloor('B');
  }

  /**
   * Detecta mallas de estructura/pasillo en modelos C/D/E que deben ignorarse al hacer clic.
   * Convencion de nombres en los .obj de C/D/E:
   *   - Salas:      C101, D203, E104  (letra + 3 digitos)
   *   - Estructura: C_P1_Grupo_1, D_P2_Estructura, E_P1_Grupo_13  (con _P[N]_)
   * Las mallas de estructura son partes del piso/pasillo, NO salas ni escaleras.
   */
  public isStructureMesh(meshName: string | null | undefined): boolean {
    if (!meshName) return false;
    const raw = meshName.toLowerCase();
    // Mallas de estructura pura (ej. C_P2_Estructura, D_P1_Estructura, suelo, techo)
    return /estructura/i.test(raw);
  }

  public isFloorSelectionTrigger(meshName: string | null | undefined): boolean {
    if (!meshName) return false;
    const raw = meshName.toLowerCase();
    const normalized = raw.replace(/[^a-z0-9]/g, '');

    // 1. Nombre semántico de escalera (aplica a cualquier edificio)
    if (/escalera|stair|stairs/.test(raw)) return true;

    // 2. Mallas de escalera específicas en Edificio B donde Firestore no tiene documentos de escalera
    if (this.currentBuilding === 'B') {
      const bStairs = ['cuerpo0', 'cuerpo97'];
      if (bStairs.includes(normalized)) return true;
    }

    return false;
  }

  public goToFloor(buildingId: BuildingId, floorNumber: number): void {
    const floorDef = this.buildingRegistry.getFloor(buildingId, floorNumber);
    if (!floorDef) {
      console.warn(`[Map3D Diagnostic] ⚠️ No existe modelo 3D configurado para Edificio ${buildingId} / Piso ${floorNumber}.`);
      return;
    }
    // NO actualizar _lastLoadedFloor aquí: la suscripción a currentFloor$ lo hará
    // y es quien decide si llamar a loadModel / loadModelWithTransition.
    this.currentBuilding = buildingId;
    this.currentFloor = floorDef.modelFile;
    this.currentFloorModel = floorDef.modelFile;
    this.mapNavService.setBuilding(buildingId);
    this.mapNavService.setFloor(floorDef.modelFile);
  }

  public goToSede(): void {
    // NO actualizar _lastLoadedFloor aquí: la suscripción a currentFloor$ lo hará.
    this.currentBuilding = 'S';
    this.currentFloor = this.sedeModel;
    this.currentFloorModel = this.sedeModel;
    this.mapNavService.setBuilding('S');
    this.mapNavService.setFloor(this.sedeModel);
  }

  /**
   * Wrapper público para enfocar un mesh desde el NavDrawerComponent.
   * Reutiliza la lógica privada existente de focusOnMeshIfNeeded.
   */
  public focusOnMeshExternal(meshName: string): void {
    this.focusOnMeshIfNeeded(meshName);
  }

  /**
   * Maneja la selección de una localidad desde el panel lateral (NavDrawerComponent).
   * Funciona idénticamente a cuando el usuario hace clic sobre un cuerpo 3D en el mapa:
   * 1. Cambia de edificio y piso si es necesario.
   * 2. Localiza y enfoca suavemente el cuerpo 3D de la sala/servicio con la cámara.
   * 3. Abre el panel de información detallada (`app-location-detail-panel`) en pantalla.
   * 4. Si se solicita autoRoute, calcula y dibuja la ruta hacia el destino.
   */
  public async selectLocationFromDrawer(loc: {
    nombre: string;
    edificio: BuildingId;
    piso: string;
    floorNum?: number;
    cuerpo?: number | string | null;
    meshName?: string;
    tipo?: string;
    desc?: string;
    coordenadas?: { x: number; y: number; z: number } | null;
    autoRoute?: boolean;
  }): Promise<void> {
    this.closeBuildingPrompt(false);
    this.closeDetailPanel();

    const floorNum = loc.floorNum || (loc.piso ? parseInt(loc.piso.replace(/\D/g, ''), 10) || 1 : 1);
    const buildingId: BuildingId = loc.edificio;

    // Si es escalera, cambiar de piso y abrir diálogo de pisos
    if (/escalera/i.test(loc.tipo || '') || /escalera/i.test(loc.nombre || '')) {
      this.goToFloor(buildingId, floorNum);
      setTimeout(() => {
        this.floorSelectorComponent?.openDialog();
      }, 500);
      return;
    }

    // Si el usuario está en la Sede y pidió ruta automática, iniciar directamente desde la Sede
    if (loc.autoRoute && this.currentBuilding === 'S') {
      await this.onDestinationSelected(loc.nombre);
      return;
    }

    // 1. Cambiar de piso/edificio si no coincide con el actual
    const currentFloorDef = this.buildingRegistry.getFloor(this.currentBuilding, this.currentFloor);
    const currentFloorNum = currentFloorDef?.number || 1;
    const needsChange = this.currentBuilding !== buildingId || currentFloorNum !== floorNum;

    if (needsChange) {
      this.goToFloor(buildingId, floorNum);
      // Esperar a que termine la carga del modelo y la transición 3D antes de enfocar
      await this.activeFloorTransitionPromise;
    }

    // 2. Resolver malla en BabylonJS
    let targetMeshName = loc.meshName;
    if (!targetMeshName && loc.cuerpo != null) {
      targetMeshName = `cuerpo${loc.cuerpo}`;
    }
    if (!targetMeshName) {
      targetMeshName = loc.nombre;
    }

    // Buscar la malla en la escena (aprovechando el resolver inteligente de getMeshByName)
    const mesh = this.babylonSceneService.getMeshByName(targetMeshName);

    // 3. Enfocar cámara sobre el cuerpo 3D (solo si no se va a iniciar ruta inmediata)
    if (!loc.autoRoute) {
      if (mesh) {
        this.focusOnMeshIfNeeded(mesh.name);
      } else if (loc.coordenadas) {
        const targetVec = new BABYLON.Vector3(loc.coordenadas.x, loc.coordenadas.y, loc.coordenadas.z);
        this.animateCameraFocus(targetVec, 15);
      }
    }

    // 4. Establecer información y abrir el panel de detalle de locación
    const cuerpoStr = loc.cuerpo != null ? `Cuerpo ${loc.cuerpo}, ` : '';
    const descText = loc.desc || `${loc.tipo || 'Espacio académico'} — ${cuerpoStr}Edificio ${buildingId}, Piso ${floorNum}.`;

    this.selectedLocationInfo = {
      nombre: loc.nombre,
      desc: descText,
      edificio: buildingId,
      piso: `Piso ${floorNum}`,
      cuerpo: loc.cuerpo ?? undefined,
      tipo: loc.tipo || 'Espacio académico',
      isStair: false,
    };
    this.isDetailPanelOpen = true;
    this.cd.detectChanges();

    // 5. Si se pidió cálculo inmediato de ruta (botón directo de navegación)
    if (loc.autoRoute) {
      this.onDestinationSelected(loc.nombre);
    }
  }

  @HostListener('window:keydown.escape')
  onEscapeKey(): void {
    if (this.pendingBuildingPrompt) {
      this.closeBuildingPrompt();
    }
  }

  @HostListener('window:keydown', ['$event'])
  onWindowKeyDown(event: KeyboardEvent): void {
    if (event.key === 'F12' || event.code === 'F12' || event.keyCode === 123) {
      this.f12CoordsVisible = !this.f12CoordsVisible;
      this.babylonSceneService.logCurrentCoordinates('F12 Tecla');
      this.cd.detectChanges();
    }
  }

  public toggleF12Coords(): void {
    this.f12CoordsVisible = !this.f12CoordsVisible;
    if (this.f12CoordsVisible) {
      this.babylonSceneService.logCurrentCoordinates('Panel F12');
    }
    this.cd.detectChanges();
  }

  public copyCurrentCoords(): void {
    if (this.babylonSceneService.lastHoveredCoords) {
      const pt = this.babylonSceneService.lastHoveredCoords;
      const jsonStr = `{\n  "X": ${Number(pt.x.toFixed(2))},\n  "Y": ${Number(pt.y.toFixed(2))},\n  "Z": ${Number(pt.z.toFixed(2))}\n}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(jsonStr).then(() => {
          this.lastCopiedText = '¡Copiado!';
          this.cd.detectChanges();
          setTimeout(() => {
            this.lastCopiedText = '';
            this.cd.detectChanges();
          }, 2000);
        }).catch(() => {
          prompt('Coordenadas 3D para Firestore:', jsonStr);
        });
      } else {
        prompt('Coordenadas 3D para Firestore:', jsonStr);
      }
    }
  }

  public getBuildingInfo(building: BuildingId): BuildingPromptData {
    const bld = this.buildingRegistry.getBuilding(building);
    const floorsCount = bld ? `${bld.floors.length} pisos disponibles` : 'Pisos disponibles';
    const icons: Record<string, string> = { A: '🏛️', B: '🏢', C: '🏬', D: '🏗️', E: '🏫' };
    return {
      buildingId: building,
      buildingName: bld?.name || `Edificio ${building}`,
      icon: icons[building] || '🏢',
      description: `Acceso a dependencias del ${bld?.name || `Edificio ${building}`}.`,
      floorsCount
    };
  }

  public openBuildingPrompt(building: BuildingId): void {
    this.pendingBuildingPrompt = this.getBuildingInfo(building);
    this.babylonSceneService.highlightBuildingInSede(building);
    this.closeDetailPanel();
    this.cd.detectChanges();
  }

  public confirmEnterBuilding(): void {
    if (!this.pendingBuildingPrompt) return;
    const building = this.pendingBuildingPrompt.buildingId;
    this.closeBuildingPrompt(false);
    this.goToFloor(building, 1);
  }

  public closeBuildingPrompt(restoreCamera = true): void {
    if (!this.pendingBuildingPrompt) return;
    this.pendingBuildingPrompt = null;
    this.babylonSceneService.highlightBuildingInSede(null, restoreCamera);
    this.cd.detectChanges();
  }

  public selectBuilding(building: BuildingId): void {
    this.closeBuildingPrompt(false);
    this.floorDialogVisible = false;
    if (building === 'S') {
      this.goToSede();
    } else {
      this.goToFloor(building, 1);
    }
  }

  private handleBuildingAMarkerClick(): void {
    this.goToBuildingSameFloor('A');
  }

  public getBuildingATransitionMarkerState(): { label: string; position: { x: number; y: number; z: number } } | null {
    if (this.currentBuilding !== 'B') {
      return null;
    }

    if (this.currentFloor === this.buildingBThirdFloorModel) {
      return {
        label: 'Ir al Edificio A - Piso 3',
        position: { x: -0.49, y: 0.01, z: -11.40 }
      };
    }

    if (this.currentFloor === this.buildingBFirstFloorModel) {
      return {
        label: 'Ir al mapa principal',
        position: { x: 12.18, y: 0.01, z: -0.23 }
      };
    }

    return null;
  }

  changeFloor(floor: string): void {
    this.currentFloor = floor;
    this.mapNavService.setFloor(floor);
  }

  private init3dScene(): void {
    this.dispose3d();

    const canvasContainer = this.renderCanvasContainer?.nativeElement;
    if (!canvasContainer) return;

    const canvas = document.createElement('canvas');
    canvas.className = 'babylon-canvas';
    canvas.style.width = '100%';
    canvas.style.height = '100%';

    // Evitar que la rueda del ratón haga scroll en la página, y usarla para hacer zoom real (orthoSize)
    canvas.addEventListener('wheel', (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaY < 0) {
        this.onZoomIn();
      } else if (e.deltaY > 0) {
        this.onZoomOut();
      }
    }, { passive: false });

    canvasContainer.innerHTML = '';
    canvasContainer.appendChild(canvas);

    this.engine = new BABYLON.Engine(canvas, true);
    this.scene = new BABYLON.Scene(this.engine);
    this.scene.clearColor = new BABYLON.Color4(0.08, 0.08, 0.1, 1);

    // Resetear orthoSize al inicializar escena
    this.orthoSize = this.defaultOrthoSize;

    const isSede = this.isSedeModel(this.currentFloor) || this.currentBuilding === 'S';

    const initialAlpha = (isSede || this.isTopDownView) ? -Math.PI / 2 : -Math.PI / 3;
    const initialBeta = isSede ? 1.25 : (this.isTopDownView ? 0.12 : Math.PI / 5);
    // iniciar más alejado cuando se carga la sede para ver el modelo completo
    const initialRadius = isSede ? 160 : ((this.isTopDownView ? 30 : 28) * 0.7);

    this.camera = new BABYLON.ArcRotateCamera('camera', initialAlpha, initialBeta, initialRadius, BABYLON.Vector3.Zero(), this.scene);
    this.camera.mode = BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.minZ = -1000;
    this.camera.maxZ = 1000;
    this.camera.attachControl(canvas, false, false);
    this.camera.wheelDeltaPercentage = 0.01;
    // permitir acercarse más (valor mínimo reducido) para respetar el zoom inicial
    this.camera.lowerRadiusLimit = 2;
    this.camera.upperRadiusLimit = isSede ? 300 : 150;
    this.camera.panningSensibility = 25;
    this.camera.checkCollisions = true;
    this.camera.collisionRadius = new BABYLON.Vector3(0.75, 0.75, 0.75);
    this.camera.setTarget(BABYLON.Vector3.Zero());

    if (isSede) {
      this.camera.panningAxis = new BABYLON.Vector3(1, 0, 1);
      // Habilitar rotación del modelo completa (~26° en alpha y ~14° en beta)
      const rotMarginAlpha = 0.45;
      const rotMarginBeta = 0.25;
      this.camera.lowerAlphaLimit = initialAlpha - rotMarginAlpha;
      this.camera.upperAlphaLimit = initialAlpha + rotMarginAlpha;
      this.camera.lowerBetaLimit = Math.max(0.1, initialBeta - rotMarginBeta);
      this.camera.upperBetaLimit = Math.min(Math.PI / 2 - 0.05, initialBeta + rotMarginBeta);
    } else if (this.isTopDownView) {
      this.camera.panningAxis = new BABYLON.Vector3(1, 0, 1);
      this.camera.lowerAlphaLimit = this.camera.upperAlphaLimit = this.camera.alpha;
      this.camera.lowerBetaLimit = this.camera.upperBetaLimit = this.camera.beta;
    } else {
      this.camera.panningAxis = new BABYLON.Vector3(1, 0, 0);
      // límites más estrictos para evitar que la cámara mire por debajo del suelo
      this.camera.lowerBetaLimit = 0.05;
      this.camera.upperBetaLimit = Math.PI / 2 - 0.05;
    }

    // Permitir movimiento horizontal en X solo cuando se haya hecho zoom suficiente (>=30%)
    const fixedCameraY = 0;
    const maxPanX = 5;
    const minPanX = -5;
    const orthoMin = 2; // tamaño ortho más cercano (zoom máximo)
    const orthoMax = 100; // tamaño ortho más lejano (zoom mínimo)
    const topDownMinX = this.topDownPanLimits.minX;
    const topDownMaxX = this.topDownPanLimits.maxX;
    const topDownMinZ = this.topDownPanLimits.minZ;
    const topDownMaxZ = this.topDownPanLimits.maxZ;

    if (this.scene) {
      this.cameraBeforeRenderObserver = this.scene.onBeforeRenderObservable.add(() => {
        const camera = this.camera;
        if (!camera) return;
        try {
          const target = camera.target;
          let modified = false;
          const newTarget = target.clone();

          // Mantener Y fijo siempre
          if (newTarget.y !== fixedCameraY) {
            newTarget.y = fixedCameraY;
            modified = true;
          }

          // Determinar si se permite paneo horizontal según el nivel de zoom
          let allowPan = false;
          if (camera.mode === BABYLON.Camera.ORTHOGRAPHIC_CAMERA) {
            const clamped = Math.min(Math.max(this.orthoSize, orthoMin), orthoMax);
            const zoomPercent = (orthoMax - clamped) / (orthoMax - orthoMin); // 0..1
            allowPan = zoomPercent >= 0.3; // permitir paneo a partir de 30% de zoom
          } else {
            const lower = camera.lowerRadiusLimit ?? 1;
            const upper = camera.upperRadiusLimit ?? 100;
            const clampedRad = Math.min(Math.max(camera.radius, lower), upper);
            const zoomPercent = (upper - clampedRad) / Math.max(upper - lower, 1);
            allowPan = zoomPercent >= 0.3;
          }

          if (isSede) {
            const sedeMinX = -80;
            const sedeMaxX = 80;
            const sedeMinZ = -80;
            const sedeMaxZ = 80;
            if (newTarget.x > sedeMaxX) {
              newTarget.x = sedeMaxX;
              modified = true;
            } else if (newTarget.x < sedeMinX) {
              newTarget.x = sedeMinX;
              modified = true;
            }
            if (newTarget.z > sedeMaxZ) {
              newTarget.z = sedeMaxZ;
              modified = true;
            } else if (newTarget.z < sedeMinZ) {
              newTarget.z = sedeMinZ;
              modified = true;
            }
          } else if (this.isTopDownView) {
            if (newTarget.x > topDownMaxX) {
              newTarget.x = topDownMaxX;
              modified = true;
            } else if (newTarget.x < topDownMinX) {
              newTarget.x = topDownMinX;
              modified = true;
            }
            if (newTarget.z > topDownMaxZ) {
              newTarget.z = topDownMaxZ;
              modified = true;
            } else if (newTarget.z < topDownMinZ) {
              newTarget.z = topDownMinZ;
              modified = true;
            }
          } else {
            if (!allowPan) {
              // si no está permitido paneo, centrar X en 0
              if (newTarget.x !== 0) {
                newTarget.x = 0;
                modified = true;
              }
            } else {
              // limitar paneo horizontal dentro de rangos
              if (newTarget.x > maxPanX) {
                newTarget.x = maxPanX;
                modified = true;
              } else if (newTarget.x < minPanX) {
                newTarget.x = minPanX;
                modified = true;
              }
            }
          }

          if (modified) {
            camera.setTarget(newTarget);
          }

          // Evitar que la cámara cruce por debajo del eje de suelo al rotar.
          // Calculamos la altura Y de la cámara a partir del target, radius y beta
          try {
            const minCameraY = 1.5; // distancia mínima segura sobre el suelo (ajustada)
            const camTarget = camera.target;
            const camRadius = camera.radius || 1;
            const camBeta = camera.beta || 0.001;
            const camY = camTarget.y + camRadius * Math.cos(camBeta);

            if (camY < minCameraY) {
              // calcular beta máximo que mantiene camY >= minCameraY
              const ratio = (minCameraY - camTarget.y) / Math.max(0.0001, camRadius);
              const clampedRatio = Math.min(1, Math.max(-1, ratio));
              const allowedBeta = Math.acos(clampedRatio);
              // dejar un pequeño margen para evitar oscilaciones
              const safeAllowedBeta = Math.max(0.05, allowedBeta - 0.03);
              // limitar beta para que la cámara no mire tan bajo
              camera.upperBetaLimit = Math.min(camera.upperBetaLimit ?? Math.PI / 2 - 0.001, safeAllowedBeta);
              const lowerB = camera.lowerBetaLimit ?? 0.01;
              camera.beta = Math.min(Math.max(camera.beta, lowerB), camera.upperBetaLimit);

              // si tras limitar beta la cámara aún queda por debajo, ajustar radius como último recurso
              const camYAfter = camTarget.y + (camera.radius || camRadius) * Math.cos(camera.beta || camBeta);
              if (camYAfter < minCameraY) {
                const neededRadius = Math.abs((minCameraY - camTarget.y) / Math.max(0.0001, Math.cos(camera.beta || camBeta)));
                camera.radius = Math.max(camera.radius || camRadius, neededRadius, this.camera?.lowerRadiusLimit ?? 1);
              }
            }
          } catch (err) {
            // ignore
          }
        } catch (e) {
          // ignore
        }
      });
    }

    const light = new BABYLON.HemisphericLight('light', new BABYLON.Vector3(0, 1, 0), this.scene);
    light.intensity = 0.45;
    light.diffuse = new BABYLON.Color3(0.65, 0.65, 0.7);
    light.groundColor = new BABYLON.Color3(0.06, 0.06, 0.07);

    const directionalLight = new BABYLON.DirectionalLight('dirLight', new BABYLON.Vector3(-0.5, -1, -0.5), this.scene);
    directionalLight.position = new BABYLON.Vector3(8, 10, 8);
    directionalLight.intensity = 0.8;
    directionalLight.diffuse = new BABYLON.Color3(0.85, 0.85, 0.85);
    directionalLight.specular = new BABYLON.Color3(0.03, 0.03, 0.03);
    directionalLight.shadowEnabled = false;

    this.scene.ambientColor = new BABYLON.Color3(0.01, 0.01, 0.01);
    this.scene.environmentIntensity = 0.04;
    this.scene.imageProcessingConfiguration.contrast = 1.3;
    this.scene.imageProcessingConfiguration.exposure = 0.55;
    this.scene.imageProcessingConfiguration.toneMappingEnabled = false;

    this.createGround();
    this.updateOrthoCamera();
    this.updateZoomButtons();
    this.load3dModel(canvas);

    this.renderLoopFn = () => {
      if (this.scene && this.camera) {
        this.scene.render();
        this.updateBuildingBMarkerPosition(canvas);
      }
    };

    this.engine.runRenderLoop(this.renderLoopFn);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('click', this.onDocumentClick, true);
  }

  private onResize = (): void => {
    if (this.engine) {
      this.engine.resize();
      this.updateOrthoCamera();
    }
  };

  private dispose3d(): void {
    if (this.engine) {
      window.removeEventListener('resize', this.onResize);
      document.removeEventListener('click', this.onDocumentClick, true);
      // remove scene observer if any
      if (this.scene && this.cameraBeforeRenderObserver) {
        try { this.scene.onBeforeRenderObservable.remove(this.cameraBeforeRenderObserver); } catch {}
        this.cameraBeforeRenderObserver = null;
      }
      this.engine.stopRenderLoop();
      this.engine.dispose();
      this.engine = null;
      this.scene = null;
    } else {
      document.removeEventListener('click', this.onDocumentClick, true);
    }
    if (this.renderCanvasContainer?.nativeElement) {
      this.renderCanvasContainer.nativeElement.innerHTML = '';
    }
  }

  private updateOrthoCamera(): void {
    if (!this.camera || !this.engine || this.camera.mode !== BABYLON.Camera.ORTHOGRAPHIC_CAMERA) return;
    const width = this.engine.getRenderWidth();
    const height = this.engine.getRenderHeight();
    const aspect = width / Math.max(height, 1);
    const scale = this.orthoSize;
    this.camera.orthoTop = scale;
    this.camera.orthoBottom = -scale;
    this.camera.orthoRight = scale * aspect;
    this.camera.orthoLeft = -scale * aspect;
  }

  private async load3dModel(canvas: HTMLCanvasElement): Promise<void> {
    if (!this.scene) return;

    const modelName = this.currentFloor;
    const isSede = this.isSedeModel(modelName);
    const matchedBld = !isSede
      ? this.buildingRegistry.getAllBuildings().find(b =>
          b.id !== 'S' && b.floors.some(f => f.modelFile.toLowerCase() === modelName.toLowerCase())
        )
      : undefined;
    const matchedFloor = matchedBld?.floors.find(f => f.modelFile.toLowerCase() === modelName.toLowerCase());

    const isBuildingB = matchedBld?.id === 'B' || [this.buildingBFirstFloorModel, this.buildingBSecondFloorModel, this.buildingBThirdFloorModel].includes(modelName);
    const isBuildingC = matchedBld?.id === 'C' || modelName.includes('Edificio C');
    const isBuildingD = matchedBld?.id === 'D' || modelName.includes('Edificio D');
    const isBuildingE = matchedBld?.id === 'E' || modelName.includes('Edificio E');
    const isBuildingF = matchedBld?.id === 'F' || modelName.includes('Edificio F') || modelName.includes('Edificio_F');
    const isBuildingG = matchedBld?.id === 'G' || modelName.includes('Edificio G');

    const modelRoot = isSede
      ? '/assets/3d-models/sede/'
      : matchedFloor?.modelDir || '/assets/3d-models/Edificio A/';

    // Actualizar el edificio actual
    this.currentBuilding = isSede ? 'S' : (matchedBld?.id || 'A');

    try {
      const result = await BABYLON.SceneLoader.ImportMeshAsync(
        '',
        encodeURI(modelRoot),
        encodeURI(modelName),
        this.scene
      );

      const meshes = result.meshes;
      if (meshes.length === 0) return;

      const allNodes = new BABYLON.TransformNode('modelRoot', this.scene);
      // guardar referencia para centrar la cámara mientras el modelo rote
      this.modelRoot = allNodes;
      // Rotar el objeto para que el lado derecho quede al frente (90° en Y para modelos Y-up)
      const isYUp = isSede || isBuildingC || isBuildingD || isBuildingE || isBuildingF || isBuildingG ||
        ['H', 'J', 'K', 'L', 'M'].includes(this.currentBuilding);
      allNodes.rotation = isYUp ? new BABYLON.Vector3(0, -Math.PI / 2, 0) : new BABYLON.Vector3(-Math.PI / 2, Math.PI, 0);

      meshes.forEach((mesh, index) => {
        mesh.isVisible = true;
        mesh.parent = allNodes;
        if (!mesh.material) {
          const defaultMat = new BABYLON.StandardMaterial(`mat_${index}`, this.scene!);
          defaultMat.diffuseColor = new BABYLON.Color3(0.9, 0.9, 0.9);
          mesh.material = defaultMat;
        }
      });

      this.scene.render();

      const bounds = allNodes.getHierarchyBoundingVectors(true);
      const size = BABYLON.Vector3.Distance(bounds.min, bounds.max);
      const targetSize = isSede ? 210 : 25;

      if (size > 0) {
        const scale = targetSize / size;
        allNodes.scaling = new BABYLON.Vector3(scale, scale, scale);
        this.scene.render();

        const scaledBounds = allNodes.getHierarchyBoundingVectors(true);
        const centerX = (scaledBounds.min.x + scaledBounds.max.x) / 2;
        const centerZ = (scaledBounds.min.z + scaledBounds.max.z) / 2;
        allNodes.position.x = -centerX;
        allNodes.position.y = -scaledBounds.min.y;
        allNodes.position.z = -centerZ;

        if (this.camera) {
          this.camera.setTarget(allNodes.position.clone());
          // Actualizar la vista ortográfica después de posicionar el modelo
          this.updateOrthoCamera();
        }
      }

      this.scene.render();

      // Asegurar colisiones entre cámara/texto y los cuerpos visibles
      meshes.forEach((mesh) => {
        if (mesh instanceof BABYLON.AbstractMesh) {
          mesh.checkCollisions = true;
          mesh.isPickable = true;

          const material: any = mesh.material;
          if (material) {
            material.emissiveColor = new BABYLON.Color3(0, 0, 0);
            if ('specularColor' in material) {
              material.specularColor = new BABYLON.Color3(0.03, 0.03, 0.03);
            }
            if ('ambientColor' in material) {
              material.ambientColor = new BABYLON.Color3(0.04, 0.04, 0.04);
            }
            if ('metallic' in material) {
              material.metallic = 0;
            }
            if ('roughness' in material) {
              material.roughness = Math.min(1, Math.max(material.roughness ?? 1, 0.85));
            }
            if ('specularPower' in material) {
              material.specularPower = 8;
            }
          }
        }
      });

      // ── Nombres de los cuerpos en consola ─────────────────
      console.log('==== NOMBRES DE CUERPOS ====');
      //meshes.forEach((mesh) => console.log('CUERPO:', mesh.name));




      // ── Click — detectar clic en cuerpo o suelo y imprimir coordenadas ──
      canvas.addEventListener('click', (evt) => {
        if (!this.scene) return;

        const rect = canvas.getBoundingClientRect();
        const pickX = evt.clientX - rect.left;
        const pickY = evt.clientY - rect.top;

        const hits = this.scene.multiPick(pickX, pickY);
        let pickResult: any = null;

        if (hits && hits.length > 0) {
          const objectHit = hits.find(hit => hit.hit && hit.pickedMesh && !this.boundaryNameRegExp.test(hit.pickedMesh.name || ''));
          const fallbackHit = hits.find(hit => hit.hit && hit.pickedMesh);
          pickResult = objectHit || fallbackHit;
        }

        if (pickResult?.hit) {
          const meshName = pickResult.pickedMesh ? pickResult.pickedMesh.name || 'cuerpo' : 'suelo';
          console.log('MESH CLICKEADO:', meshName);
          if (pickResult.pickedPoint) {
            const cMatch2 = meshName.match(/cuerpo\s*(\d+)/i)
              || meshName.match(/^[a-z]_p\d+_grupo_?(\d+)/i)
              || meshName.match(/^grupo_?(\d+)/i);
            const mMatch2 = meshName.match(/^mesh(\d+)/i);
            const rMatch2 = meshName.match(/^([cde])(\d+)/i);
            const cLabel2 = cMatch2 ? `Cuerpo ${cMatch2[1]}` : (mMatch2 ? `Cuerpo ${mMatch2[1]}` : '');
            const salaLabel2 = rMatch2 ? `Sala ${rMatch2[0].toUpperCase()}` : '';
            console.log('Mesh seleccionado:', meshName, '| Cuerpo:', cLabel2 || 'Sin cuerpo asignado', '| Sala:', salaLabel2 || 'N/A', '| Coordenadas:', pickResult.pickedPoint);
            const cPart = cLabel2 ? ` | %c${cLabel2}%c` : '';
            const sPart = salaLabel2 ? ` | %c${salaLabel2}%c` : '';
            console.log(
              `%c📍 COORDENADAS 3D [F12] %c Mesh: %c${meshName}%c${cPart}${sPart} | X: ${pickResult.pickedPoint.x.toFixed(2)}, Y: ${pickResult.pickedPoint.y.toFixed(2)}, Z: ${pickResult.pickedPoint.z.toFixed(2)} (Edificio: ${this.currentBuilding})`,
              'background: #111; color: #00ffaa; font-weight: bold; padding: 3px 8px; border-radius: 4px;',
              'color: #aaa;',
              'color: #ffaa00; font-weight: bold;',
              'color: #aaa;',
              ...(cLabel2 ? ['color: #00ccff; font-weight: bold; font-size: 13px;', 'color: #aaa;'] : []),
              ...(salaLabel2 ? ['color: #68d391; font-weight: bold; font-size: 13px;', 'color: #aaa;'] : []),
              'color: #ffffff; font-weight: bold;'
            );
          }
          const normalizedMeshName = (meshName || '').replace(/\s+/g, '').toLowerCase();
          const isFloorTrigger = pickResult.pickedMesh && this.isFloorSelectionTrigger(pickResult.pickedMesh.name);
          const isGroundMesh = pickResult.pickedMesh && pickResult.pickedMesh.name === 'ground';
          const isSedeMesh = isSede || this.currentBuilding === 'S' || normalizedMeshName.includes('untitled') || normalizedMeshName.includes('fixed') || normalizedMeshName.includes('sede');

          if (isSedeMesh && !isGroundMesh) {
            this.closeFloorDialog();
            this.closeDetailPanel();
            if (this.infoBox) this.infoBox.style.display = 'none';
            return;
          }
          console.log('CLICK HANDLER 2 -> meshName:', meshName, '| normalizedMeshName:', normalizedMeshName, '| isFloorTrigger:', isFloorTrigger, '| floorSelectorComponent existe:', !!this.floorSelectorComponent);

          // Si se hace click en la escalera secundaria del primer piso (cuerpo21),
          // abrir el selector de piso y evitar que se muestre el panel lateral izquierdo.
          if ((this.currentFloor === this.firstFloorModel || this.currentFloor === this.buildingBFirstFloorModel)
              && normalizedMeshName === 'cuerpo21') {
            this.floorSelectorComponent?.openDialog();
            this.closeDetailPanel();
            if (this.infoBox) this.infoBox.style.display = 'none';
            return; // prevenir lógica adicional que abriría el panel
          }

          // Cuerpo14 también abre el selector de piso, igual que cuerpo21.
          if ((this.currentFloor === this.firstFloorModel || this.currentFloor === this.buildingBFirstFloorModel)
              && normalizedMeshName.includes('cuerpo14')) {
            this.floorSelectorComponent?.openDialog();
            this.closeDetailPanel();
            if (this.infoBox) this.infoBox.style.display = 'none';
            return;
          }

          if (this.currentBuilding === 'B'
              && this.currentFloor === this.buildingBSecondFloorModel
              && normalizedMeshName === 'cuerpo9') {
            this.floorSelectorComponent?.openDialog();
            this.closeDetailPanel();
            if (this.infoBox) this.infoBox.style.display = 'none';
            return;
          }

          if ((this.currentFloor === this.thirdFloorModel || this.currentFloor === this.buildingBThirdFloorModel)
              && ['cuerpo48', 'cuerpo47', 'cuerpo27'].includes(normalizedMeshName)) {
            this.closeFloorDialog();
            this.closeDetailPanel();
            if (this.infoBox) this.infoBox.style.display = 'none';
            return;
          }

          if (this.currentBuilding === 'B'
              && this.currentFloor === this.buildingBThirdFloorModel
              && ['cuerpo9', 'cuerpo0'].includes(normalizedMeshName)) {
            this.closeFloorDialog();
            this.closeDetailPanel();
            if (this.infoBox) this.infoBox.style.display = 'none';
            return;
          }

          const excludedFirstFloorDetailBodies = ['cuerpo14', 'cuerpo21', 'cuerpo19', 'cuerpo25', 'cuerpo43', 'cuerpo44', 'cuerpo45'];
          const excludedBuildingBFirstFloorSurfaceBodies = ['cuerpo98', 'cuerpo75', 'cuerpo69', 'cuerpo72', 'cuerpo74', 'cuerpo73'];
          const excludedSecondFloorDetailBodies = ['cuerpo23', 'cuerpo8', 'cuerpo25', 'cuerpo30', 'cuerpo31', 'cuerpo32', 'cuerpo40', 'cuerpo41'];
          const excludedBuildingBFirstFloorDetailBodies = ['cuerpo0', 'cuerpo97'];
          const excludedBuildingBSecondFloorDetailBodies = ['cuerpo0'];
          const excludedBuildingBThirdFloorDetailBodies = ['cuerpo0'];
          const isFirstFloorBodyDetailTrigger = (this.currentFloor === this.firstFloorModel || this.currentFloor === this.buildingBFirstFloorModel || this.currentFloor === this.buildingCFirstFloorModel)
            && /^cuerpo/i.test(normalizedMeshName)
            && !excludedFirstFloorDetailBodies.includes(normalizedMeshName)
            && !(this.currentFloor === this.buildingBFirstFloorModel && (
              excludedBuildingBFirstFloorDetailBodies.includes(normalizedMeshName)
              || excludedBuildingBFirstFloorSurfaceBodies.includes(normalizedMeshName)
            ));
          const isSecondFloorBodyDetailTrigger = (this.currentFloor === this.secondFloorModel || this.currentFloor === this.buildingBSecondFloorModel || this.currentFloor === this.buildingCSecondFloorModel)
            && /^cuerpo/i.test(normalizedMeshName)
            && !excludedSecondFloorDetailBodies.includes(normalizedMeshName)
            && !(this.currentFloor === this.buildingBSecondFloorModel && excludedBuildingBSecondFloorDetailBodies.includes(normalizedMeshName));
          const isThirdFloorBodyDetailTrigger = (this.currentFloor === this.thirdFloorModel || this.currentFloor === this.buildingBThirdFloorModel)
            && /^cuerpo/i.test(normalizedMeshName)
            && !(this.currentFloor === this.buildingBThirdFloorModel && excludedBuildingBThirdFloorDetailBodies.includes(normalizedMeshName));

          if (isFirstFloorBodyDetailTrigger || isSecondFloorBodyDetailTrigger || isThirdFloorBodyDetailTrigger) {
            this.closeFloorDialog();
            this.closeDetailPanel();
            if (this.infoBox) {
              this.infoBox.style.display = 'none';
            }
          } else if (isFloorTrigger) {
            this.floorSelectorComponent?.openDialog();
            this.closeDetailPanel();
            if (this.infoBox) {
              this.infoBox.style.display = 'none';
            }
          } else {
            const isSuppressedLeftPanel =
              (this.currentFloor === this.firstFloorModel || this.currentFloor === this.buildingBFirstFloorModel)
              && (excludedFirstFloorDetailBodies.includes(normalizedMeshName)
                || (this.currentFloor === this.buildingBFirstFloorModel
                  && excludedBuildingBFirstFloorSurfaceBodies.includes(normalizedMeshName)));

            if (isSuppressedLeftPanel) {
              this.closeFloorDialog();
              this.closeDetailPanel();
              if (this.infoBox) {
                this.infoBox.style.display = 'none';
              }
            } else {
              this.closeFloorDialog();

              // ── Mostrar infoBox si hay info para el mesh clicado ──
              if (pickResult.pickedMesh && this.infoBox) {
                const info = this.infoData[pickResult.pickedMesh.name];
                if (info) {
                  this.infoBox.innerHTML = `
                    <p style="font-weight:bold;font-size:14px;margin:0 0 4px">${escapeHtml(info.nombre)}</p>
                    <p style="font-size:12px;color:#555;margin:0">${escapeHtml(info.desc)}</p>
                  `;
                  this.infoBox.style.display = 'block';
                  this.infoBox.style.left = (evt.clientX + 15) + 'px';
                  this.infoBox.style.top  = (evt.clientY + 15) + 'px';
                } else {
                  this.infoBox.style.display = 'none';
                }
              } else if (this.infoBox) {
                this.infoBox.style.display = 'none';
              }
            }
          }

          // --- DEMO: seleccionar punto A y punto B con dos clics para dibujar ruta ---
        }
      });

    } catch (error) {
      console.error('No se pudo cargar el modelo 3D:', error);
    }
  }

  private createGround(): void {
    if (!this.scene) return;

    const farSize = 220;
    const wallHeight = 16;
    const wallDepth = 0.5;

    const ground = BABYLON.MeshBuilder.CreateGround('ground', { width: farSize, height: farSize }, this.scene);
    ground.position.y = 0.01;
    const groundMat = new BABYLON.StandardMaterial('groundMat', this.scene);
    groundMat.diffuseColor = new BABYLON.Color3(0.38, 0.38, 0.38);
    groundMat.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05);
    groundMat.emissiveColor = new BABYLON.Color3(0.02, 0.02, 0.02);
    groundMat.alpha = 1;
    groundMat.backFaceCulling = true;
    ground.material = groundMat;
    ground.checkCollisions = true;
    ground.isPickable = true;

    const wallMat = new BABYLON.StandardMaterial('wallMat', this.scene);
    wallMat.diffuseColor = new BABYLON.Color3(0.12, 0.12, 0.12);
    wallMat.specularColor = new BABYLON.Color3(0, 0, 0);
    wallMat.alpha = 0;
    wallMat.backFaceCulling = false;

    const createWall = (name: string, width: number, height: number): BABYLON.Mesh => {
      const wall = BABYLON.MeshBuilder.CreatePlane(name, { width, height }, this.scene!);
      wall.material = wallMat;
      wall.checkCollisions = true;
      wall.isPickable = true;
      return wall;
    };

    const wallDistance = farSize / 2;
    const northWall = createWall('northWall', farSize, wallHeight);
    northWall.position = new BABYLON.Vector3(0, wallHeight / 2, -wallDistance);

    const southWall = createWall('southWall', farSize, wallHeight);
    southWall.position = new BABYLON.Vector3(0, wallHeight / 2, wallDistance);
    southWall.rotation = new BABYLON.Vector3(0, Math.PI, 0);

    const eastWall = createWall('eastWall', farSize, wallHeight);
    eastWall.position = new BABYLON.Vector3(wallDistance, wallHeight / 2, 0);
    eastWall.rotation = new BABYLON.Vector3(0, Math.PI / 2, 0);

    const westWall = createWall('westWall', farSize, wallHeight);
    westWall.position = new BABYLON.Vector3(-wallDistance, wallHeight / 2, 0);
    westWall.rotation = new BABYLON.Vector3(0, -Math.PI / 2, 0);
  }

  onZoomOut(): void {
    this.babylonSceneService.zoomOut();
    if (this.camera && this.camera.mode === BABYLON.Camera.ORTHOGRAPHIC_CAMERA) {
      this.orthoSize = Math.min(100, this.orthoSize + 3);
      this.updateOrthoCamera();
    } else if (this.camera) {
      this.camera.radius = Math.min(150, this.camera.radius + 3);
    }
  }

  onResetCamera(): void {
    this.babylonSceneService.resetCamera();
    if (this.camera) {
      this.orthoSize = this.defaultOrthoSize;
      this.camera.setTarget(BABYLON.Vector3.Zero());
      this.updateOrthoCamera();
    }
  }

  onBuildingSelected(building: BuildingId): void {
    this.closeBuildingPrompt(false);
    if (building === 'S') {
      this.goToSede();
    } else {
      this.goToFloor(building, 1);
    }
  }

  private setView(mode: '2d' | '3d'): void {
    if (this.viewMode === mode) {
      return;
    }

    if (mode === '3d') {
      if (this.renderCanvasContainer?.nativeElement) {
        this.babylonSceneService.initScene(
          this.renderCanvasContainer.nativeElement,
          (meshName, pickResult) => this.onMeshPicked(meshName, pickResult),
          (markers) => this.onMarkersUpdated(markers)
        );
        this.babylonSceneService.loadModel(this.currentFloor, this.currentBuilding);
      }
    } else {
      this.babylonSceneService.dispose();
    }

    this.viewMode = mode;
  }

  private openFloorDialog(): void {
    this.floorDialogVisible = true;
  }

  private openDetailPanel(title: string, contentHtml: string): void {
    this.isDetailPanelOpen = true;
    this.selectedLocationInfo = {
      nombre: title,
      desc: '',
    };
  }

  private updateZoomButtons(): void {
    // Actualizar estado de botones de zoom si es necesario
  }

  private updateBuildingBMarkerPosition(canvas: HTMLCanvasElement): void {
    // Placeholder para actualizar posición de marcadores en pantalla
  }

  private formatBodyPanelTitle(meshName: string): string {
    const cleaned = meshName.replace(/^cuerpo/i, '').replace(/[_\-]+/g, ' ').trim();
    return cleaned ? `Cuerpo ${cleaned}` : 'Cuerpo';
  }

  closeDetailPanel(): void {
    this.updateUi(() => {
      this.isDetailPanelOpen = false;
      this.selectedLocationInfo = null;
    });
  }

  ngOnDestroy(): void {
    if (this.unsubCoords) {
      this.unsubCoords();
      this.unsubCoords = undefined;
    }
    if (this.unsubCameraAngle) {
      this.unsubCameraAngle();
      this.unsubCameraAngle = undefined;
    }
    this.closeBuildingPrompt();
    this.subscriptions.unsubscribe();
    this.babylonSceneService.dispose();
  }
}
