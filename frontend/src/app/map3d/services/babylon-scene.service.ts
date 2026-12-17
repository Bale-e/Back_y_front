import { Injectable, NgZone, OnDestroy } from '@angular/core';
import * as BABYLON from 'babylonjs';
import 'babylonjs-loaders';
import { dibujarFlechaGuia } from './guide-arrow.service';
import { InacapitoGuideService } from './inacapito-guide.service';
import { BuildingId } from '../../core/models/navegacion.model';
import { BuildingRegistryService } from '../../core/services/building-registry.service';

export interface ScreenMarker {
  id: string;
  label: string;
  x: number;
  y: number;
  visible: boolean;
  type: string;
  data?: any;
}

@Injectable({
  providedIn: 'root'
})
export class BabylonSceneService implements OnDestroy {
  private engine: BABYLON.Engine | null = null;
  private scene: BABYLON.Scene | null = null;
  private camera: BABYLON.ArcRotateCamera | null = null;
  private modelRoot: BABYLON.TransformNode | null = null;
  private destinationMarker: BABYLON.TransformNode | BABYLON.Mesh | null = null;
  private guideArrowMeshes: BABYLON.AbstractMesh[] = [];
  private portalMeshes: BABYLON.AbstractMesh[] = [];
  private portalAnimObserver: BABYLON.Observer<BABYLON.Scene> | null = null;
  private currentRouteAnimId = 0;

  private currentBuilding: BuildingId = 'S';
  private currentFloorModel = 'Instituto3D-color.obj';

  private onMarkersUpdatedCb?: (markers: ScreenMarker[]) => void;

  // Propiedades para rotación continua de presentación y zoom sutil
  private isAutoRotateEnabled = true;
  private isUserInteracting = false;
  private idleTimer: any = null;
  private baseRadius = 210;
  private zoomTime = 0;
    // Detección de "tap" (toque corto o clic sin arrastrar) y de gestos multitáctiles
  private tapStart: { x: number; y: number; time: number } | null = null;
  private activePointerIds = new Set<number>();
  private readonly tapMaxMovePx = 10;
  private readonly tapMaxDurationMs = 500;
    // Gestos de mapa con dos dedos: giro (twist) y desplazamiento
  private touchPoints = new Map<number, { x: number; y: number }>();
  private lastTwistAngle: number | null = null;
  private twistAccum = 0;
  private twistActive = false;
  private readonly twistActivationRad = 0.1; // ~6°: evita girar sin querer mientras haces zoom o desplazas
  private readonly twistDirection = 1;       // si sientes el giro al revés, cámbialo a -1
  private readonly panSensibilityFactor = 6000; // más bajo = el mapa se desplaza más rápido
  private panBounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;
  private panBoundsRoot: BABYLON.TransformNode | null = null;

  // Zoom in y enfoque de edificios en la Sede + control unificado de animaciones de cámara
  private cameraAnimId = 0;
  private activeTransitionId = 0;
  private isCameraTransitioning = false;
  private currentFocusedBuilding: BuildingId | null = null;
  private readonly defaultSedeTarget = new BABYLON.Vector3(0, 0, 0);
  private readonly defaultSedeRadius = 210;
  private readonly buildingFocusRadius = 140;
  private readonly buildingFocusMinRadius = 45;
  private readonly buildingFocusMaxRadius = 150;

  // Iluminación y destacado de grupos en el modelo Sede
  private highlightLayer: BABYLON.HighlightLayer | null = null;
  private highlightedBuildingMeshes: BABYLON.AbstractMesh[] = [];
  private highlightPulseObserver: BABYLON.Observer<BABYLON.Scene> | null = null;

  // Entorno urbano y cartográfico 3D (estilo tótem interactivo Parque Arauco)
  private urbanContextRoot: BABYLON.TransformNode | null = null;
  private cartoGround: BABYLON.Mesh | null = null;
  private cartoTexture: BABYLON.DynamicTexture | null = null;

  // Seguimiento de coordenadas para depuración F12
  public lastHoveredCoords: BABYLON.Vector3 | null = null;
  public lastHoveredMeshName = '';
  public lastHoveredCuerpo = '';
  public lastHoveredSala = '';
  private onCoordinatesUpdatedCb?: (data: { coords: BABYLON.Vector3 | null; meshName: string; cuerpo: string; sala: string; building: BuildingId; floor: string }) => void;
  private f12KeyHandler: ((evt: KeyboardEvent) => void) | null = null;

  constructor(
    private ngZone: NgZone,
    private buildingRegistry: BuildingRegistryService,
    private inacapitoGuide: InacapitoGuideService
  ) {}

  public initScene(
    canvasContainer: HTMLDivElement,
    onMeshClicked?: (meshName: string, pickInfo: BABYLON.PickingInfo) => void,
    onMarkersUpdated?: (markers: ScreenMarker[]) => void
  ): void {
    this.dispose();
    this.onMarkersUpdatedCb = onMarkersUpdated;

    const canvas = document.createElement('canvas');
    canvas.className = 'babylon-canvas';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.outline = 'none';
    canvas.style.touchAction = 'none';
    canvasContainer.replaceChildren(canvas);

    // preserveDrawingBuffer en false (antes true): obliga a la GPU a conservar
    // cada cuadro y solo sirve para capturar el canvas, cosa que la app no hace.
    // stencil se mantiene: lo necesita el HighlightLayer del resaltado de edificios.
    this.engine = new BABYLON.Engine(canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true
    });

    this.scene = new BABYLON.Scene(this.engine);
    this.scene.clearColor = new BABYLON.Color4(0.55, 0.62, 0.70, 1); // Cielo diurno templado que no cansa la vista ni quema los blancos

    this.setupCamera(canvas);
    (window as any).__cam = this.camera; // TEMPORAL, solo para calibrar — borrar después
    this.setupLights();
    this.setupSkybox();
    this.setupUrbanContext();
    this.inacapitoGuide.preloadModel(this.scene);

        // Al presionar solo se registra la interacción y se capturan las coordenadas (F12).
    // La selección de mallas y edificios se resuelve al SOLTAR (tap): ver handleCanvasTap().
    this.scene.onPointerDown = (evt, pickResult) => {
      if (evt.button === 0) {
        const validPick = (pickResult?.hit && pickResult.pickedMesh && pickResult.pickedMesh.name !== 'skyBox')
          ? pickResult
          : this.scene?.pick(this.scene.pointerX, this.scene.pointerY, (m) => m.isVisible && m.name !== 'skyBox');
        this.processCoordinatePick(validPick, this.scene?.pointerX, this.scene?.pointerY, true);
      }
      this.registerUserInteraction();
    };

    // Tap = un solo dedo/botón, sin arrastrar y corto. Un segundo dedo (pellizco) lo invalida.
    this.activePointerIds.clear();
    this.tapStart = null;

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') this.activePointerIds.clear();
      this.activePointerIds.add(e.pointerId);
      if (this.activePointerIds.size === 1 && e.button === 0) {
        this.tapStart = { x: e.clientX, y: e.clientY, time: performance.now() };
      } else {
        this.tapStart = null;
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (this.tapStart && Math.hypot(e.clientX - this.tapStart.x, e.clientY - this.tapStart.y) > this.tapMaxMovePx) {
        this.tapStart = null;
      }
    });

    const finishPointer = (e: PointerEvent, cancelled: boolean) => {
      const start = this.tapStart;
      this.activePointerIds.delete(e.pointerId);
      if (this.activePointerIds.size > 0) return;
      this.tapStart = null;
      if (!start || cancelled) return;
      if (performance.now() - start.time > this.tapMaxDurationMs) return;
      const rect = canvas.getBoundingClientRect();
      this.handleCanvasTap(e.clientX - rect.left, e.clientY - rect.top, onMeshClicked);
    };
    canvas.addEventListener('pointerup', (e) => finishPointer(e, false));
    canvas.addEventListener('pointercancel', (e) => finishPointer(e, true));

    this.scene.onPointerMove = (_evt, pickResult) => {
      this.processCoordinatePick(pickResult, this.scene?.pointerX, this.scene?.pointerY, false);

      const isSede = this.currentBuilding === 'S' || this.isSedeModelName(this.currentFloorModel, this.currentBuilding);
      if (isSede && canvas) {
        if (pickResult.hit && pickResult.pickedMesh && this.identifyBuildingFromMesh(pickResult.pickedMesh.name, pickResult.pickedMesh)) {
          canvas.style.cursor = 'pointer';
        } else {
          canvas.style.cursor = 'default';
        }
      } else if (canvas && canvas.style.cursor === 'pointer') {
        canvas.style.cursor = 'default';
      }
    };

    // Evento F12 global de teclado: cuando el usuario presiona F12 imprime coordenadas completas de inmediato
    this.f12KeyHandler = (evt: KeyboardEvent) => {
      if (evt.key === 'F12' || evt.code === 'F12' || evt.keyCode === 123) {
        this.logCurrentCoordinates('F12 Tecla');
      }
    };
    window.addEventListener('keydown', this.f12KeyHandler);

    this.ngZone.runOutsideAngular(() => {
        this.engine?.runRenderLoop(() => {
        this.followInacapitoInRenderLoop();
        this.clampCameraAboveGround();
        this.updatePanSensibility();
        this.clampCameraTargetToModel();
        this.scene?.render();
        this.updateScreenMarkers();
        this.handleAutoRotation();
      });
    });

    const resizeHandler = () => this.engine?.resize();
    window.addEventListener('resize', resizeHandler);
  }

  private setupCamera(canvas: HTMLCanvasElement): void {
    if (!this.scene) return;
    const isSede = this.currentBuilding === 'S' || this.isSedeModelName(this.currentFloorModel, this.currentBuilding);
    const bldDef = this.buildingRegistry.getBuilding(this.currentBuilding);
    const initialRadius = isSede ? 210 : (bldDef?.cameraRadius ?? (this.currentBuilding === 'B' ? 36.4 : 28));
    this.camera = new BABYLON.ArcRotateCamera(
      'camera1',
      isSede ? -Math.PI / 2 : (bldDef?.cameraBaseAlpha ?? (Math.PI / 4)),
      isSede ? 1.18 : Math.PI / 3,
      initialRadius,
      new BABYLON.Vector3(0, 0, 0),
      this.scene
    );
    this.camera.lowerRadiusLimit = 2;
    this.camera.upperRadiusLimit = 420;
    this.applyCameraLimits();
    this.baseRadius = initialRadius;
    this.camera.attachControl(canvas, true);
        // Zoom con dos dedos. Por defecto Babylon lo calcula con la distancia al cuadrado entre los dedos
    // y casi no se nota con radios grandes como el de la Sede (210). El modo "natural" es proporcional
    // a la separación de los dedos, y funciona igual en la Sede que dentro de un edificio.
        const pointersInput: any = this.camera.inputs.attached['pointers'];
    if (pointersInput) {
      pointersInput.useNaturalPinchZoom = true;
      // Dos dedos: zoom + desplazamiento al mismo tiempo (la sensibilidad se ajusta en updatePanSensibility)
      pointersInput.multiTouchPanning = true;
      pointersInput.multiTouchPanAndZoom = true;
    }
    // Desplazamiento "de mapa": se mueve sobre el suelo (adelante/atrás/lados respecto a hacia dónde miras),
    // sin subir ni bajar el punto que mira la cámara.
    this.camera.panningAxis = new BABYLON.Vector3(1, 0, 1);
    this.setupTwoFingerRotation(canvas);

    const onInteraction = () => this.registerUserInteraction();
    canvas.addEventListener('pointerdown', onInteraction);
    canvas.addEventListener('pointermove', (e) => {
      if (e.buttons > 0) onInteraction();
    });
    canvas.addEventListener('wheel', onInteraction, { passive: true });
    canvas.addEventListener('touchstart', onInteraction, { passive: true });
    canvas.addEventListener('touchmove', onInteraction, { passive: true });
  }

    // Recorrido automático de Inacapito: el contenedor indica cuándo repetir en bucle y qué hacer al terminar
  private routeShouldLoopFn: () => boolean = () => false;
  private routeFinishedFn: (() => void) | null = null;

  public setRouteAutoPlayHandlers(shouldLoop: () => boolean, onFinished: () => void): void {
    this.routeShouldLoopFn = shouldLoop;
    this.routeFinishedFn = onFinished;
  }

  public isRouteAutoPlaying(): boolean {
    return this.inacapitoGuide.isAutoPlaying();
  }

  private isFollowingInacapito = false;
  private readonly navigationFollowRadius = 16;

  private followInacapitoInRenderLoop(): void {
    if (!this.isFollowingInacapito || this.isCameraTransitioning || this.isUserInteracting || !this.camera) return;
    const pos = this.inacapitoGuide.getCurrentPosition();
    if (!pos) return;

    const isSede = this.currentBuilding === 'S' || this.isSedeModelName(this.currentFloorModel, this.currentBuilding);
    const dir = this.inacapitoGuide.getWalkDirection();
    const lookAhead = dir ? dir.scale(isSede ? 4.0 : 2.0) : BABYLON.Vector3.Zero();
    const desiredTarget = new BABYLON.Vector3(pos.x + lookAhead.x, Math.max(0, pos.y + (isSede ? 1.0 : 0.5)), pos.z + lookAhead.z);
    this.camera.target = BABYLON.Vector3.Lerp(this.camera.target, desiredTarget, 0.08);

    if (dir && dir.lengthSquared() > 0.0001) {
      const desiredAlpha = Math.atan2(-dir.z, -dir.x);
      const twoPi = Math.PI * 2;
      let diffAlpha = (desiredAlpha - this.camera.alpha) % twoPi;
      if (diffAlpha > Math.PI) diffAlpha -= twoPi;
      if (diffAlpha < -Math.PI) diffAlpha += twoPi;
      this.camera.alpha += diffAlpha * 0.07;
    }

    const desiredBeta = isSede ? 1.12 : 1.05;
    this.camera.beta += (desiredBeta - this.camera.beta) * 0.06;

    const targetFollowRadius = isSede ? 42 : this.navigationFollowRadius;
    const diffRadius = targetFollowRadius - this.camera.radius;
    if (Math.abs(diffRadius) > 0.05) {
      this.camera.radius += diffRadius * 0.06;
      this.baseRadius = this.camera.radius;
    }
  }

  private readonly preventCameraBelowGround = true;
  private readonly minCameraBeta = 0.08;
  private readonly maxCameraBeta = Math.PI / 2 - 0.16;

  private applyCameraLimits(): void {
    if (!this.camera) return;
    if (!this.preventCameraBelowGround) {
      this.camera.lowerBetaLimit = 0.01;
      this.camera.upperBetaLimit = Math.PI - 0.01;
      return;
    }
    this.camera.lowerBetaLimit = this.minCameraBeta;
    this.camera.upperBetaLimit = this.maxCameraBeta;
  }

  private clampCameraAboveGround(): void {
    if (!this.preventCameraBelowGround || !this.camera) return;
    if (this.camera.upperBetaLimit !== this.maxCameraBeta || this.camera.lowerBetaLimit !== this.minCameraBeta) {
      this.applyCameraLimits();
    }
    if (this.camera.target.y < 0) {
      this.camera.target.y = 0;
    }
    if (this.camera.beta > this.maxCameraBeta) {
      this.camera.beta = this.maxCameraBeta;
      this.camera.inertialBetaOffset = 0;
    }
  }
  /**
   * Giro con dos dedos (twist): al girar los dedos la vista rota alrededor del punto que mira la cámara.
   * El zoom y el desplazamiento con dos dedos los resuelve Babylon; el giro no viene incluido.
   */
  private setupTwoFingerRotation(canvas: HTMLCanvasElement): void {
    this.touchPoints.clear();
    this.lastTwistAngle = null;
    this.twistAccum = 0;
    this.twistActive = false;

    const currentAngle = (): number | null => {
      if (this.touchPoints.size !== 2) return null;
      const [a, b] = Array.from(this.touchPoints.values());
      return Math.atan2(b.y - a.y, b.x - a.x);
    };

    const resetTwist = () => {
      this.lastTwistAngle = currentAngle();
      this.twistAccum = 0;
      this.twistActive = false;
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      this.touchPoints.set(e.pointerId, { x: e.clientX, y: e.clientY });
      resetTwist();
    });

    canvas.addEventListener('pointermove', (e) => {
      const point = this.touchPoints.get(e.pointerId);
      if (!point) return;
      point.x = e.clientX;
      point.y = e.clientY;

      const angle = currentAngle();
      if (angle === null || this.lastTwistAngle === null || !this.camera || this.isCameraTransitioning) {
        this.lastTwistAngle = angle;
        return;
      }

      let delta = angle - this.lastTwistAngle;
      if (delta > Math.PI) delta -= Math.PI * 2;
      else if (delta < -Math.PI) delta += Math.PI * 2;
      this.lastTwistAngle = angle;

      // Zona muerta: un pellizco o desplazamiento "recto" siempre tiene un poco de giro involuntario
      if (!this.twistActive) {
        this.twistAccum += delta;
        if (Math.abs(this.twistAccum) < this.twistActivationRad) return;
        this.twistActive = true;
      }

      this.camera.alpha += delta * this.twistDirection;
    });

    const release = (e: PointerEvent) => {
      if (this.touchPoints.delete(e.pointerId)) {
        resetTwist();
      }
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  /**
   * Babylon no escala el desplazamiento con la distancia de la cámara: con el radio de la Sede (210)
   * un valor fijo se siente lentísimo y dentro de un edificio (radio ~28) velocísimo.
   * Se recalcula cada cuadro para que el mapa siga a los dedos con cualquier nivel de zoom.
   */
  private updatePanSensibility(): void {
    if (!this.camera) return;
    const pointersInput: any = this.camera.inputs.attached['pointers'];
    if (!pointersInput) return;
    pointersInput.panningSensibility = this.panSensibilityFactor / Math.max(this.camera.radius, 1);
  }

  /** Límites donde puede estar el punto que mira la cámara: el modelo activo más un margen del 10 %. */
  private getPanBounds(): { minX: number; maxX: number; minZ: number; maxZ: number } | null {
    const root = this.modelRoot;
    if (!root || root.isDisposed()) return null;
    if (this.panBoundsRoot !== root) {
      const b = this.getActiveModelWorldBounds(0);
      if (!b) return null;
      const margin = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 0.1;
      this.panBounds = {
        minX: b.minX - margin,
        maxX: b.maxX + margin,
        minZ: b.minZ - margin,
        maxZ: b.maxZ + margin
      };
      this.panBoundsRoot = root;
    }
    return this.panBounds;
  }

  private clampCameraTargetToModel(): void {
    if (!this.camera || this.isCameraTransitioning) return;
    const bounds = this.getPanBounds();
    if (!bounds) return;
    const t = this.camera.target;
    if (t.x < bounds.minX) t.x = bounds.minX;
    else if (t.x > bounds.maxX) t.x = bounds.maxX;
    if (t.z < bounds.minZ) t.z = bounds.minZ;
    else if (t.z > bounds.maxZ) t.z = bounds.maxZ;
  }

  private shortestAngleDelta(from: number, to: number): number {
    const twoPi = Math.PI * 2;
    let diff = ((to - from) % twoPi + twoPi) % twoPi;
    if (diff > Math.PI) diff -= twoPi;
    return diff;
  }

  private normalizeAngle(angle: number): number {
    const twoPi = Math.PI * 2;
    let a = ((angle % twoPi) + twoPi) % twoPi;
    if (a > Math.PI) a -= twoPi;
    return a;
  }

  private clearCameraInertia(): void {
    if (!this.camera) return;
    this.camera.inertialAlphaOffset = 0;
    this.camera.inertialBetaOffset = 0;
    this.camera.inertialRadiusOffset = 0;
    this.camera.inertialPanningX = 0;
    this.camera.inertialPanningY = 0;
  }

  private beginCameraAnimation(lockTransition = false): number {
    const animId = ++this.cameraAnimId;
    this.clearCameraInertia();
    this.cancelUserInteraction();
    if (lockTransition) {
      this.isCameraTransitioning = true;
      this.isFollowingInacapito = false;
    }
    return animId;
  }

  private runSceneAnimation(
    animId: number,
    durationMs: number,
    onFrame: (progress: number) => void,
    onDone?: (completed: boolean) => void
  ): Promise<boolean> {
    if (!this.scene || durationMs <= 0) {
      onFrame(1);
      onDone?.(true);
      return Promise.resolve(true);
    }

    return new Promise<boolean>((resolve) => {
      const startTime = performance.now();
      let finished = false;
      let obs: BABYLON.Nullable<BABYLON.Observer<BABYLON.Scene>> = null;

      const finish = (completed: boolean) => {
        if (finished) return;
        finished = true;
        if (this.scene && obs) {
          this.scene.onBeforeRenderObservable.remove(obs);
          obs = null;
        }
        onDone?.(completed);
        resolve(completed);
      };

      obs = this.scene!.onBeforeRenderObservable.add(() => {
        if (animId !== this.cameraAnimId || !this.scene) {
          finish(false);
          return;
        }
        if (this.isCameraTransitioning) {
          this.clearCameraInertia();
        }
        const elapsed = performance.now() - startTime;
        const progress = Math.min(elapsed / durationMs, 1);
        onFrame(progress);
        if (progress >= 1) {
          finish(true);
        }
      });
    });
  }
    /**
   * Resuelve un tap (toque corto o clic sin arrastrar) sobre el canvas: identifica la malla tocada
   * y avisa al componente. Antes esto pasaba al presionar, y por eso arrastrar o hacer pellizco sobre
   * un edificio abría el cartel y lanzaba animaciones de cámara que se peleaban con el gesto.
   */
  private handleCanvasTap(
    x: number,
    y: number,
    onMeshClicked?: (meshName: string, pickInfo: BABYLON.PickingInfo) => void
  ): void {
    if (!this.scene || !onMeshClicked) return;

    let pick = this.scene.pick(x, y);
    if (!(pick?.hit && pick.pickedMesh && pick.pickedMesh.name !== 'skyBox')) {
      pick = this.scene.pick(x, y, (m) => m.isVisible && m.name !== 'skyBox');
    }
    const pickedMesh = pick?.hit ? pick.pickedMesh : null;
    if (!pick || !pickedMesh) return;

    const isSede = this.currentBuilding === 'S' || this.isSedeModelName(this.currentFloorModel, this.currentBuilding);
    if (isSede && this.identifyBuildingFromMesh(pickedMesh.name, pickedMesh)) {
      // Tap sobre un edificio de la Sede: no detener el giro de presentación
      this.cancelUserInteraction();
    }

    onMeshClicked(pickedMesh.name, pick);
  }

  public registerUserInteraction(): void {
    if (this.isCameraTransitioning) {
      return;
    }
    // Si el usuario toma el control manualmente, cancelar animaciones de enfoque previas
    this.cameraAnimId++;
    this.isUserInteracting = true;
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.camera) {
      this.baseRadius = this.camera.radius;
    }
    this.idleTimer = setTimeout(() => {
      this.isUserInteracting = false;
      if (this.camera) {
        this.baseRadius = this.camera.radius;
      }
    }, 2500);
  }

  public cancelUserInteraction(): void {
    this.isUserInteracting = false;
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.clearCameraInertia();
  }

  private handleAutoRotation(): void {
    if (!this.camera || !this.isAutoRotateEnabled || this.isFollowingInacapito || this.isCameraTransitioning) return;

    const isSede =
      this.currentBuilding === 'S' ||
      this.isSedeModelName(this.currentFloorModel, this.currentBuilding);


    if (!isSede) return;

    const hasInertia =
      Math.abs(this.camera.inertialAlphaOffset) > 0.0001 ||
      Math.abs(this.camera.inertialBetaOffset) > 0.0001 ||
      Math.abs(this.camera.inertialRadiusOffset) > 0.0001 ||
      Math.abs(this.camera.inertialPanningX) > 0.0001 ||
      Math.abs(this.camera.inertialPanningY) > 0.0001;

    // Solo pausar rotación automática si el usuario está manipulando activamente la cámara
    if (this.isUserInteracting || hasInertia) {
      this.baseRadius = this.camera.radius;
      return;
    }

    // Rotación lenta y constante de la cámara (presentación)
    this.camera.alpha += 0.0015;

    // Leves oscilaciones de zoom in y zoom out (efecto respiración suave)
    this.zoomTime += 0.015;
    const zoomOscillation = Math.sin(this.zoomTime * 0.7) * 2.5;

    const minR = this.camera.lowerRadiusLimit ?? 5;
    const maxR = this.camera.upperRadiusLimit ?? 420;
    this.camera.radius = Math.max(minR, Math.min(maxR, this.baseRadius + zoomOscillation));
  }

  private setupLights(): void {
    if (!this.scene) return;
    // 1. Luz hemisférica diurna suave (luz difusa de cielo sin sobreexponer)
    const hemiLight = new BABYLON.HemisphericLight('hemiLight', new BABYLON.Vector3(0, 1, 0), this.scene);
    hemiLight.intensity = 0.65;
    hemiLight.diffuse = new BABYLON.Color3(0.90, 0.92, 0.95);
    hemiLight.groundColor = new BABYLON.Color3(0.35, 0.35, 0.35);

    // 2. Luz solar principal moderada (aporta relieve, sombras y volumen sin quemar blancos)
    const dirLight = new BABYLON.DirectionalLight('dirLight', new BABYLON.Vector3(-0.8, -1.8, -0.7), this.scene);
    dirLight.position = new BABYLON.Vector3(40, 80, 40);
    dirLight.intensity = 0.60;
    dirLight.diffuse = new BABYLON.Color3(1.0, 0.98, 0.94);
    dirLight.specular = new BABYLON.Color3(0.06, 0.06, 0.06);

    // 3. Relleno suave para sombras abiertas
    const fillLight = new BABYLON.DirectionalLight('fillLight', new BABYLON.Vector3(0.8, -1.2, 0.7), this.scene);
    fillLight.position = new BABYLON.Vector3(-40, 60, -40);
    fillLight.intensity = 0.15;
    fillLight.diffuse = new BABYLON.Color3(0.85, 0.88, 0.92);
    fillLight.specular = new BABYLON.Color3(0.02, 0.02, 0.02);
  }

  private setupSkybox(): void {
    if (!this.scene) return;
    const skybox = BABYLON.MeshBuilder.CreateBox('skyBox', { size: 1400.0 }, this.scene);
    skybox.isPickable = false;
    const skyboxMaterial = new BABYLON.StandardMaterial('skyBoxMat', this.scene);
    skyboxMaterial.backFaceCulling = false;
    skyboxMaterial.diffuseColor = new BABYLON.Color3(0.55, 0.62, 0.70);
    skyboxMaterial.specularColor = new BABYLON.Color3(0, 0, 0);
    skyboxMaterial.emissiveColor = new BABYLON.Color3(0.55, 0.62, 0.70);
    skybox.material = skyboxMaterial;
  }

  private readonly urbanWorldBounds = {
    minX: -280,
    maxX: 280,
    minZ: -240,
    maxZ: 320,
  };

  private getUrbanTreePositions(): Array<{ x: number; z: number; d?: number; h?: number }> {
    return [
      // Alameda frontal norte de Calle Bravo de Saravia (Z = -97, dejando despejado el acceso X ∈ [-6, +22])
      { x: -56, z: -97, d: 3.0 }, { x: -42, z: -97, d: 2.9 }, { x: -28, z: -97, d: 3.0 }, { x: -14, z: -97, d: 2.8 },
      { x:  28, z: -97, d: 2.9 }, { x:  42, z: -97, d: 3.0 }, { x:  56, z: -97, d: 3.0 },
      // Arbolado vereda sur de Bravo de Saravia (Z = -125)
      { x: -120, z: -125, d: 2.8 }, { x: -85, z: -125, d: 3.0 }, { x: -50, z: -125, d: 2.8 },
      { x:  -15, z: -125, d: 2.9 }, { x:  25, z: -125, d: 2.9 }, { x:  60, z: -125, d: 3.0 },
      { x:  105, z: -125, d: 2.8 }, { x: 145, z: -125, d: 3.0 },
      // Perímetro poniente campus (junto a pasaje industrial poniente, X = -63)
      { x: -63, z: -80, d: 2.8 }, { x: -63, z: -50, d: 3.0 }, { x: -63, z: -20, d: 2.9 },
      { x: -63, z:  10, d: 3.1 }, { x: -63, z:  40, d: 2.8 }, { x: -63, z:  70, d: 3.0 },
      { x: -63, z:  98, d: 2.9 },
      // Perímetro oriente campus (jardín oriente hacia sector industrial / Dorsal, X = +63)
      { x:  63, z: -80, d: 2.9 }, { x:  63, z: -50, d: 3.0 }, { x:  63, z: -15, d: 2.9 },
      { x:  63, z:  20, d: 3.1 }, { x:  63, z:  55, d: 2.8 }, { x:  63, z:  90, d: 3.0 },
      // Borde norte campus detrás de Edificio M (Z = +112)
      { x: -46, z: 112, d: 2.9 }, { x: -24, z: 112, d: 3.1 }, { x: 0, z: 112, d: 3.0 },
      { x:  24, z: 112, d: 3.1 }, { x:  46, z: 112, d: 2.9 },
      // Bandejón central arbolado Av. Dorsal (X = +199)
      { x: 199, z: -90, d: 3.2, h: 2.7 }, { x: 199, z: -55, d: 3.1, h: 2.7 },
      { x: 199, z: -20, d: 3.2, h: 2.7 }, { x: 199, z:  15, d: 3.0, h: 2.7 },
      { x: 199, z:  50, d: 3.2, h: 2.7 }, { x: 199, z:  85, d: 3.1, h: 2.7 },
      { x: 199, z: 120, d: 3.2, h: 2.7 }, { x: 199, z: 155, d: 3.0, h: 2.7 },
      { x: 199, z: 190, d: 3.2, h: 2.7 },
      // Arbolado de Calle Alberto Pepper (extremo norte, Z = +224 y Z = +252)
      { x: -120, z: 224, d: 2.7 }, { x: -60, z: 224, d: 2.8 }, { x: 0, z: 224, d: 2.8 },
      { x:   60, z: 224, d: 2.8 }, { x: 120, z: 224, d: 2.7 },
      { x:  -90, z: 252, d: 2.8 }, { x: -30, z: 252, d: 2.7 }, { x: 30, z: 252, d: 2.8 }, { x: 90, z: 252, d: 2.7 },
    ];
  }

  /**
   * Genera el entorno cartográfico y arquitectónico 3D real alrededor de INACAP Sede Renca:
   * - Frente (-Z): Calle Bravo de Saravia #2980 (acceso principal)
   * - Fondo (+Z, tras franja industrial): Calle Alberto Pepper
   * - Derecha (+X, tras fábricas/galpones): Av. Dorsal
   * - Izquierda (-X): sector de fábricas, galpones industriales y edificios varios
   */
  private setupUrbanContext(): void {
    if (!this.scene) return;

    if (this.urbanContextRoot) {
      this.urbanContextRoot.dispose(false, true);
      this.urbanContextRoot = null;
    }
    if (this.cartoTexture) {
      this.cartoTexture.dispose();
      this.cartoTexture = null;
    }

    const root = new BABYLON.TransformNode('urbanContextRoot', this.scene);
    this.urbanContextRoot = root;

    const ground = this.createCartoGroundWithHole(root);

    const texSize = 2048;
    const dt = new BABYLON.DynamicTexture('cartoDT', { width: texSize, height: texSize }, this.scene, false);
    dt.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
    dt.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

    const ctx = dt.getContext() as CanvasRenderingContext2D;
    this.drawCartographicMap(ctx, texSize, texSize);
    dt.update();

    const groundMat = new BABYLON.StandardMaterial('cartoGroundMat', this.scene);
    groundMat.diffuseTexture = dt;
    groundMat.specularColor = new BABYLON.Color3(0.02, 0.02, 0.02);
    groundMat.emissiveColor = new BABYLON.Color3(0, 0, 0);
    groundMat.ambientColor = new BABYLON.Color3(0.06, 0.06, 0.06);
    groundMat.backFaceCulling = false;

    ground.material = groundMat;
    this.cartoGround = ground;
    this.cartoTexture = dt;

    this.buildContextual3DEnvironment(root);
  }

  /**
   * Malla exterior continua en Y=-0.08 con vano ajustado estrictamente al patio inglés (Piso -1)
   * en [0.3, 16.8] x [-58.4, -23.7], eliminando filtraciones del skybox detrás de Edificio A.
   */
  private createCartoGroundWithHole(root: BABYLON.TransformNode): BABYLON.Mesh {
    const holeMinX = 0.3;
    const holeMaxX = 16.8;
    const holeMinZ = -58.4;
    const holeMaxZ = -23.7;
    const { minX: worldMinX, maxX: worldMaxX, minZ: worldMinZ, maxZ: worldMaxZ } = this.urbanWorldBounds;

    const quads = [
      { minX: worldMinX, maxX: worldMaxX, minZ: worldMinZ, maxZ: holeMinZ }, // Sur (Bravo de Saravia)
      { minX: worldMinX, maxX: worldMaxX, minZ: holeMaxZ, maxZ: worldMaxZ }, // Norte (sector industrial y Alberto Pepper)
      { minX: worldMinX, maxX: holeMinX,  minZ: holeMinZ, maxZ: holeMaxZ },  // Poniente (fábricas y edificios varios)
      { minX: holeMaxX,  maxX: worldMaxX, minZ: holeMinZ, maxZ: holeMaxZ },  // Oriente (fábricas y Av. Dorsal)
    ];

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const normals: number[] = [];

    quads.forEach((q, qIdx) => {
      const baseIdx = qIdx * 4;
      const corners = [
        { x: q.minX, z: q.minZ },
        { x: q.maxX, z: q.minZ },
        { x: q.maxX, z: q.maxZ },
        { x: q.minX, z: q.maxZ },
      ];

      corners.forEach(c => {
        positions.push(c.x, -0.08, c.z);
        normals.push(0, 1, 0);
        const u = (c.x - worldMinX) / (worldMaxX - worldMinX);
        const v = (c.z - worldMinZ) / (worldMaxZ - worldMinZ);
        uvs.push(u, v);
      });

      indices.push(baseIdx, baseIdx + 2, baseIdx + 1);
      indices.push(baseIdx, baseIdx + 3, baseIdx + 2);
    });

    const customMesh = new BABYLON.Mesh('cartoGround', this.scene);
    const vertexData = new BABYLON.VertexData();
    vertexData.positions = positions;
    vertexData.indices = indices;
    vertexData.normals = normals;
    vertexData.uvs = uvs;
    vertexData.applyToMesh(customMesh);

    customMesh.parent = root;
    customMesh.isPickable = false;
    customMesh.checkCollisions = false;

    return customMesh;
  }

  private worldToCanvas(wx: number, wz: number, w: number, h: number): { x: number; y: number } {
    const { minX, maxX, minZ, maxZ } = this.urbanWorldBounds;
    const u = (wx - minX) / (maxX - minX);
    const v = (wz - minZ) / (maxZ - minZ);
    return { x: u * w, y: (1 - v) * h };
  }

  private fillWorldRect(
    ctx: CanvasRenderingContext2D,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    w: number,
    h: number
  ): { x: number; y: number; w: number; h: number } {
    const p0 = this.worldToCanvas(minX, maxZ, w, h);
    const p1 = this.worldToCanvas(maxX, minZ, w, h);
    const rw = p1.x - p0.x;
    const rh = p1.y - p0.y;
    ctx.fillRect(p0.x, p0.y, rw, rh);
    return { x: p0.x, y: p0.y, w: rw, h: rh };
  }

  /**
   * Dibuja la planimetría urbana real de INACAP Renca sobre DynamicTexture (2048x2048).
   */
  private drawCartographicMap(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const { minX, maxX, minZ, maxZ } = this.urbanWorldBounds;
    const toPt = (wx: number, wz: number) => this.worldToCanvas(wx, wz, w, h);
    const pxPerUnit = w / (maxX - minX);

    // ── 1. Base urbana general (hormigón/asfalto claro neutro del entorno industrial) ──
    ctx.fillStyle = '#737982';
    ctx.fillRect(0, 0, w, h);

    // Modulado sutil de paños industriales y manzanas
    const gridStep = 64;
    ctx.fillStyle = '#6c727b';
    for (let x = 0; x < w; x += gridStep * 2) {
      ctx.fillRect(x, 0, gridStep, h);
    }
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += gridStep) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y < h; y += gridStep) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    // ── 2. Patios industriales y losas de carga de las manzanas fabriles circundantes ──
    const industrialLots: Array<[number, number, number, number, string]> = [
      // Sector oriente entre campus y Av. Dorsal (fábricas y centros logísticos)
      [82, 178, -92, 114, '#7d838c'],
      [82, 178, 130, 220, '#7a808a'],
      // Sector norte entre campus (Edificio M) y Calle Alberto Pepper
      [-64, 66, 130, 220, '#787e88'],
      // Sector poniente (fábricas, bodegas y edificios varios)
      [-262, -84, -92, 114, '#7a8089'],
      [-262, -84, 130, 220, '#767c85'],
      // Sur de Bravo de Saravia y Norte de Alberto Pepper
      [-262, 178, -212, -129, '#767c86'],
      [-262, 178, 254, 304, '#777d86'],
      // Oriente de Av. Dorsal
      [218, 272, -212, -129, '#767c86'],
      [218, 272, -92, 220, '#797f89'],
      [218, 272, 254, 304, '#767c86'],
    ];
    for (const [lx0, lx1, lz0, lz1, col] of industrialLots) {
      ctx.fillStyle = col;
      const r = this.fillWorldRect(ctx, lx0, lx1, lz0, lz1, w, h);
      ctx.strokeStyle = 'rgba(42, 48, 58, 0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    }

    // ── 3. Paño del Campus INACAP Renca (césped perimetral ajustado al borde frontal del modelo) ──
    const campusMinX = -65;
    const campusMaxX = 65;
    const campusMinZ = -95;
    const campusMaxZ = 115;

    ctx.fillStyle = '#42763b';
    const campusRect = this.fillWorldRect(ctx, campusMinX, campusMaxX, campusMinZ, campusMaxZ, w, h);

    // Franjas alternadas de césped arquitectónico diurno
    ctx.fillStyle = '#4a8342';
    for (let y = campusRect.y; y < campusRect.y + campusRect.h; y += 26) {
      const stripH = Math.min(13, campusRect.y + campusRect.h - y);
      ctx.fillRect(campusRect.x, y, campusRect.w, stripH);
    }

    // Explanada pavimentada del contorno inmediato del modelo y umbral directo a Bravo de Saravia
    ctx.fillStyle = '#70757d';
    this.fillWorldRect(ctx, -49, 49, -95, 44, w, h);
    this.fillWorldRect(ctx, -27, 27, 42, 95, w, h);
    this.fillWorldRect(ctx, -1, 17, -96, -91, w, h);

    // Borde perimetral del terreno INACAP
    ctx.strokeStyle = '#586452';
    ctx.lineWidth = 4;
    ctx.strokeRect(campusRect.x, campusRect.y, campusRect.w, campusRect.h);

    // ── 4. Red Vial Real: Calles y Aceras ──
    const drawAsphaltBand = (x0: number, x1: number, z0: number, z1: number) => {
      ctx.fillStyle = '#282e38';
      this.fillWorldRect(ctx, x0, x1, z0, z1, w, h);
    };

    // A) Pasajes internos industriales (separan campus de fábricas poniente y oriente, y sector norte)
    drawAsphaltBand(-80, -68, -101, 228);  // Pasaje industrial poniente
    drawAsphaltBand(68, 80, -101, 228);    // Pasaje industrial oriente
    drawAsphaltBand(-280, 184, 118, 128);  // Pasaje transversal tras Sector M

    // Líneas segmentadas sutiles de calles industriales
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([18, 14]);
    for (const sx of [-74, 74]) {
      const a = toPt(sx, -99);
      const b = toPt(sx, 226);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    const pasajeA = toPt(-275, 123);
    const pasajeB = toPt(182, 123);
    ctx.beginPath(); ctx.moveTo(pasajeA.x, pasajeA.y); ctx.lineTo(pasajeB.x, pasajeB.y); ctx.stroke();
    ctx.setLineDash([]);

    // B) Calle Bravo de Saravia (Frente / Sur inmediato al borde de la sede: Z ∈ [-121, -101])
    drawAsphaltBand(minX, maxX, -121, -101);

    // C) Calle Alberto Pepper (Fondo / Norte lejano: Z ∈ [+228, +248])
    drawAsphaltBand(minX, maxX, 228, 248);

    // D) Av. Dorsal (Derecha / Oriente tras las fábricas: X ∈ [+184, +214], avenida amplia con bandejón)
    drawAsphaltBand(184, 214, minZ, maxZ);

    // Bandejón central de Av. Dorsal (entre Bravo de Saravia y Alberto Pepper, y más allá)
    ctx.fillStyle = '#536252';
    this.fillWorldRect(ctx, 197, 201, minZ, -125, w, h);
    this.fillWorldRect(ctx, 197, 201, -97, 224, w, h);
    this.fillWorldRect(ctx, 197, 201, 252, maxZ, w, h);

    // Aceras / Veredas en calles principales
    ctx.fillStyle = '#8b929e';
    this.fillWorldRect(ctx, minX, maxX, -101, -95, w, h); // Vereda norte Bravo de Saravia (pegada a la sede)
    this.fillWorldRect(ctx, minX, maxX, -127, -121, w, h); // Vereda sur Bravo de Saravia
    this.fillWorldRect(ctx, minX, maxX, 223, 228, w, h);   // Vereda sur Alberto Pepper
    this.fillWorldRect(ctx, minX, maxX, 248, 253, w, h);   // Vereda norte Alberto Pepper
    this.fillWorldRect(ctx, 179, 184, minZ, maxZ, w, h);   // Vereda poniente Av. Dorsal
    this.fillWorldRect(ctx, 214, 219, minZ, maxZ, w, h);   // Vereda oriente Av. Dorsal

    // Demarcación blanca de pistas en Bravo de Saravia, Alberto Pepper y Av. Dorsal
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 2.4;
    for (const yWorld of [-120.5, -101.5, 228.5, 247.5]) {
      const a = toPt(minX, yWorld);
      const b = toPt(maxX, yWorld);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    for (const xWorld of [184.5, 213.5]) {
      const a = toPt(xWorld, minZ);
      const b = toPt(xWorld, maxZ);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([24, 18]);
    for (const centerZ of [-111, 238]) {
      const a = toPt(minX, centerZ);
      const b = toPt(182, centerZ);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      const c = toPt(216, centerZ);
      const d = toPt(maxX, centerZ);
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
    }
    for (const dorsalLaneX of [191, 207]) {
      const a = toPt(dorsalLaneX, minZ);
      const b = toPt(dorsalLaneX, maxZ);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.setLineDash([]);

    // ── 5. Paso de Cebra frente a entrada INACAP (Letras_INACAP ~ X=+6..+14) ──
    ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
    for (let stripeZ = -119; stripeZ <= -103; stripeZ += 2.6) {
      this.fillWorldRect(ctx, 2, 14, stripeZ, stripeZ + 1.3, w, h);
    }

    // Cruces peatonales en intersecciones con Av. Dorsal
    for (let stripeZ = -119; stripeZ <= -103; stripeZ += 2.8) {
      this.fillWorldRect(ctx, 179, 184, stripeZ, stripeZ + 1.4, w, h);
    }
    for (let stripeX = 186; stripeX <= 212; stripeX += 3.0) {
      this.fillWorldRect(ctx, stripeX, stripeX + 1.4, -125, -121, w, h);
      this.fillWorldRect(ctx, stripeX, stripeX + 1.4, -101, -97, w, h);
    }

    // ── 6. Alcorques circulares sincronizados con los árboles 3D ──
    ctx.fillStyle = '#332920';
    for (const tc of this.getUrbanTreePositions()) {
      const pt = toPt(tc.x, tc.z);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, Math.max(5, 1.4 * pxPerUnit), 0, Math.PI * 2);
      ctx.fill();
    }

    // ── 7. Señalética vial y urbana real de INACAP Renca ──
    const pBravoWest = toPt(-95, -111);
    const pBravoEast = toPt(105, -111);
    this.drawStreetBadge(ctx, 'CALLE BRAVO DE SARAVIA', pBravoWest.x, pBravoWest.y, 0);
    this.drawStreetBadge(ctx, 'CALLE BRAVO DE SARAVIA', pBravoEast.x, pBravoEast.y, 0);

    const pPepperWest = toPt(-75, 238);
    const pPepperEast = toPt(85, 238);
    this.drawStreetBadge(ctx, 'CALLE ALBERTO PEPPER', pPepperWest.x, pPepperWest.y, 0);
    this.drawStreetBadge(ctx, 'CALLE ALBERTO PEPPER', pPepperEast.x, pPepperEast.y, 0);

    const pDorsalSouth = toPt(207, -30);
    const pDorsalNorth = toPt(191, 105);
    this.drawStreetBadge(ctx, 'AV. DORSAL', pDorsalSouth.x, pDorsalSouth.y, -Math.PI / 2);
    this.drawStreetBadge(ctx, 'AV. DORSAL', pDorsalNorth.x, pDorsalNorth.y, -Math.PI / 2);

    const pSectorLeft = toPt(-172, -40);
    const pSectorRight = toPt(126, -39);
    this.drawBusStopBadge(ctx, 'SECTOR INDUSTRIAL RENCA', pSectorLeft.x, pSectorLeft.y);
    this.drawBusStopBadge(ctx, 'PARADA DORSAL / RED (303 · 307)', toPt(162, -125).x, toPt(162, -125).y);
    this.drawBusStopBadge(ctx, 'ZONA FABRIL Y BODEGAS', pSectorRight.x, pSectorRight.y);

    // ── 8. Viñeta radial suave en el borde extremo hacia el color cielo diurno ──
    const radius = Math.min(w, h) * 0.495;
    const grad = ctx.createRadialGradient(w / 2, h / 2, radius * 0.78, w / 2, h / 2, radius);
    grad.addColorStop(0, 'rgba(140, 160, 179, 0)');
    grad.addColorStop(1, 'rgba(140, 160, 179, 1)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  private drawStreetBadge(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, angle = 0): void {
    ctx.save();
    ctx.translate(x, y);
    if (angle !== 0) ctx.rotate(angle);

    ctx.font = 'bold 18px "Segoe UI", Arial, sans-serif';
    const textWidth = ctx.measureText(text).width;
    const boxW = textWidth + 28;
    const boxH = 30;

    ctx.fillStyle = 'rgba(12, 16, 24, 0.90)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1.5;
    this.drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 1);
    ctx.restore();
  }

  private drawBusStopBadge(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
    ctx.save();
    ctx.font = 'bold 13px "Segoe UI", Arial, sans-serif';
    const textWidth = ctx.measureText(text).width;
    const boxW = textWidth + 20;
    const boxH = 22;

    ctx.fillStyle = 'rgba(35, 44, 58, 0.90)';
    this.drawRoundedRect(ctx, x - boxW / 2, y - boxH / 2, boxW, boxH, 5);
    ctx.fill();

    ctx.fillStyle = '#e8edf5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  private drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    if (typeof (ctx as any).roundRect === 'function') {
      (ctx as any).roundRect(x, y, w, h, r);
    } else {
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  }

  /**
   * Construye los volúmenes 3D del entorno real de Renca:
   * galpones/fábricas con cubiertas industriales hacia oriente (antes de Dorsal), poniente y norte
   * (hacia Alberto Pepper), más edificios varios y arbolado urbano.
   */
  private buildContextual3DEnvironment(root: BABYLON.TransformNode): void {
    if (!this.scene) return;
    const scene = this.scene;

    const createEnvMat = (name: string, diff: BABYLON.Color3, emi = new BABYLON.Color3(0.03, 0.03, 0.04)) => {
      const mat = new BABYLON.StandardMaterial(name, scene);
      mat.diffuseColor = diff;
      mat.emissiveColor = emi;
      mat.specularColor = new BABYLON.Color3(0.02, 0.02, 0.02);
      return mat;
    };

    const galponWallMat = createEnvMat('ctxGalponWallMat', new BABYLON.Color3(0.66, 0.68, 0.71));
    const galponRoofZincMat = createEnvMat('ctxGalponRoofZincMat', new BABYLON.Color3(0.76, 0.79, 0.82));
    const galponRoofSlateMat = createEnvMat('ctxGalponRoofSlateMat', new BABYLON.Color3(0.35, 0.42, 0.49));
    const galponRoofWarmMat = createEnvMat('ctxGalponRoofWarmMat', new BABYLON.Color3(0.56, 0.46, 0.38));
    const urbanBldMat = createEnvMat('ctxUrbanBldMat', new BABYLON.Color3(0.46, 0.49, 0.54));
    const urbanTrimMat = createEnvMat('ctxUrbanTrimMat', new BABYLON.Color3(0.30, 0.34, 0.40));

    const makeBox = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: BABYLON.StandardMaterial) => {
      const box = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      box.parent = root;
      box.position = new BABYLON.Vector3(x, y, z);
      box.material = mat;
      box.isPickable = false;
      box.checkCollisions = false;
      return box;
    };

    // Galpón industrial con cubierta a dos aguas / monitores de nave
    const addGalpon = (
      id: string,
      x: number,
      z: number,
      w: number,
      d: number,
      wallH: number,
      roofMat: BABYLON.StandardMaterial,
      bays = 1,
      alongZ = false
    ) => {
      makeBox(`ctx_galp_${id}`, w, wallH, d, x, wallH / 2, z, galponWallMat);
      for (let i = 0; i < bays; i++) {
        const bayW = alongZ ? w * 0.96 : (w / bays) * 0.92;
        const bayD = alongZ ? (d / bays) * 0.92 : d * 0.96;
        const bx = alongZ ? x : x - w / 2 + (i + 0.5) * (w / bays);
        const bz = alongZ ? z - d / 2 + (i + 0.5) * (d / bays) : z;
        // Cubierta escalonada tipo nave industrial / bodega logística
        makeBox(`ctx_galp_roof_${id}_${i}`, bayW, 1.1, bayD, bx, wallH + 0.55, bz, roofMat);
        makeBox(`ctx_galp_ridge_${id}_${i}`, bayW * 0.42, 0.85, bayD * 0.88, bx, wallH + 1.5, bz, galponRoofZincMat);
      }
    };

    // Edificio comercial / oficinas / habitacional de varias alturas
    const addMultiBuilding = (id: string, x: number, z: number, w: number, d: number, h: number, penthouse = true) => {
      makeBox(`ctx_bld_base_${id}`, w + 1.2, 2.2, d + 1.2, x, 1.1, z, urbanTrimMat);
      makeBox(`ctx_bld_body_${id}`, w, h, d, x, h / 2, z, urbanBldMat);
      if (penthouse) {
        makeBox(`ctx_bld_top_${id}`, w * 0.62, 1.8, d * 0.62, x, h + 0.9, z, urbanTrimMat);
      }
    };

    // 1. Sector Oriente (+X: fábricas y bodegas entre el campus y Av. Dorsal)
    addGalpon('east_1', 114, -64, 52, 38, 6.5, galponRoofZincMat, 2, false);
    addGalpon('east_2', 132, -6,  60, 48, 7.2, galponRoofSlateMat, 2, true);
    addGalpon('east_3', 122, 62,  66, 52, 6.8, galponRoofZincMat, 3, false);
    addGalpon('east_4', 128, 174, 74, 54, 7.5, galponRoofSlateMat, 2, false);
    addMultiBuilding('east_corner', 158, -76, 24, 20, 10.5, true);

    // 2. Borde Oriente de Av. Dorsal (+X > 218)
    addGalpon('dorsal_e1', 246, -60, 38, 46, 6.5, galponRoofWarmMat, 1, true);
    addMultiBuilding('dorsal_e2', 245, 25, 36, 42, 13.0, true);
    addGalpon('dorsal_e3', 246, 145, 38, 56, 7.0, galponRoofZincMat, 2, true);
    addMultiBuilding('dorsal_e4', 245, -166, 38, 40, 10.5, true);

    // 3. Sector Norte (+Z entre Edificio M / pasaje y Calle Alberto Pepper — gran zona de bodegas)
    addGalpon('north_1', -25, 172, 62, 54, 7.5, galponRoofZincMat, 2, false);
    addGalpon('north_2',  38, 174, 50, 48, 6.8, galponRoofWarmMat, 2, false);
    addGalpon('north_3', -165, 174, 88, 54, 7.8, galponRoofSlateMat, 3, false);
    // Más allá de Calle Alberto Pepper (Z > 255)
    addGalpon('pepper_1', -115, 280, 92, 42, 7.2, galponRoofZincMat, 3, false);
    addGalpon('pepper_2',   10, 282, 86, 40, 7.5, galponRoofSlateMat, 2, false);
    addGalpon('pepper_3',  125, 280, 76, 40, 6.8, galponRoofWarmMat, 2, false);

    // 4. Sector Poniente (-X: fábricas, bodegas y edificios varios)
    addMultiBuilding('west_bld_1', -116, -68, 38, 28, 13.5, true);
    addMultiBuilding('west_bld_2', -182, -70, 46, 30, 11.0, true);
    addMultiBuilding('west_bld_3', -236, -60, 34, 42, 15.5, true);
    addGalpon('west_fac_1', -132, 0,  66, 56, 7.0, galponRoofSlateMat, 2, true);
    addGalpon('west_fac_2', -216, 15, 62, 64, 7.6, galponRoofZincMat, 2, false);
    addGalpon('west_fac_3', -135, 76, 68, 46, 6.5, galponRoofWarmMat, 2, false);
    addMultiBuilding('west_bld_4', -222, 86, 48, 36, 12.0, true);

    // 5. Frente Sur de Calle Bravo de Saravia (Z ∈ [-195, -135])
    addMultiBuilding('south_1', -195, -165, 54, 34, 10.5, true);
    addMultiBuilding('south_2', -110, -164, 48, 34, 12.5, true);
    addGalpon('south_3',  -25, -168, 64, 40, 6.8, galponRoofZincMat, 2, false);
    addMultiBuilding('south_4',  58, -162, 50, 32, 11.5, true);
    addGalpon('south_5',  138, -168, 56, 42, 7.0, galponRoofSlateMat, 2, false);

    // ── Arbolado urbano sincronizado con los alcorques de la textura ──
    const trunkMat = createEnvMat('ctxTrunkMat', new BABYLON.Color3(0.42, 0.34, 0.26), new BABYLON.Color3(0.06, 0.04, 0.03));
    const foliageMat = createEnvMat('ctxFoliageMat', new BABYLON.Color3(0.24, 0.45, 0.27), new BABYLON.Color3(0.03, 0.07, 0.04));

    this.getUrbanTreePositions().forEach((tc, idx) => {
      const scaleDiam = tc.d ?? 2.9;
      const trunkH = tc.h ?? 2.4;

      const trunk = BABYLON.MeshBuilder.CreateCylinder(`tree_trunk_${idx}`, {
        height: trunkH,
        diameter: 0.36,
        tessellation: 8
      }, scene);
      trunk.parent = root;
      trunk.position = new BABYLON.Vector3(tc.x, trunkH / 2, tc.z);
      trunk.material = trunkMat;
      trunk.isPickable = false;
      trunk.checkCollisions = false;

      const foliage = BABYLON.MeshBuilder.CreateSphere(`tree_foliage_${idx}`, {
        diameter: scaleDiam,
        segments: 6
      }, scene);
      foliage.parent = root;
      foliage.position = new BABYLON.Vector3(tc.x, trunkH + scaleDiam * 0.36, tc.z);
      foliage.scaling = new BABYLON.Vector3(1.0, 0.88, 1.0);
      foliage.material = foliageMat;
      foliage.isPickable = false;
      foliage.checkCollisions = false;
    });
  }

  /**
   * Muestra u oculta todo el entorno urbano exterior de forma atómica.
   */
  public setUrbanContextVisible(visible: boolean): void {
    if (!this.urbanContextRoot) return;
    this.urbanContextRoot.setEnabled(visible);
  }


  private readonly buildingCentersInSede: Record<string, BABYLON.Vector3> = {
    A: new BABYLON.Vector3(33.46, 0, -11.29),
    B: new BABYLON.Vector3(30.59, 0, -45.03),
    C: new BABYLON.Vector3(-23.21, 0, -46.97),
    D: new BABYLON.Vector3(-42.65, 0, -61.32),
    E: new BABYLON.Vector3(-42.10, 0, -53.05),
    F: new BABYLON.Vector3(-42.10, 0, -32.62),
    G: new BABYLON.Vector3(-22.65, 0, -31.08),
    H: new BABYLON.Vector3(-47.87, 0, 15.55),
    J: new BABYLON.Vector3(-15.72, 0, 12.06),
    K: new BABYLON.Vector3(-35.09, 0, 76.09),
    L: new BABYLON.Vector3(0.53, 0, 69.05),
    M: new BABYLON.Vector3(-62.00, 0, -29.50),
    S: new BABYLON.Vector3(0, 0, 0)
  };

  public getBuildingWorldCenterInSede(building: BuildingId): BABYLON.Vector3 {
    const isSede = this.currentBuilding === 'S' || this.isSedeModelName(this.currentFloorModel, this.currentBuilding);
    return this.getBuildingCenterInSede(isSede ? this.modelRoot : null, building);
  }

  /**
   * Identifica a qué edificio de la sede pertenece un mesh a partir de su nombre o grupos OBJ.
   */
  public identifyBuildingFromMesh(meshName: string, mesh?: BABYLON.AbstractMesh | null): BuildingId | null {
    const buildingGroup = (mesh?.metadata as any)?.buildingGroup;
    if (buildingGroup && /^[A-HJ-M]$/i.test(buildingGroup)) {
      return buildingGroup.toUpperCase() as BuildingId;
    }
    if (!meshName) return null;
    const normalized = meshName.replace(/[^a-z0-9]/gi, '').toLowerCase();

    // Edificio A: Mesh 121
    if (
      /^(?:a(?=[_\-\s]|_mm|$)|edificio[\s_\-]*a(?=[_\-\s]|$)|a1(?![0-9]))/i.test(meshName) ||
      normalized === 'a' ||
      normalized.startsWith('amm') ||
      normalized.includes('mesh121') ||
      normalized === '121' ||
      normalized.includes('group67') ||
      normalized.includes('group66') ||
      normalized.includes('edificioa') ||
      /^a1(?![0-9])/i.test(normalized)
    ) {
      return 'A';
    }

    // Edificio B: Mesh 159
    if (
      /^(?:b(?=[_\-\s]|_mm|$)|edificio[\s_\-]*b(?=[_\-\s]|$)|b1(?![0-9]))/i.test(meshName) ||
      normalized === 'b' ||
      normalized.startsWith('bmm') ||
      normalized.includes('mesh159') ||
      normalized === '159' ||
      normalized.includes('group77') ||
      normalized.includes('group70') ||
      normalized.includes('group69') ||
      normalized.includes('edificiob') ||
      /^b1(?![0-9])/i.test(normalized)
    ) {
      return 'B';
    }

    // Edificio C: Mesh 168
    if (
      /^(?:c(?=[_\-\s]|_mm|$)|edificio[\s_\-]*c(?=[_\-\s]|$)|c1(?![0-9]))/i.test(meshName) ||
      normalized === 'c' ||
      normalized.startsWith('cmm') ||
      normalized.includes('mesh168') ||
      normalized === '168' ||
      normalized.includes('group82') ||
      normalized.includes('group81') ||
      normalized.includes('group80') ||
      normalized.includes('edificioc') ||
      /^c1(?![0-9])/i.test(normalized)
    ) {
      return 'C';
    }

    // Edificio D: Mesh 65
    if (
      /^(?:d(?=[_\-\s]|_mm|$)|edificio[\s_\-]*d(?=[_\-\s]|$)|d1(?![0-9]))/i.test(meshName) ||
      normalized === 'd' ||
      normalized.startsWith('dmm') ||
      normalized.includes('mesh65') ||
      normalized === '65' ||
      normalized.includes('group37') ||
      normalized.includes('group36') ||
      normalized.includes('group35') ||
      normalized.includes('edificiod') ||
      /^d1(?![0-9])/i.test(normalized)
    ) {
      return 'D';
    }

    // Edificio E
    if (
      /^(?:e(?=[_\-\s]|_mm|$)|edificio[\s_\-]*e(?=[_\-\s]|$)|e1(?![0-9]))/i.test(meshName) ||
      normalized === 'e' ||
      normalized.startsWith('emm') ||
      normalized.includes('edificioe') ||
      /^e1(?![0-9])/i.test(normalized)
    ) {
      return 'E';
    }

    // Edificio F
    if (
      /^(?:f(?=[_\-\s]|_mm|$)|edificio[\s_\-]*f(?=[_\-\s]|$)|f1(?![0-9]))/i.test(meshName) ||
      normalized === 'f' ||
      normalized.startsWith('fmm') ||
      normalized.includes('edificiof') ||
      /^f1(?![0-9])/i.test(normalized)
    ) {
      return 'F';
    }

    // Edificio G
    if (
      /^(?:g(?=[_\-\s]|_mm|$)|edificio[\s_\-]*g(?=[_\-\s]|$)|g1(?![0-9]))/i.test(meshName) ||
      normalized === 'g' ||
      normalized.startsWith('gmm') ||
      normalized.includes('edificiog') ||
      /^g1(?![0-9])/i.test(normalized)
    ) {
      return 'G';
    }

    // Edificios H, J, K, L, M (en Instituto3D-color.obj: L/L_mm* corresponde a K, y L_Anexo corresponde a L)
    if (/^l_?anexo/i.test(meshName)) {
      return 'L';
    }
    if (/^l(?=[_\-\s]|_mm|$)/i.test(meshName) || normalized === 'l' || normalized.startsWith('lmm')) {
      return 'K';
    }

    for (const letter of ['H', 'J', 'K', 'L', 'M'] as const) {
      const lower = letter.toLowerCase();
      const re = new RegExp(`^(?:${lower}(?=[_\\-\\s]|_mm|$)|edificio[\\s_\\-]*${lower}(?=[_\\-\\s]|$)|${lower}1(?![0-9]))`, 'i');
      if (
        re.test(meshName) ||
        normalized === lower ||
        normalized.startsWith(`${lower}mm`) ||
        normalized.includes(`edificio${lower}`) ||
        new RegExp(`^${lower}1(?![0-9])`, 'i').test(normalized)
      ) {
        return letter;
      }
    }

    return null;
  }

  /**
   * Obtiene todos los meshes que componen el volumen de un edificio dentro del modelo de la sede.
   */
  public getBuildingMeshesInSede(building: BuildingId, root?: BABYLON.TransformNode | null): BABYLON.AbstractMesh[] {
    const parentNode = root || this.modelRoot;
    if (!parentNode) return [];
    const regex = building === 'A'
      ? /^(?:a(?=[_\-\s]|_mm|$)|edificio[\s_\-]*a(?=[_\-\s]|$)|a1(?![0-9]))|mesh121|group67|group66|edificioa/i
      : building === 'B'
        ? /^(?:b(?=[_\-\s]|_mm|$)|edificio[\s_\-]*b(?=[_\-\s]|$)|b1(?![0-9]))|mesh159|group77|group70|group69|edificiob/i
        : building === 'C'
          ? /^(?:c(?=[_\-\s]|_mm|$)|edificio[\s_\-]*c(?=[_\-\s]|$)|c1(?![0-9]))|mesh168|group82|group81|group80|edificioc/i
          : building === 'D'
            ? /^(?:d(?=[_\-\s]|_mm|$)|edificio[\s_\-]*d(?=[_\-\s]|$)|d1(?![0-9]))|mesh65|group37|group36|group35|edificiod/i
            : building === 'E'
              ? /^(?:e(?=[_\-\s]|_mm|$)|edificio[\s_\-]*e(?=[_\-\s]|$)|e1(?![0-9]))|edificioe/i
              : building === 'F'
                ? /^(?:f(?=[_\-\s]|_mm|$)|edificio[\s_\-]*f(?=[_\-\s]|$)|f1(?![0-9]))|edificiof/i
                : building === 'G'
                  ? /^(?:g(?=[_\-\s]|_mm|$)|edificio[\s_\-]*g(?=[_\-\s]|$)|g1(?![0-9]))|edificiog/i
                  : building === 'K'
                    ? /^(?:k(?=[_\-\s]|_mm|$)|edificio[\s_\-]*k(?=[_\-\s]|$)|k1(?![0-9])|l(?!_?anexo)(?=[_\-\s]|_mm|$))|edificiok/i
                    : building === 'L'
                      ? /^(?:l_?anexo|edificio[\s_\-]*l(?=[_\-\s]|$)|l1(?![0-9]))|edificiol/i
                      : /^[HJM]$/i.test(building)
                        ? new RegExp(
                            `^(?:${building.toLowerCase()}(?=[_\\-\\s]|_mm|$)|edificio[\\s_\\-]*${building.toLowerCase()}(?=[_\\-\\s]|$)|${building.toLowerCase()}1(?![0-9]))|edificio${building.toLowerCase()}`,
                            'i'
                          )
                        : /^$/;

    return parentNode.getChildMeshes(false).filter(m => {
      const meta = (m.metadata as any)?.buildingGroup;
      if (meta && meta.toUpperCase() === building) return true;
      return regex.test(m.name);
    });
  }

  /**
   * Ilumina y destaca con resplandor y contorno el grupo de mallas de un edificio en la Sede,
   * y realiza un zoom in suave hacia el edificio sin detener el giro continuo del escenario.
   * Si building es null, remueve cualquier iluminación y opcionalmente restaura la cámara a la vista general.
   */
  public highlightBuildingInSede(building: BuildingId | null, restoreCamera = true): void {
    this.cancelUserInteraction();

    if (!building) {
      this.currentFocusedBuilding = null;
      this.clearBuildingHighlight();
      this.clearAccessPortals();
      if (restoreCamera) {
        this.animateFocusOnBuildingInSede(null);
      } else {
        this.cameraAnimId++;
      }
      return;
    }

    if (this.currentFocusedBuilding === building && this.highlightedBuildingMeshes.length > 0) {
      return;
    }

    this.currentFocusedBuilding = building;
    this.clearBuildingHighlight();
    this.clearAccessPortals();
    if (!this.modelRoot || !this.scene) return;

    const meshes = this.getBuildingMeshesInSede(building);
    if (meshes.length === 0) return;

    this.highlightedBuildingMeshes = meshes;

    // Color temático distintivo para cada edificio (A-E sin cambios; F-M según color del edificio en Sede)
    const glowColorMap: Partial<Record<BuildingId, BABYLON.Color3>> = {
      A: new BABYLON.Color3(1.0, 0.45, 0.08),  // Naranja característico INACAP
      B: new BABYLON.Color3(0.08, 0.75, 1.0),  // Cian tecnológico
      C: new BABYLON.Color3(0.15, 0.88, 0.45), // Verde esmeralda
      D: new BABYLON.Color3(0.85, 0.25, 0.85), // Violeta
      E: new BABYLON.Color3(0.95, 0.75, 0.10), // Ámbar / Dorado
      F: new BABYLON.Color3(0.22, 0.85, 0.98), // Celeste / Cian claro
      G: new BABYLON.Color3(0.96, 0.72, 0.35), // Durazno / Ocre cálido
      H: new BABYLON.Color3(0.98, 0.90, 0.32), // Amarillo
      J: new BABYLON.Color3(0.58, 0.62, 0.96), // Lavanda / Azul violáceo
      K: new BABYLON.Color3(0.94, 0.58, 0.68), // Rosa malva
      L: new BABYLON.Color3(0.45, 0.90, 0.72), // Verde menta
      M: new BABYLON.Color3(0.96, 0.52, 0.78), // Rosado
    };
    const glowColor = glowColorMap[building] ?? new BABYLON.Color3(0.15, 0.88, 0.45);

    // Capa de resplandor (HighlightLayer)
    if (!this.highlightLayer && this.scene) {
      this.highlightLayer = new BABYLON.HighlightLayer('sedeBuildingHighlight', this.scene, {
        mainTextureRatio: 1,
        blurHorizontalSize: 1.5,
        blurVerticalSize: 1.5
      });
      this.highlightLayer.innerGlow = true;
      this.highlightLayer.outerGlow = true;
    }

    for (const mesh of meshes) {
      mesh.renderOverlay = true;
      mesh.overlayColor = glowColor;
      mesh.overlayAlpha = 0.32;
      mesh.renderOutline = true;
      mesh.outlineColor = glowColor;
      mesh.outlineWidth = 0.06;

      if (this.highlightLayer && mesh instanceof BABYLON.Mesh && mesh.getTotalVertices() > 0) {
        this.highlightLayer.addMesh(mesh, glowColor);
      }
    }

    // Efecto sutil de pulso / respiración luminosa mientras el cartel esté activo
    let pulseAngle = 0;
    this.highlightPulseObserver = this.scene.onBeforeRenderObservable.add(() => {
      pulseAngle += 0.05;
      const dynamicAlpha = 0.28 + 0.12 * Math.sin(pulseAngle);
      for (const m of this.highlightedBuildingMeshes) {
        m.overlayAlpha = dynamicAlpha;
      }
    });

    // Pequeño zoom in suave hacia el lugar seleccionado mientras el escenario sigue girando
    this.animateFocusOnBuildingInSede(building);
  }
  /**
   * Radio de cámara con el que el edificio cabe en pantalla. Se adapta al tamaño real del edificio y
   * a la forma de la pantalla (celular vertical vs. escritorio), con un mínimo y un máximo.
   */
  private getBuildingFocusRadius(building: BuildingId): number {
    if (!this.engine) return this.buildingFocusRadius;

    let min = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    let max = new BABYLON.Vector3(-Infinity, -Infinity, -Infinity);
    for (const m of this.getBuildingMeshesInSede(building)) {
      m.computeWorldMatrix(true);
      const bb = m.getBoundingInfo().boundingBox;
      min = BABYLON.Vector3.Minimize(min, bb.minimumWorld);
      max = BABYLON.Vector3.Maximize(max, bb.maximumWorld);
    }
    if (!isFinite(min.x) || !isFinite(max.x) || !isFinite(min.z) || !isFinite(max.z)) {
      return this.buildingFocusRadius;
    }

    const sphereRadius = 0.5 * Math.hypot(max.x - min.x, max.z - min.z);
    const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
    const halfV = (this.camera?.fov ?? 0.8) / 2;
    const halfH = Math.atan(Math.tan(halfV) * aspect);
    const fit = (sphereRadius * 0.85) / Math.sin(Math.min(halfV, halfH));

    return Math.max(this.buildingFocusMinRadius, Math.min(this.buildingFocusMaxRadius, fit));
  }
  /**
   * Realiza una transición suave hacia el edificio seleccionado (zoom in)
   * o restaura la vista general de la Sede (zoom out), manteniendo siempre
   * activa la rotación panorámica continua sin saltos ni cortes.
   */
  private animateFocusOnBuildingInSede(building: BuildingId | null, durationMs = 1000): void {
    if (!this.camera || !this.scene || this.isCameraTransitioning) return;

    const animId = this.beginCameraAnimation(false);

    const startTarget = this.camera.target.clone();
    const startRadius = this.camera.radius;

    let endTarget: BABYLON.Vector3;
    let endRadius: number;

    if (building) {
      const center = this.getBuildingCenterInSede(this.modelRoot, building);
      endTarget = center.clone();
      endRadius = this.getBuildingFocusRadius(building);
    } else {
      endTarget = this.defaultSedeTarget.clone();
      endRadius = this.defaultSedeRadius;
    }

    void this.runSceneAnimation(animId, durationMs, (progress) => {
      if (!this.camera) return;
      const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
      this.camera.target = BABYLON.Vector3.Lerp(startTarget, endTarget, eased);
      this.camera.radius = startRadius + (endRadius - startRadius) * eased;
      this.baseRadius = this.camera.radius;
    }, (completed) => {
      if (completed && this.camera) {
        this.camera.target = endTarget.clone();
        this.camera.radius = endRadius;
        this.baseRadius = endRadius;
      }
    });
  }

  /**
   * Apaga la iluminación del edificio seleccionado y restaura el aspecto original.
   */
  public clearBuildingHighlight(): void {
    if (this.highlightPulseObserver && this.scene) {
      this.scene.onBeforeRenderObservable.remove(this.highlightPulseObserver);
      this.highlightPulseObserver = null;
    }

    for (const mesh of this.highlightedBuildingMeshes) {
      mesh.renderOverlay = false;
      mesh.renderOutline = false;
    }
    this.highlightedBuildingMeshes = [];

    if (this.highlightLayer) {
      this.highlightLayer.removeAllMeshes();
    }
  }

  private getBuildingCenterInSede(sedeRoot: BABYLON.TransformNode | null = null, building: BuildingId): BABYLON.Vector3 {
    const regex = building === 'A'
      ? /^(?:a(?=[_\-\s]|_mm|$)|edificio[\s_\-]*a(?=[_\-\s]|$))|mesh121|group67|group66|edificioa|a1/i
      : building === 'B'
        ? /^(?:b(?=[_\-\s]|_mm|$)|edificio[\s_\-]*b(?=[_\-\s]|$))|mesh159|group77|group70|group69|edificiob|b1/i
        : building === 'C'
          ? /^(?:c(?=[_\-\s]|_mm|$)|edificio[\s_\-]*c(?=[_\-\s]|$))|mesh168|group82|group81|group80|edificioc|c1/i
          : building === 'D'
            ? /^(?:d(?=[_\-\s]|_mm|$)|edificio[\s_\-]*d(?=[_\-\s]|$))|mesh65|group37|group36|group35|edificiod|d1/i
            : building === 'E'
              ? /^(?:e(?=[_\-\s]|_mm|$)|edificio[\s_\-]*e(?=[_\-\s]|$))|edificioe|e1/i
              : /^$/;

    const bMeshes = this.getBuildingMeshesInSede(building, sedeRoot || undefined);
    if (bMeshes.length > 0) {
      let bMin = new BABYLON.Vector3(Infinity, Infinity, Infinity);
      let bMax = new BABYLON.Vector3(-Infinity, -Infinity, -Infinity);
      bMeshes.forEach(m => {
        m.computeWorldMatrix(true);
        const bbox = m.getBoundingInfo().boundingBox;
        bMin = BABYLON.Vector3.Minimize(bMin, bbox.minimumWorld);
        bMax = BABYLON.Vector3.Maximize(bMax, bbox.maximumWorld);
      });
      if (isFinite(bMin.x) && isFinite(bMax.x) && isFinite(bMin.z) && isFinite(bMax.z)) {
        return BABYLON.Vector3.Center(bMin, bMax);
      }
    }

    return this.buildingCentersInSede[building] ? this.buildingCentersInSede[building].clone() : new BABYLON.Vector3(31.2, 11.6, 25.5);
  }

  private async animateTransitionToSede(
    outgoingRoot: BABYLON.TransformNode | null,
    incomingRoot: BABYLON.TransformNode,
    originBuilding: BuildingId,
    animId: number
  ): Promise<void> {
    this.currentFocusedBuilding = null;
    this.clearBuildingHighlight();
    this.clearAccessPortals();
    if (!this.camera || !this.scene) {
      outgoingRoot?.dispose(false, true);
      return;
    }

    const buildingCenter = this.getBuildingCenterInSede(incomingRoot, originBuilding);
    const shiftX = buildingCenter.x;
    const shiftZ = buildingCenter.z;

    const incomingMeshes = incomingRoot.getChildMeshes(false);
    const outgoingMeshes = outgoingRoot ? outgoingRoot.getChildMeshes(false) : [];

    const baseIncomingX = incomingRoot.position.x;
    const baseIncomingY = incomingRoot.position.y;
    const baseIncomingZ = incomingRoot.position.z;
    const outgoingBaseScale = outgoingRoot ? outgoingRoot.scaling.clone() : new BABYLON.Vector3(1, 1, 1);

    // Posicionar la Sede alineando el edificio de origen en (0, 0, 0) donde está el interior saliente
    incomingRoot.position.x = baseIncomingX - shiftX;
    incomingRoot.position.z = baseIncomingZ - shiftZ;
    if (this.urbanContextRoot) {
      this.urbanContextRoot.position.set(-shiftX, 0, -shiftZ);
    }
    this.setUrbanContextVisible(true);

    incomingMeshes.forEach(m => { m.visibility = 0; });
    outgoingMeshes.forEach(m => { m.visibility = 1; });

    const startTarget = this.camera.target.clone();
    const startRadius = this.camera.radius;
    const startAlpha  = this.camera.alpha;
    const startBeta   = this.camera.beta;

    const endTarget   = BABYLON.Vector3.Zero();
    const endRadius   = 210;
    const endAlpha    = -Math.PI / 2;
    const endBeta     = 1.18;
    const diveRadius  = Math.min(36, Math.max(startRadius + 4, 30));
    const deltaAlpha  = this.shortestAngleDelta(startAlpha, endAlpha);

    const DURATION_MS = 1500;
    const P_EXIT = 0.48; // Disolución interior -> inmersión en Sede; luego retroceso aéreo simétrico

    const easeInOutCubic = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const easeInOutQuad = (t: number) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

    const completed = await this.runSceneAnimation(animId, DURATION_MS, (progress) => {
      if (!this.camera) return;

      if (progress <= P_EXIT) {
        const t = easeInOutQuad(progress / P_EXIT);
        if (incomingRoot && !incomingRoot.isDisposed()) {
          incomingRoot.position.x = baseIncomingX - shiftX;
          incomingRoot.position.z = baseIncomingZ - shiftZ;
        }
        if (this.urbanContextRoot) {
          this.urbanContextRoot.position.set(-shiftX, 0, -shiftZ);
        }

        this.camera.target = BABYLON.Vector3.Lerp(startTarget, endTarget, t);
        this.camera.radius = startRadius + (diveRadius - startRadius) * t;
        this.camera.alpha  = startAlpha + deltaAlpha * 0.25 * t;
        this.camera.beta   = startBeta + (endBeta - startBeta) * 0.25 * t;
        this.baseRadius    = this.camera.radius;

        const outVis = Math.max(0, 1 - t * 1.35);
        const inVis  = Math.min(1, t * 1.35);
        outgoingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = outVis; });
        incomingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = inVis; });

        const scaleFactor = 1.0 - 0.06 * t;
        if (outgoingRoot && !outgoingRoot.isDisposed()) {
          outgoingRoot.scaling.set(
            outgoingBaseScale.x * scaleFactor,
            outgoingBaseScale.y * scaleFactor,
            outgoingBaseScale.z * scaleFactor
          );
        }
      } else {
        const t = easeInOutCubic((progress - P_EXIT) / (1 - P_EXIT));
        const curShiftX = shiftX * (1 - t);
        const curShiftZ = shiftZ * (1 - t);

        if (incomingRoot && !incomingRoot.isDisposed()) {
          incomingRoot.position.x = baseIncomingX - curShiftX;
          incomingRoot.position.z = baseIncomingZ - curShiftZ;
        }
        if (this.urbanContextRoot) {
          this.urbanContextRoot.position.set(-curShiftX, 0, -curShiftZ);
        }

        this.camera.target = endTarget.clone();
        this.camera.radius = diveRadius + (endRadius - diveRadius) * t;
        this.camera.alpha  = startAlpha + deltaAlpha * (0.25 + 0.75 * t);
        this.camera.beta   = startBeta + (endBeta - startBeta) * (0.25 + 0.75 * t);
        this.baseRadius    = this.camera.radius;

        outgoingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = 0; });
        incomingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = 1; });
      }
    });

    if (this.urbanContextRoot) {
      this.urbanContextRoot.position.set(0, 0, 0);
    }
    if (incomingRoot && !incomingRoot.isDisposed()) {
      incomingRoot.position.x = baseIncomingX;
      incomingRoot.position.y = baseIncomingY;
      incomingRoot.position.z = baseIncomingZ;
      incomingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = 1; });
    }
    outgoingRoot?.dispose(false, true);
    this.clearGuideArrows();

    if (completed && this.camera) {
      this.camera.setTarget(endTarget);
      this.camera.radius = endRadius;
      this.camera.alpha  = this.normalizeAngle(endAlpha);
      this.camera.beta   = endBeta;
      this.baseRadius    = endRadius;
      this.zoomTime      = 0;
    }
  }

  private async animateTransitionFromSede(
    outgoingRoot: BABYLON.TransformNode | null,
    incomingRoot: BABYLON.TransformNode,
    targetBuilding: BuildingId,
    animId: number
  ): Promise<void> {
    this.currentFocusedBuilding = null;
    this.clearBuildingHighlight();
    this.clearAccessPortals();
    if (!this.camera || !this.scene) {
      outgoingRoot?.dispose(false, true);
      return;
    }

    const buildingCenter = outgoingRoot
      ? this.getBuildingCenterInSede(outgoingRoot, targetBuilding)
      : (this.buildingCentersInSede[targetBuilding] || new BABYLON.Vector3(31.2, 0, 25.5));

    const bldDef = this.buildingRegistry.getBuilding(targetBuilding);

    const incomingMeshes = incomingRoot.getChildMeshes(false);
    const outgoingMeshes = outgoingRoot ? outgoingRoot.getChildMeshes(false) : [];

    // Ocultar mallas del nuevo piso al inicio
    incomingMeshes.forEach(m => { m.visibility = 0; });
    outgoingMeshes.forEach(m => { m.visibility = 1; });

    // Destacar el edificio seleccionado en la maqueta de la Sede durante el vuelo de aproximación
    const targetBuildingMeshes = this.getBuildingMeshesInSede(targetBuilding, outgoingRoot);
    targetBuildingMeshes.forEach(m => {
      m.renderOverlay = true;
      m.overlayColor = new BABYLON.Color3(0.95, 0.45, 0.10);
      m.overlayAlpha = 0.35;
    });

    const outgoingStartX = outgoingRoot ? outgoingRoot.position.x : 0;
    const outgoingStartZ = outgoingRoot ? outgoingRoot.position.z : 0;

    const shiftX = buildingCenter.x;
    const shiftZ = buildingCenter.z;

    const startTarget = this.camera.target.clone();
    const startRadius = this.camera.radius;
    const startAlpha  = this.camera.alpha;
    const startBeta   = this.camera.beta;

    const endTarget   = BABYLON.Vector3.Zero();
    const endRadius   = bldDef?.cameraRadius ?? (targetBuilding === 'B' ? 36.4 : 28);
    const diveRadius  = Math.min(36, Math.max(endRadius + 6, 30));
    const endAlpha    = bldDef?.cameraBaseAlpha ?? (Math.PI / 4);
    const endBeta     = Math.PI / 3;
    const deltaAlpha  = this.shortestAngleDelta(startAlpha, endAlpha);

    const incomingBaseScale = incomingRoot.scaling.clone();
    const baseIncomingY = incomingRoot.position.y;

    const DURATION_MS = 1500;
    const P_DIVE = 0.52; // Momento de llegada al edificio exterior e inicio de revelación interior

    const easeInOutCubic = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const easeInOutQuad = (t: number) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

    const completed = await this.runSceneAnimation(animId, DURATION_MS, (progress) => {
      if (!this.camera) return;

      if (progress <= P_DIVE) {
        const t = easeInOutCubic(progress / P_DIVE);
        if (outgoingRoot && !outgoingRoot.isDisposed()) {
          outgoingRoot.position.x = outgoingStartX - shiftX * t;
          outgoingRoot.position.z = outgoingStartZ - shiftZ * t;
        }
        if (this.urbanContextRoot) {
          this.urbanContextRoot.position.set(-shiftX * t, 0, -shiftZ * t);
        }

        this.camera.target = BABYLON.Vector3.Lerp(startTarget, endTarget, t);
        this.camera.radius = startRadius + (diveRadius - startRadius) * t;
        this.camera.alpha  = startAlpha + deltaAlpha * 0.85 * t;
        this.camera.beta   = startBeta + (endBeta - startBeta) * 0.85 * t;
        this.baseRadius    = this.camera.radius;

        outgoingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = 1; });
        incomingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = 0; });
      } else {
        const t = easeInOutQuad((progress - P_DIVE) / (1 - P_DIVE));
        if (outgoingRoot && !outgoingRoot.isDisposed()) {
          outgoingRoot.position.x = outgoingStartX - shiftX;
          outgoingRoot.position.z = outgoingStartZ - shiftZ;
        }
        if (this.urbanContextRoot) {
          this.urbanContextRoot.position.set(-shiftX, 0, -shiftZ);
        }

        this.camera.target = endTarget.clone();
        this.camera.radius = diveRadius + (endRadius - diveRadius) * t;
        this.camera.alpha  = startAlpha + deltaAlpha * (0.85 + 0.15 * t);
        this.camera.beta   = startBeta + (endBeta - startBeta) * (0.85 + 0.15 * t);
        this.baseRadius    = this.camera.radius;

        const outVis = Math.max(0, 1 - t * 1.35);
        const inVis  = Math.min(1, t * 1.35);

        outgoingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = outVis; });
        incomingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = inVis; });

        const scaleFactor = 0.94 + 0.06 * t;
        if (incomingRoot && !incomingRoot.isDisposed()) {
          incomingRoot.scaling = new BABYLON.Vector3(
            incomingBaseScale.x * scaleFactor,
            incomingBaseScale.y * scaleFactor,
            incomingBaseScale.z * scaleFactor
          );
        }
      }
    });

    targetBuildingMeshes.forEach(m => { if (!m.isDisposed()) m.renderOverlay = false; });
    incomingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = 1; });
    if (incomingRoot && !incomingRoot.isDisposed()) {
      incomingRoot.scaling = incomingBaseScale.clone();
      incomingRoot.position.y = baseIncomingY;
    }
    if (this.urbanContextRoot) {
      this.urbanContextRoot.position.set(0, 0, 0);
    }
    if (completed) {
      this.setUrbanContextVisible(false);
    }
    outgoingRoot?.dispose(false, true);
    this.clearGuideArrows();

    if (completed && this.camera) {
      this.camera.setTarget(endTarget);
      this.camera.radius = endRadius;
      this.camera.alpha  = this.normalizeAngle(endAlpha);
      this.camera.beta   = endBeta;
      this.baseRadius    = endRadius;
    }
  }

  public async loadModel(modelName: string, building: BuildingId | boolean = 'A'): Promise<void> {
    if (!this.scene) return;

    const buildingId: BuildingId = typeof building === 'boolean' ? (building ? 'B' : 'A') : building;

    // Si es el mismo modelo ya cargado, no recargar: conservar escena y cámara intactas.
    const isSameModel = modelName === this.currentFloorModel && buildingId === this.currentBuilding && this.modelRoot !== null;
    if (isSameModel) {
      return;
    }

    this.activeTransitionId++;
    this.isCameraTransitioning = false;
    this.beginCameraAnimation(false);
    if (this.urbanContextRoot) {
      this.urbanContextRoot.position.set(0, 0, 0);
    }
    this.currentFloorModel = modelName;
    this.currentBuilding = buildingId;
    this.clearBuildingHighlight();
    this.clearAccessPortals();

    if (this.modelRoot) {
      this.modelRoot.dispose(false, true);
      this.modelRoot = null;
    }

    // Disponer cualquier malla previa que no sea skybox o marcador
    this.scene.meshes.slice().forEach(mesh => {
      if (mesh.name !== 'skyBox' && mesh.name !== 'cartoGround' && !mesh.name.startsWith('ctx_') && !mesh.name.startsWith('tree_') && mesh.name !== 'ground' && !mesh.name.startsWith('dest')) {
        mesh.dispose();
      }
    });

    this.clearGuideArrows();
    this.clearDestinationMarker();

    const newRoot = await this.buildModelRoot(modelName, buildingId);
    if (!newRoot) return;

    // Limpiar por si otra llamada asíncrona dejó un modelRoot durante la espera
    if (this.modelRoot) {
      this.modelRoot.dispose(false, true);
    }
    this.modelRoot = newRoot;

    const isSedeCurrent = this.isSedeModelName(modelName, buildingId);
    this.setUrbanContextVisible(isSedeCurrent);

    if (this.camera && this.modelRoot) {
      const isSede = this.isSedeModelName(modelName, buildingId);
      if (isSede) {
        this.camera.setTarget(BABYLON.Vector3.Zero());
        this.camera.radius = 210;
        this.camera.alpha  = -Math.PI / 2;
        this.camera.beta   = 1.18;
        this.baseRadius    = 210;
        this.zoomTime      = 0;
      } else {
        const bldDef = this.buildingRegistry.getBuilding(buildingId);
        this.camera.setTarget(BABYLON.Vector3.Zero());
        this.camera.radius = bldDef?.cameraRadius ?? (buildingId === 'B' ? 36.4 : 28);
        this.baseRadius    = this.camera.radius;
      }
    }

    this.clearAccessPortals();
    if (!isSedeCurrent) {
      this.renderAccessPortals(buildingId, modelName);
    }
  }

  /**
   * Determina si un nombre de modelo corresponde al modelo de la Sede.
   */
  private isSedeModelName(modelName: string, buildingId: BuildingId): boolean {
    return buildingId === 'S' ||
      modelName === 'Instituto3D-color.obj' ||
      modelName.includes('Instituto3D') ||
      modelName === 'INSTITUTO EN 3D.obj' ||
      modelName === 'INSTITUTO CON LETRAS CON BASE FORMATO SKP.obj' ||
      modelName === 'MODELO_INACAP_FIXED.obj';
  }

  /**
   * Carga el archivo OBJ, crea el TransformNode raíz, asigna materiales y ajusta escala/posición.
   * Devuelve el nodo raíz listo para ser posicionado en escena, o null si falla.
   * No toca this.modelRoot ni limpia la escena: es responsabilidad del llamador.
   */
  private async buildModelRoot(modelName: string, buildingId: BuildingId): Promise<BABYLON.TransformNode | null> {
    if (!this.scene) return null;

    const isSede = this.isSedeModelName(modelName, buildingId);
    const bldDef = this.buildingRegistry.getBuilding(buildingId);
    const floorDef = this.buildingRegistry.getFloor(buildingId, modelName);

    let rootUrl = floorDef?.modelDir;
    if (!rootUrl || rootUrl === '/assets/3d-models/') {
      rootUrl = isSede ? '/assets/3d-models/sede/' : `/assets/3d-models/Edificio ${buildingId}/`;
    }

    let result: BABYLON.ISceneLoaderAsyncResult;
    try {
      result = await BABYLON.SceneLoader.ImportMeshAsync(
        '',
        encodeURI(rootUrl),
        encodeURI(modelName),
        this.scene
      );
    } catch (err) {
      console.error(`Error al cargar modelo 3D (${rootUrl}${modelName}):`, err);
      return null;
    }

    if (!result || result.meshes.length === 0) return null;

    const allNodes = new BABYLON.TransformNode('modelRoot', this.scene);

    if (bldDef) {
      allNodes.rotation = new BABYLON.Vector3(bldDef.rotation.x, bldDef.rotation.y, bldDef.rotation.z);
      if (bldDef.scale) {
        allNodes.scaling = new BABYLON.Vector3(bldDef.scale.x, bldDef.scale.y, bldDef.scale.z);
      }
    } else {
      allNodes.rotation = isSede
        ? new BABYLON.Vector3(0, -Math.PI / 2, 0)
        : new BABYLON.Vector3(-Math.PI / 2, Math.PI, 0);
    }

    let currentGroupName = '';
    let subIndex = 0;
    result.meshes.forEach((mesh, index) => {
      mesh.isVisible = true;
      mesh.parent = allNodes;
      mesh.isPickable = true;
      mesh.checkCollisions = true;

      if (isSede) {
        if (mesh.name && !mesh.name.startsWith('mesh_mm') && mesh.name !== 'default') {
          currentGroupName = mesh.name;
          subIndex = 0;
        } else if (currentGroupName) {
          subIndex++;
          mesh.name = `${currentGroupName}_mm${subIndex}`;
        }
        mesh.metadata = { ...(mesh.metadata || {}), buildingGroup: currentGroupName };
      }

      // 1. Ocultar la base sólida de la maqueta de SketchUp (53 caras que encajonan de Y=-2832 a Y=+52)
      // para que no encajone el nivel subterráneo ni tape el patio inferior desde vistas laterales
      const isBaseMaqueta =
        mesh.name.toLowerCase().includes('base_maqueta') ||
        (mesh.material && (mesh.material as any).name?.toLowerCase().includes('base_maqueta'));

      if (isBaseMaqueta) {
        mesh.isVisible = false;
        mesh.visibility = 0;
        mesh.isPickable = false;
        mesh.checkCollisions = false;
        return;
      }

      // 2. Suelo del campus ("Piso"): visible en gris pavimento arquitectónico neutro (Color3(0.40, 0.40, 0.40))
      // Las 253 caras superiores que tapaban el patio inglés del piso -1 han sido retiradas de la geometría,
      // permitiendo ver el piso -1 al aire libre mientras el suelo del campus es plenamente visible en gris.
      const isPisoMesh =
        currentGroupName.toLowerCase() === 'piso' ||
        mesh.name.toLowerCase().startsWith('piso');

      if (isSede && isPisoMesh) {
        mesh.isVisible = true;
        mesh.visibility = 1;
        mesh.isPickable = false;
        mesh.checkCollisions = false;

        const pisoMat = new BABYLON.StandardMaterial(`sedePisoMat_${index}`, this.scene!);
        pisoMat.diffuseColor = new BABYLON.Color3(0.44, 0.46, 0.49); // Gris pavimento equilibrado
        pisoMat.specularColor = new BABYLON.Color3(0.02, 0.02, 0.02);
        pisoMat.ambientColor = new BABYLON.Color3(0.06, 0.06, 0.06);
        pisoMat.emissiveColor = new BABYLON.Color3(0, 0, 0);
        pisoMat.backFaceCulling = false;
        mesh.material = pisoMat;
        return;
      }

      if (!mesh.material) {
        const defaultMat = new BABYLON.StandardMaterial(`defaultMat_${index}`, this.scene!);
        defaultMat.diffuseColor = new BABYLON.Color3(0.50, 0.50, 0.50);
        mesh.material = defaultMat;
      }

      const material: any = mesh.material;
      if (material) {
        const matName = (material.name || '').toLowerCase();
        // Garantizar que todo el suelo del nivel 1 (interiores, exteriores, canchas y patios) sea gris pavimento diurno equilibrado
        if (isSede && (matName.includes('piso') || matName.includes('suelo') || matName.includes('pavimento') || matName.includes('hormigon'))) {
          material.diffuseColor = new BABYLON.Color3(0.44, 0.46, 0.49); // Mismo gris pavimento sede
        }
        if (isSede && (matName.includes('cancha_azul') || matName.includes('cancha_coral'))) {
          material.diffuseColor = new BABYLON.Color3(0.40, 0.42, 0.45); // Gris pavimento deportivo
        }
        if (isSede && matName.includes('patio_menta')) {
          material.diffuseColor = new BABYLON.Color3(0.44, 0.46, 0.49); // Gris pavimento patio
        }
        if (isSede && matName.includes('vidrio_turquesa')) {
          material.diffuseColor = new BABYLON.Color3(0.28, 0.32, 0.36); // Acristalamiento antirreflejo
        }

        material.emissiveColor = new BABYLON.Color3(0, 0, 0);
        if ('specularColor' in material) material.specularColor = new BABYLON.Color3(0.03, 0.03, 0.03);
        if ('ambientColor'  in material) material.ambientColor  = new BABYLON.Color3(0.06, 0.06, 0.06);
        if ('metallic'      in material) material.metallic      = 0;
        if ('roughness'     in material) material.roughness     = Math.min(1, Math.max(material.roughness ?? 1, 0.90));
        if ('specularPower' in material) material.specularPower = 8;
        material.backFaceCulling = false;
      }
    });

    // Ajustar escala y centrar
    const bounds     = allNodes.getHierarchyBoundingVectors(true);
    const size       = BABYLON.Vector3.Distance(bounds.min, bounds.max);
    const targetSize = isSede ? 210 : 25;

    if (size > 0) {
      const scale = targetSize / size;
      allNodes.scaling = new BABYLON.Vector3(scale, scale, scale);

      const scaledBounds = allNodes.getHierarchyBoundingVectors(true);
      const centerX = (scaledBounds.min.x + scaledBounds.max.x) / 2;
      const centerZ = (scaledBounds.min.z + scaledBounds.max.z) / 2;

      allNodes.position.x = -centerX;
      // En la Sede, el punto más bajo (scaledBounds.min.y) corresponde al subterráneo (Piso -1 / Patio Inferior).
      // El nivel de suelo real de la calle y accesos está en Y=52.4 (raw).
      // Alineamos Y para que el nivel de suelo del campus quede en Y=0.0 sobre la calle,
      // evitando que el edificio flote 5 metros en el aire mientras Piso -1 queda bajo tierra.
      allNodes.position.y = isSede ? -(52.4 * scale) : -scaledBounds.min.y;
      allNodes.position.z = -centerZ;
    }

    return allNodes;
  }

  /**
   * Cambia de modelo con animación fluida y continua de deslizamiento vertical que da
   * la sensación orgánica de subir o bajar un piso, desvaneciendo suavemente el piso
   * saliente mientras el nuevo se posiciona armónicamente.
   *
   * @param modelName   Nombre del archivo .obj del nuevo piso.
   * @param building    Edificio destino.
   * @param direction   'up'   → nuevo piso entra desde arriba, el actual sale hacia abajo.
   *                    'down' → nuevo piso entra desde abajo, el actual sale hacia arriba.
   */
  public async loadModelWithTransition(
    modelName: string,
    building: BuildingId | boolean = 'A',
    direction: 'up' | 'down' | 'left' | 'right' | 'lateral-right' | 'lateral-left' = 'up',
    connectorOut?: { x: number; y: number; z: number },
    connectorIn?: { x: number; y: number; z: number }
  ): Promise<void> {
    if (!this.scene) return;

    const buildingId: BuildingId = typeof building === 'boolean' ? (building ? 'B' : 'A') : building;

    const isSameModel = modelName === this.currentFloorModel && buildingId === this.currentBuilding && this.modelRoot !== null;
    if (isSameModel) return;

    const transitionId = ++this.activeTransitionId;
    const animId = this.beginCameraAnimation(true);

    // Capturar el estado ANTERIOR antes de sobrescribir
    const prevBuilding = this.currentBuilding;
    const prevFloor    = this.currentFloorModel;
    const isSede  = this.isSedeModelName(modelName, buildingId);
    const wasSede = this.isSedeModelName(prevFloor, prevBuilding);

    this.currentFloorModel = modelName;
    this.currentBuilding   = buildingId;
    this.clearBuildingHighlight();
    this.clearAccessPortals();
    this.clearDestinationMarker();
    this.clearGuideArrows();

    // El modelo saliente se conserva vivo durante la animación
    const outgoingRoot = this.modelRoot;
    this.modelRoot = null;

    try {
      // Cargar el nuevo modelo (centrado, materiales aplicados)
      const incomingRoot = await this.buildModelRoot(modelName, buildingId);
      if (this.activeTransitionId !== transitionId) {
        incomingRoot?.dispose(false, true);
        outgoingRoot?.dispose(false, true);
        return;
      }
      if (!incomingRoot) {
        outgoingRoot?.dispose(false, true);
        this.clearGuideArrows();
        return;
      }

      if (this.modelRoot && this.modelRoot !== incomingRoot) {
        this.modelRoot.dispose(false, true);
      }
      this.modelRoot = incomingRoot;

      // ── Ocultar el escenario urbano al entrar a pisos interiores ──
      this.setUrbanContextVisible(isSede);

      // ── Transición especial hacia la SEDE (Zoom-out simétrico desde el edificio de origen) ──
      if (isSede && !wasSede && /^[A-HJ-M]$/i.test(prevBuilding)) {
        await this.animateTransitionToSede(outgoingRoot, incomingRoot, prevBuilding, animId);
        return;
      }

      // ── Transición especial desde la SEDE hacia un edificio (Zoom-in simétrico hacia el pasillo) ──
      if (wasSede && !isSede && /^[A-HJ-M]$/i.test(buildingId)) {
        await this.animateTransitionFromSede(outgoingRoot, incomingRoot, buildingId, animId);
        this.clearAccessPortals();
        this.renderAccessPortals(buildingId, modelName);
        return;
      }

      // ── Preparar animación: Unión por Accesos (Horizontal) o Elevador Vertical ──
      const isLateral = direction === 'left' || direction === 'right' || direction === 'lateral-right' || direction === 'lateral-left';

      const OFFSET_Y = 26;
      const GAP_Y    = 4.2;

      const incomingBaseY = incomingRoot.position.y;
      const outgoingBaseY = outgoingRoot ? outgoingRoot.position.y : 0;
      const incomingBaseX = incomingRoot.position.x;
      const outgoingBaseX = outgoingRoot ? outgoingRoot.position.x : 0;
      const incomingBaseZ = incomingRoot.position.z;
      const outgoingBaseZ = outgoingRoot ? outgoingRoot.position.z : 0;

      // Resolver conectores efectivos (propios o fallback geométrico) para unir edificios por sus accesos
      const resolveConnectorFallback = (fromBld: BuildingId, toBld: BuildingId, floorRef: string) => {
        const pNum = (floorRef || '').replace(/\D/g, '') || '1';
        if (fromBld === 'A' && toBld === 'B') {
          return {
            x: pNum === '3' ? 11.55 : pNum === '2' ? 11.60 : 11.65,
            y: pNum === '3' ? 0.86 : pNum === '2' ? 0.41 : 0.05,
            z: pNum === '3' ? -0.11 : pNum === '2' ? 0.51 : 0.64
          };
        }
        if (fromBld === 'B' && toBld === 'A') {
          return {
            x: pNum === '3' ? -0.10 : pNum === '2' ? -3.50 : -5.20,
            y: pNum === '3' ? 0.86 : pNum === '2' ? 0.41 : 0.05,
            z: pNum === '3' ? -8.70 : pNum === '2' ? -2.70 : -1.90
          };
        }
        if (fromBld === 'C' && toBld === 'D') return { x: -2.40, y: 0.05, z: -2.20 };
        if (fromBld === 'D' && toBld === 'C') return { x: -0.05, y: 0.05, z: 11.10 };
        if (fromBld === 'C' && toBld === 'E') return { x: -3.16034, y: 0.14691, z: 1.64631 };
        if (fromBld === 'E' && toBld === 'C') return { x: -10.25782, y: 0.28873, z: 0.55078 };
        return undefined;
      };

      // Estado inicial y destino de cámara (calculado antes para sincronizar giros de acople 180°)
      const camStartTarget = this.camera ? this.camera.target.clone() : BABYLON.Vector3.Zero();
      const camStartRadius = this.camera ? this.camera.radius : 28;
      const camStartAlpha  = this.camera ? this.camera.alpha : Math.PI / 4;
      const camStartBeta   = this.camera ? this.camera.beta : Math.PI / 3;

      const bldDef = this.buildingRegistry.getBuilding(buildingId);
      const camEndTarget = BABYLON.Vector3.Zero();
      const camEndRadius = isSede ? 210 : (bldDef?.cameraRadius ?? (buildingId === 'B' ? 36.4 : 28));
      const camEndAlpha  = isSede ? -Math.PI / 2 : (bldDef?.cameraBaseAlpha ?? (Math.PI / 4));
      const camEndBeta   = isSede ? 1.18 : Math.PI / 3;
      const camDeltaAlpha = this.shortestAngleDelta(camStartAlpha, camEndAlpha);

      const effOut = isLateral ? (connectorOut ?? resolveConnectorFallback(prevBuilding, buildingId, prevFloor)) : undefined;
      const effIn  = isLateral ? (connectorIn  ?? resolveConnectorFallback(buildingId, prevBuilding, modelName)) : undefined;

      const rotateXZ = (x: number, z: number, yaw: number) => {
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        return { x: x * c + z * s, z: -x * s + z * c };
      };

      // Calcular el ángulo de acople (dockYaw) según la unión real en el campus o por menor solapamiento
      let dockYaw = 0;
      if (isLateral) {
        const piSynced = camDeltaAlpha >= 0 ? Math.PI : -Math.PI;
        if (prevBuilding === 'A' && buildingId === 'B') {
          dockYaw = Math.PI / 2;
        } else if (prevBuilding === 'B' && buildingId === 'A') {
          dockYaw = -Math.PI / 2;
        } else if (prevBuilding === 'C' && buildingId === 'D') {
          dockYaw = Math.PI / 2;
        } else if (prevBuilding === 'D' && buildingId === 'C') {
          dockYaw = -Math.PI / 2;
        } else if ((prevBuilding === 'C' && buildingId === 'E') || (prevBuilding === 'E' && buildingId === 'C')) {
          dockYaw = piSynced;
        } else if (effOut && effIn && outgoingRoot) {
          const outB = outgoingRoot.getHierarchyBoundingVectors(true);
          const inB  = incomingRoot.getHierarchyBoundingVectors(true);
          const inCorners = [
            { x: inB.min.x, z: inB.min.z },
            { x: inB.max.x, z: inB.min.z },
            { x: inB.max.x, z: inB.max.z },
            { x: inB.min.x, z: inB.max.z }
          ];
          const candidates = [0, Math.PI / 2, -Math.PI / 2, piSynced];
          let bestOverlap = Infinity;
          for (const cand of candidates) {
            const rotIn = rotateXZ(effIn.x, effIn.z, cand);
            const dx = effOut.x - rotIn.x;
            const dz = effOut.z - rotIn.z;
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
            for (const pt of inCorners) {
              const rp = rotateXZ(pt.x, pt.z, cand);
              const wx = rp.x + dx;
              const wz = rp.z + dz;
              if (wx < minX) minX = wx;
              if (wx > maxX) maxX = wx;
              if (wz < minZ) minZ = wz;
              if (wz > maxZ) maxZ = wz;
            }
            const ovX = Math.max(0, Math.min(outB.max.x, maxX) - Math.max(outB.min.x, minX));
            const ovZ = Math.max(0, Math.min(outB.max.z, maxZ) - Math.max(outB.min.z, minZ));
            const overlapArea = ovX * ovZ;
            if (overlapArea + 0.5 < bestOverlap) {
              bestOverlap = overlapArea;
              dockYaw = cand;
            }
          }
        }
      }

      const isAB = (prevBuilding === 'A' && buildingId === 'B') || (prevBuilding === 'B' && buildingId === 'A');
      const EXTRA_APPROACH = isAB ? 12.0 : 8.5;
      let dockX = 0;
      let dockZ = 0;
      let dirX = (direction === 'right' || direction === 'lateral-right') ? 1 : -1;
      let dirZ = 0;

      if (isLateral) {
        if (effOut && effIn) {
          const rotIn = rotateXZ(effIn.x, effIn.z, dockYaw);

          // Alinear ambos edificios por sus coordenadas de acceso
          dockX = effOut.x - rotIn.x;
          dockZ = effOut.z - rotIn.z;

          if (isAB) {
            const dockDist = Math.hypot(dockX, dockZ);
            if (dockDist > 0.5) {
              dirX = dockX / dockDist;
              dirZ = dockZ / dockDist;
            }
          } else {
            // En C<->D y C<->E, acercar en línea recta sobre el eje cardinal del acceso y evitar que los cuerpos se introduzcan entre sí
            if (Math.abs(dockX) >= Math.abs(dockZ)) {
              dirX = dockX >= 0 ? 1 : -1;
              dirZ = 0;
            } else {
              dirX = 0;
              dirZ = dockZ >= 0 ? 1 : -1;
            }

            if (outgoingRoot) {
              // Medir colisión real sobre la banda de contacto (ignorando placas generales o alas lejanas)
              const getTightWallBounds = (
                rootNode: BABYLON.TransformNode,
                yaw: number,
                bandMin?: number,
                bandMax?: number,
                filterByZ = true
              ) => {
                const fullB = rootNode.getHierarchyBoundingVectors(true);
                const totalW = fullB.max.x - fullB.min.x;
                const totalD = fullB.max.z - fullB.min.z;
                let rMinX = Infinity, rMaxX = -Infinity, rMinZ = Infinity, rMaxZ = -Infinity;
                let matched = 0;

                for (const m of rootNode.getChildMeshes(false)) {
                  const mb = m.getHierarchyBoundingVectors(true);
                  const mw = mb.max.x - mb.min.x;
                  const md = mb.max.z - mb.min.z;
                  if (mw < 0.01 && md < 0.01) continue;
                  // Ignorar losas envolventes globales (ej. piso completo) y listones delgados < 0.25
                  if (mw > totalW * 0.88 && md > totalD * 0.88) continue;
                  if (mw < 0.25 || md < 0.25) continue;

                  const corners = [
                    { x: mb.min.x, z: mb.min.z },
                    { x: mb.max.x, z: mb.min.z },
                    { x: mb.max.x, z: mb.max.z },
                    { x: mb.min.x, z: mb.max.z }
                  ];
                  let mMinX = Infinity, mMaxX = -Infinity, mMinZ = Infinity, mMaxZ = -Infinity;
                  for (const pt of corners) {
                    const rp = rotateXZ(pt.x, pt.z, yaw);
                    if (rp.x < mMinX) mMinX = rp.x;
                    if (rp.x > mMaxX) mMaxX = rp.x;
                    if (rp.z < mMinZ) mMinZ = rp.z;
                    if (rp.z > mMaxZ) mMaxZ = rp.z;
                  }
                  if (bandMin !== undefined && bandMax !== undefined) {
                    const overlapsBand = filterByZ
                      ? (mMaxZ >= bandMin - 0.15 && mMinZ <= bandMax + 0.15)
                      : (mMaxX >= bandMin - 0.15 && mMinX <= bandMax + 0.15);
                    if (!overlapsBand) continue;
                  }
                  if (mMinX < rMinX) rMinX = mMinX;
                  if (mMaxX > rMaxX) rMaxX = mMaxX;
                  if (mMinZ < rMinZ) rMinZ = mMinZ;
                  if (mMaxZ > rMaxZ) rMaxZ = mMaxZ;
                  matched++;
                }

                if (matched === 0) {
                  const corners = [
                    { x: fullB.min.x, z: fullB.min.z },
                    { x: fullB.max.x, z: fullB.min.z },
                    { x: fullB.max.x, z: fullB.max.z },
                    { x: fullB.min.x, z: fullB.max.z }
                  ];
                  for (const pt of corners) {
                    const rp = rotateXZ(pt.x, pt.z, yaw);
                    if (rp.x < rMinX) rMinX = rp.x;
                    if (rp.x > rMaxX) rMaxX = rp.x;
                    if (rp.z < rMinZ) rMinZ = rp.z;
                    if (rp.z > rMaxZ) rMaxZ = rp.z;
                  }
                }
                return { minX: rMinX, maxX: rMaxX, minZ: rMinZ, maxZ: rMaxZ };
              };

              const outBase = getTightWallBounds(outgoingRoot, 0);
              const inBand = dirX !== 0
                ? getTightWallBounds(incomingRoot, dockYaw, outBase.minZ - dockZ, outBase.maxZ - dockZ, true)
                : getTightWallBounds(incomingRoot, dockYaw, outBase.minX - dockX, outBase.maxX - dockX, false);
              const curMinX = inBand.minX + dockX, curMaxX = inBand.maxX + dockX;
              const curMinZ = inBand.minZ + dockZ, curMaxZ = inBand.maxZ + dockZ;
              const outBand = dirX !== 0
                ? getTightWallBounds(outgoingRoot, 0, curMinZ, curMaxZ, true)
                : getTightWallBounds(outgoingRoot, 0, curMinX, curMaxX, false);

              const ovX = Math.min(outBand.maxX, curMaxX) - Math.max(outBand.minX, curMinX);
              const ovZ = Math.min(outBand.maxZ, curMaxZ) - Math.max(outBand.minZ, curMinZ);
              if (ovX > 0.02 && ovZ > 0.02) {
                const pushDist = dirX !== 0
                  ? (dirX > 0 ? outBand.maxX - curMinX : curMaxX - outBand.minX)
                  : (dirZ > 0 ? outBand.maxZ - curMinZ : curMaxZ - outBand.minZ);
                if (pushDist > 0) {
                  const clearance = pushDist + 0.12;
                  dockX += dirX * clearance;
                  dockZ += dirZ * clearance;
                }
              }
            }
          }
        } else {
          const bldPrev = this.buildingRegistry.getBuilding(prevBuilding);
          const bldNext = this.buildingRegistry.getBuilding(buildingId);
          if (bldPrev && bldNext && prevBuilding !== buildingId) {
            const rawDx = bldNext.center.x - bldPrev.center.x;
            const rawDz = bldNext.center.z - bldPrev.center.z;
            const rawDist = Math.hypot(rawDx, rawDz);
            if (rawDist > 1.0) {
              dirX = rawDx / rawDist;
              dirZ = rawDz / rawDist;
            }
          }
          dockX = dirX * 32.0;
          dockZ = dirZ * 32.0;
        }
      }

      const startX = dockX + dirX * EXTRA_APPROACH;
      const startZ = dockZ + dirZ * EXTRA_APPROACH;
      const exitX  = -dockX - dirX * EXTRA_APPROACH;
      const exitZ  = -dockZ - dirZ * EXTRA_APPROACH;

      // Carriers en el mundo para desplazar y pivotar sin alterar la rotación/centrado interno de cada .obj
      const incomingCarrier = new BABYLON.TransformNode('incomingTransitionCarrier', this.scene);
      incomingRoot.parent = incomingCarrier;

      let outgoingCarrier: BABYLON.TransformNode | null = null;
      const arrowMeshes = this.guideArrowMeshes.slice();
      if (outgoingRoot) {
        outgoingCarrier = new BABYLON.TransformNode('outgoingTransitionCarrier', this.scene);
        outgoingRoot.parent = outgoingCarrier;
        arrowMeshes.forEach(m => { if (!m.isDisposed()) m.parent = outgoingCarrier; });
      }

      let incomingStartY = incomingBaseY;
      let meetY = incomingBaseY;
      let outgoingExitY = outgoingBaseY;

      if (isLateral) {
        incomingCarrier.position.set(startX, 0, startZ);
        incomingCarrier.rotation.y = dockYaw;
      } else {
        incomingStartY = direction === 'up' ? incomingBaseY + OFFSET_Y : incomingBaseY - OFFSET_Y;
        meetY          = direction === 'up' ? outgoingBaseY + GAP_Y   : outgoingBaseY - GAP_Y;
        outgoingExitY  = direction === 'up' ? outgoingBaseY - OFFSET_Y : outgoingBaseY + OFFSET_Y;

        incomingRoot.position.x = incomingBaseX;
        incomingRoot.position.z = incomingBaseZ;
        incomingRoot.position.y = incomingStartY;
      }

      const incomingMeshes = incomingRoot.getChildMeshes(false);
      const outgoingMeshes = outgoingRoot ? outgoingRoot.getChildMeshes(false) : [];

      incomingMeshes.forEach(m => { m.visibility = 0; });

      const junctionFocusTarget = (isLateral && effOut)
        ? (isAB
            ? new BABYLON.Vector3(effOut.x * 0.50, 0, effOut.z * 0.50)
            : new BABYLON.Vector3(dockX * 0.38, 0, dockZ * 0.38))
        : BABYLON.Vector3.Zero();
      const dockCamRadius = Math.max(camStartRadius, camEndRadius) + (isAB ? 12.0 : 26.0);

      const DURATION_MS = isLateral ? 2450 : 2200;
      const P1 = isLateral ? 0.34 : 0.40;
      const P2 = isLateral ? 0.52 : 0.48;

      const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);
      const easeInOutQuad = (t: number): number =>
        t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

      try {
        const completed = await this.runSceneAnimation(animId, DURATION_MS, (raw) => {
          let incomingAlpha: number;
          let outgoingAlpha: number;

          if (isLateral) {
            let carrierInX: number;
            let carrierInZ: number;
            let carrierInYaw: number;
            let carrierOutX: number;
            let carrierOutZ: number;

            if (raw <= P1) {
              const t = easeOutCubic(raw / P1);
              carrierInX   = startX + (dockX - startX) * t;
              carrierInZ   = startZ + (dockZ - startZ) * t;
              carrierInYaw = dockYaw;
              carrierOutX  = 0;
              carrierOutZ  = 0;
              incomingAlpha = isAB
                ? Math.min(1, t * 2.1)
                : Math.max(0, Math.min(1, (raw - P1 * 0.14) / (P1 * 0.52)));
              outgoingAlpha = 1;
            } else if (raw <= P2) {
              // Momento de acople exacto acceso con acceso entre ambos edificios
              carrierInX    = dockX;
              carrierInZ    = dockZ;
              carrierInYaw  = dockYaw;
              carrierOutX   = 0;
              carrierOutZ   = 0;
              incomingAlpha = 1;
              outgoingAlpha = 1;
            } else {
              const localProgress = (raw - P2) / (1 - P2);
              const tDisplace     = easeInOutQuad(localProgress);

              carrierInX    = dockX * (1 - tDisplace);
              carrierInZ    = dockZ * (1 - tDisplace);
              carrierInYaw  = dockYaw * (1 - tDisplace);
              carrierOutX   = exitX * tDisplace;
              carrierOutZ   = exitZ * tDisplace;
              incomingAlpha = 1;
              outgoingAlpha = Math.max(0, 1 - localProgress * 1.35);
            }

            if (!incomingCarrier.isDisposed()) {
              incomingCarrier.position.set(carrierInX, 0, carrierInZ);
              incomingCarrier.rotation.y = carrierInYaw;
            }
            if (outgoingCarrier && !outgoingCarrier.isDisposed()) {
              outgoingCarrier.position.set(carrierOutX, 0, carrierOutZ);
            }
          } else {
            let incomingY: number;
            let outgoingY: number;

            if (raw <= P1) {
              const t = easeOutCubic(raw / P1);
              incomingY     = incomingStartY + (meetY - incomingStartY) * t;
              outgoingY     = outgoingBaseY;
              incomingAlpha = Math.min(1, t * 1.25);
              outgoingAlpha = 1;
            } else if (raw <= P2) {
              incomingY     = meetY;
              outgoingY     = outgoingBaseY;
              incomingAlpha = 1;
              outgoingAlpha = 1;
            } else {
              const localProgress = (raw - P2) / (1 - P2);
              const tExit         = easeInOutQuad(localProgress);
              incomingY     = meetY + (incomingBaseY - meetY) * localProgress;
              outgoingY     = outgoingBaseY + (outgoingExitY - outgoingBaseY) * tExit;
              incomingAlpha = 1;
              outgoingAlpha = Math.max(0, 1 - localProgress);
            }

            if (incomingRoot && !incomingRoot.isDisposed()) {
              incomingRoot.position.set(incomingBaseX, incomingY, incomingBaseZ);
            }
            if (outgoingRoot && !outgoingRoot.isDisposed()) {
              outgoingRoot.position.set(outgoingBaseX, outgoingY, outgoingBaseZ);
            }
          }

          incomingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = incomingAlpha; });
          outgoingMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = outgoingAlpha; });
          arrowMeshes.forEach(m => { if (!m.isDisposed()) m.visibility = outgoingAlpha; });

          // Etapa 1 (0..P2): cámara fija en vista origen con leve encuadre hacia la unión; Etapa 2 (P2..1): enfoca y centra el edificio entrante
          if (this.camera) {
            if (isLateral) {
              if (raw <= P1) {
                const tApproach = easeOutCubic(raw / P1);
                const tZoom = isAB ? tApproach : easeOutCubic(Math.min(1, raw / (P1 * 0.62)));
                this.camera.target = BABYLON.Vector3.Lerp(camStartTarget, junctionFocusTarget, tZoom);
                this.camera.radius = camStartRadius + (dockCamRadius - camStartRadius) * tZoom;
                this.camera.alpha  = camStartAlpha;
                this.camera.beta   = camStartBeta;
              } else if (raw <= P2) {
                this.camera.target = junctionFocusTarget.clone();
                this.camera.radius = dockCamRadius;
                this.camera.alpha  = camStartAlpha;
                this.camera.beta   = camStartBeta;
              } else {
                const tFocus = easeInOutQuad((raw - P2) / (1 - P2));
                this.camera.target = BABYLON.Vector3.Lerp(junctionFocusTarget, camEndTarget, tFocus);
                this.camera.radius = dockCamRadius + (camEndRadius - dockCamRadius) * tFocus;
                this.camera.alpha  = camStartAlpha + camDeltaAlpha * tFocus;
                this.camera.beta   = camStartBeta + (camEndBeta - camStartBeta) * tFocus;
              }
            } else {
              const camT = easeInOutQuad(raw);
              this.camera.target = BABYLON.Vector3.Lerp(camStartTarget, camEndTarget, camT);
              this.camera.radius = camStartRadius + (camEndRadius - camStartRadius) * camT;
              this.camera.alpha  = camStartAlpha + camDeltaAlpha * camT;
              this.camera.beta   = camStartBeta + (camEndBeta - camStartBeta) * camT;
            }
            this.baseRadius = this.camera.radius;
          }
        });

        if (incomingRoot && !incomingRoot.isDisposed()) {
          incomingRoot.parent = null;
          incomingRoot.position.set(incomingBaseX, incomingBaseY, incomingBaseZ);
          incomingRoot.getChildMeshes(false).forEach(m => { m.visibility = 1; });
        }
        this.clearGuideArrows();
        outgoingRoot?.dispose(false, true);

        if (completed && this.camera) {
          this.camera.setTarget(camEndTarget);
          this.camera.radius = camEndRadius;
          this.camera.alpha  = this.normalizeAngle(camEndAlpha);
          this.camera.beta   = camEndBeta;
          this.baseRadius    = camEndRadius;
          if (isSede) {
            this.zoomTime = 0;
          }
        }

        this.clearAccessPortals();
        if (!isSede && this.activeTransitionId === transitionId) {
          this.renderAccessPortals(buildingId, modelName);
        }
      } finally {
        if (incomingRoot && !incomingRoot.isDisposed() && incomingRoot.parent === incomingCarrier) {
          incomingRoot.parent = null;
        }
        if (!incomingCarrier.isDisposed()) incomingCarrier.dispose(true, false);
        if (outgoingCarrier && !outgoingCarrier.isDisposed()) outgoingCarrier.dispose(true, false);
      }
    } finally {
      if (this.activeTransitionId === transitionId) {
        this.isCameraTransitioning = false;
      }
    }
  }

  private updateScreenMarkers(): void {
    if (!this.scene || !this.camera || !this.engine || !this.onMarkersUpdatedCb) return;

    const markers: ScreenMarker[] = [];
    const viewMatrix = this.camera.getViewMatrix();
    const projectionMatrix = this.camera.getProjectionMatrix();
    const transformMatrix = viewMatrix.multiply(projectionMatrix);
    const viewport = new BABYLON.Viewport(0, 0, this.engine.getRenderWidth(), this.engine.getRenderHeight());

    // Proyecta un punto LOCAL (antes de aplicar la rotación del modelRoot), ajustando su Y al suelo real
    const projectPointOnGround = (
      localX: number,
      localZ: number,
      heightOffset = 0.05
    ): { x: number; y: number; visible: boolean } => {
      const localPos = new BABYLON.Vector3(localX, 0, localZ);

      const worldPos = this.modelRoot
        ? BABYLON.Vector3.TransformCoordinates(localPos, this.modelRoot.getWorldMatrix())
        : localPos;

      let groundY = worldPos.y;
      try {
        const rayOrigin = new BABYLON.Vector3(worldPos.x, 50, worldPos.z);
        const ray = new BABYLON.Ray(rayOrigin, BABYLON.Vector3.Down(), 200);
        const pickInfo = this.scene ? this.scene.pickWithRay(ray) : null;
        if (pickInfo && pickInfo.hit && pickInfo.pickedPoint) {
          groundY = pickInfo.pickedPoint.y;
        }
      } catch (e) {
        // si falla el raycast, mantener worldPos.y como fallback
      }

      const adjustedWorldPos = new BABYLON.Vector3(worldPos.x, groundY + heightOffset, worldPos.z);

      const screenCoords = BABYLON.Vector3.Project(
        adjustedWorldPos,
        BABYLON.Matrix.Identity(),
        transformMatrix,
        viewport
      );

      const isVisible =
        screenCoords.z > 0 &&
        screenCoords.z < 1 &&
        screenCoords.x > 0 &&
        screenCoords.x < this.engine!.getRenderWidth() &&
        screenCoords.y > 0 &&
        screenCoords.y < this.engine!.getRenderHeight();

      return { x: screenCoords.x, y: screenCoords.y, visible: isVisible };
    };

    // Proyecta un punto que YA está en espacio de mundo (ej. coordenadas capturadas por clic)
    const projectWorldPointOnGround = (
      worldX: number,
      worldZ: number,
      heightOffset = 0.05,
      fixedY?: number
    ): { x: number; y: number; visible: boolean } => {
      let groundY = fixedY !== undefined ? fixedY : 0;
      if (fixedY === undefined) {
        try {
          const rayOrigin = new BABYLON.Vector3(worldX, 50, worldZ);
          const ray = new BABYLON.Ray(rayOrigin, BABYLON.Vector3.Down(), 200);
          const pickInfo = this.scene ? this.scene.pickWithRay(ray) : null;
          if (pickInfo && pickInfo.hit && pickInfo.pickedPoint) {
            groundY = pickInfo.pickedPoint.y;
          }
        } catch (e) {
          // si falla el raycast, mantener groundY en 0
        }
      }

      const adjustedWorldPos = new BABYLON.Vector3(worldX, groundY + heightOffset, worldZ);

      const screenCoords = BABYLON.Vector3.Project(
        adjustedWorldPos,
        BABYLON.Matrix.Identity(),
        transformMatrix,
        viewport
      );

      const isVisible =
        screenCoords.z > 0 &&
        screenCoords.z < 1 &&
        screenCoords.x > 0 &&
        screenCoords.x < this.engine!.getRenderWidth() &&
        screenCoords.y > 0 &&
        screenCoords.y < this.engine!.getRenderHeight();

      return { x: screenCoords.x, y: screenCoords.y, visible: isVisible };
    };

    // Marcador Edificio B (desde Edificio A)
    if (this.currentBuilding === 'A') {
      const proj = projectWorldPointOnGround(11.375700555221513, -0.02395946437413432);
      markers.push({
        id: 'marker-building-b',
        label: '→ Ir al Edificio B',
        x: proj.x,
        y: proj.y,
        visible: proj.visible,
        type: 'building-b'
      });

      if (this.currentFloorModel.includes('Piso 1')) {
        const proj2 = projectWorldPointOnGround(-9.697827490499874, -0.2551487650904001);
        markers.push({
          id: 'marker-sede',
          label: '→ Ir a Sede Renca',
          x: proj2.x,
          y: proj2.y,
          visible: proj2.visible,
          type: 'sede'
        });
      }
    }

    // Marcador Edificio A (desde Edificio B)
    if (this.currentBuilding === 'B') {
      const isBuildingBThirdFloor = this.currentFloorModel === 'Edificio B - Piso 3.obj';
      const proj = isBuildingBThirdFloor
        ? projectWorldPointOnGround(-0.1150672957515404, -8.696399910085567)
        : projectWorldPointOnGround(-5.336930000984566, -1.9430948868138938);
      markers.push({
        id: 'marker-building-a',
        label: '← Volver al Edificio A',
        x: proj.x,
        y: proj.y,
        visible: proj.visible,
        type: 'building-a'
      });
    }

    // Marcador Sede (desde Edificio C)
    if (this.currentBuilding === 'C') {
      const proj = projectWorldPointOnGround(4.407557547931399, 9.68820615481936);
      markers.push({
        id: 'marker-sede',
        label: '→ Ir a Sede Renca',
        x: proj.x,
        y: proj.y,
        visible: proj.visible,
        type: 'sede'
      });

      // Marcador Edificio D (desde Edificio C Piso 1)
      if (this.currentFloorModel.includes('Piso 1')) {
        const projD = projectWorldPointOnGround(-3.0816219995085463, -5.523080245355527);
        markers.push({
          id: 'marker-building-d',
          label: '→ Ir al Edificio D',
          x: projD.x,
          y: projD.y,
          visible: projD.visible,
          type: 'building-d'
        });

        // Marcador Edificio E (desde Edificio C Piso 1)
        const projE = projectWorldPointOnGround(-3.160340012066989, 1.6463125327081438, 0.05, 0.1469096839427877);
        markers.push({
          id: 'marker-building-e',
          label: '→ Ir al Edificio E',
          x: projE.x,
          y: projE.y,
          visible: projE.visible,
          type: 'building-e'
        });
      }
    }

    // Marcador Edificio C (desde Edificio E)
    if (this.currentBuilding === 'E') {
      const projC = projectWorldPointOnGround(-10.257817831379821, 0.5507832656850731, 0.05, 0.28873252858175036);
      markers.push({
        id: 'marker-building-c',
        label: '→ Ir para el Edificio C',
        x: projC.x,
        y: projC.y,
        visible: projC.visible,
        type: 'building-c'
      });
    }

    // Marcador Edificio C (desde Edificio D)
    if (this.currentBuilding === 'D') {
      // Marcador Edificio C (desde Edificio D Piso 1)
      if (/piso\s*1/i.test(this.currentFloorModel)) {
        const projC = projectWorldPointOnGround(-0.11572859910553213, 10.9685030423099);
        markers.push({
          id: 'marker-building-c',
          label: '→ Ir al Edificio C',
          x: projC.x,
          y: projC.y,
          visible: projC.visible,
          type: 'building-c'
        });
      }
    }

    this.onMarkersUpdatedCb(markers);
  }

  /**
   * Inserta un punto de codo en "L" entre el último waypoint del corredor y el destino final,
   * de modo que la flecha gire exactamente 90° en lugar de ir en diagonal a través de las paredes.
   *
   * Lógica:
   *  - Se detecta el eje dominante del segmento anterior (X o Z).
   *  - El codo se coloca alineando primero ese eje con el destino, luego el eje perpendicular.
   *  - Solo se inserta si la desviación perpendicular es significativa (> umbral).
   */
  private insertElbowPoint(worldPoints: BABYLON.Vector3[]): BABYLON.Vector3[] {
    if (worldPoints.length < 2) return worldPoints;

    // Si la ruta ya tiene 3 o más puntos, el backend ya calculó el punto de inflexión
    // perpendicular exacto (giro de 90° frente a la sala), por lo que la ruta ya es óptima.
    if (worldPoints.length >= 3) {
      return worldPoints;
    }

    const THRESHOLD = 0.15; // distancia mínima para considerar un giro real

    const last = worldPoints[worldPoints.length - 1];        // destino final
    const prev = worldPoints[worldPoints.length - 2];        // último waypoint del corredor

    const dx = Math.abs(last.x - prev.x);
    const dz = Math.abs(last.z - prev.z);

    // Solo insertar codo si hay desviación en ambos ejes
    if (dx < THRESHOLD || dz < THRESHOLD) {
      return worldPoints; // ya es un movimiento casi recto, no hace falta codo
    }

    // Determinar el eje dominante del corredor mirando el segmento anterior
    let elbowPoint: BABYLON.Vector3;
    if (worldPoints.length >= 3) {
      const prevPrev = worldPoints[worldPoints.length - 3];
      const corridorDX = Math.abs(prev.x - prevPrev.x);
      const corridorDZ = Math.abs(prev.z - prevPrev.z);

      if (corridorDZ >= corridorDX) {
        // Corredor orientado en Z: primero avanzar en Z hasta alinearse con el destino, luego girar en X
        elbowPoint = new BABYLON.Vector3(prev.x, prev.y, last.z);
      } else {
        // Corredor orientado en X: primero avanzar en X hasta alinearse con el destino, luego girar en Z
        elbowPoint = new BABYLON.Vector3(last.x, prev.y, prev.z);
      }
    } else {
      // Solo 2 puntos: usar el eje con mayor diferencia como eje principal del corredor
      if (dz >= dx) {
        elbowPoint = new BABYLON.Vector3(prev.x, prev.y, last.z);
      } else {
        elbowPoint = new BABYLON.Vector3(last.x, prev.y, prev.z);
      }
    }

    // Insertar el codo antes del destino final
    const result = [...worldPoints];
    result.splice(result.length - 1, 0, elbowPoint);
    return result;
  }

  /**
   * Configura la ruta de navegación en el mapa 3D y posiciona a Inacapito caminando.
   * Reemplaza las flechas estáticas por el modelo 3D animado de Inacapito.
   * Llama a onSegmentDrawn con i=0 para activar la primera tarjeta de navegación.
   */
  private routeSegmentMeshes: BABYLON.AbstractMesh[][] = [];

  /**
   * Suaviza los vértices de la polilínea redondeando esquinas pronunciadas
   * para que la ruta y el giro de Inacapito se sientan naturales y fluidos.
   */
  public smoothWaypoints(points: BABYLON.Vector3[], maxCornerRadius = 0.35): BABYLON.Vector3[] {
    if (points.length < 3) return points;
    const result: BABYLON.Vector3[] = [points[0]];

    for (let i = 1; i < points.length - 1; i++) {
      const pPrev = points[i - 1];
      const pCurr = points[i];
      const pNext = points[i + 1];

      const vIn = pCurr.subtract(pPrev);
      const vOut = pNext.subtract(pCurr);
      const lenIn = vIn.length();
      const lenOut = vOut.length();

      if (lenIn < 0.35 || lenOut < 0.35) {
        result.push(pCurr);
        continue;
      }

      const dirIn = vIn.scale(1 / lenIn);
      const dirOut = vOut.scale(1 / lenOut);

      // Si los vectores son colineales (recta continua), no hace falta redondear
      const dot = BABYLON.Vector3.Dot(dirIn, dirOut);
      if (dot > 0.94 || dot < -0.94) {
        result.push(pCurr);
        continue;
      }

      const radius = Math.min(maxCornerRadius, lenIn * 0.35, lenOut * 0.35);
      const startRound = pCurr.subtract(dirIn.scale(radius));
      const endRound = pCurr.add(dirOut.scale(radius));
      const midControl = BABYLON.Vector3.Lerp(startRound, endRound, 0.5);
      const midRound = BABYLON.Vector3.Lerp(midControl, pCurr, 0.5);

      result.push(startRound, midRound, endRound);
    }

    result.push(points[points.length - 1]);
    return result;
  }

  /**
   * Limpia y desecha los meshes de los portales tridimensionales de acceso.
   */
  public clearAccessPortals(): void {
    if (this.portalAnimObserver && this.scene) {
      this.scene.onBeforeRenderObservable.remove(this.portalAnimObserver);
      this.portalAnimObserver = null;
    }
    this.portalMeshes.forEach(m => {
      if (!m.isDisposed()) m.dispose();
    });
    this.portalMeshes = [];
  }

  /**
   * Renderiza en el suelo los portales tridimensionales con halo luminoso en los puntos
   * de acceso oficiales entre edificios (según el piso actual cargado).
   */
  public renderAccessPortals(buildingId: BuildingId, floorModel: string): void {
    if (!this.scene || buildingId === 'S') return;
    this.clearAccessPortals();

    const pNum = (floorModel || '').replace(/\D/g, '') || '1';
    const portals: { id: string; name: string; position: { x: number; y: number; z: number }; color: BABYLON.Color3 }[] = [];

    if (buildingId === 'A') {
      const z = pNum === '3' ? -0.11 : pNum === '2' ? 0.51 : 0.64;
      const x = pNum === '3' ? 11.55 : pNum === '2' ? 11.60 : 11.65;
      const y = pNum === '3' ? 0.86 : pNum === '2' ? 0.41 : 0.05;
      portals.push({
        id: 'portal-a-b',
        name: 'Pasarela a Edificio B',
        position: { x, y, z },
        color: new BABYLON.Color3(1.0, 0.45, 0.1) // Naranja institucional INACAP
      });
    } else if (buildingId === 'B') {
      const x = pNum === '3' ? -0.10 : pNum === '2' ? -3.50 : -5.20;
      const z = pNum === '3' ? -8.70 : pNum === '2' ? -2.70 : -1.90;
      const y = pNum === '3' ? 0.20 : pNum === '2' ? 0.90 : 0.10;
      portals.push({
        id: 'portal-b-a',
        name: 'Conexión a Edificio A',
        position: { x, y, z },
        color: new BABYLON.Color3(0.15, 0.75, 1.0) // Cyan resplandeciente
      });
    } else if (buildingId === 'C') {
      portals.push({
        id: 'portal-c-d',
        name: 'Conector a Edificio D',
        position: { x: -2.40, y: 1.17, z: -2.20 },
        color: new BABYLON.Color3(0.2, 0.8, 0.4) // Verde esmeralda
      });
      portals.push({
        id: 'portal-c-e',
        name: 'Conector a Edificio E',
        position: { x: -3.160340012066989, y: 0.1469096839427877, z: 1.6463125327081438 },
        color: new BABYLON.Color3(0.9, 0.6, 0.1) // Ámbar dorado
      });
    } else if (buildingId === 'D') {
      portals.push({
        id: 'portal-d-c',
        name: 'Conector a Edificio C',
        position: { x: -0.05, y: 3.60, z: 11.10 },
        color: new BABYLON.Color3(0.9, 0.2, 0.6) // Magenta
      });
    } else if (buildingId === 'E') {
      portals.push({
        id: 'portal-e-c',
        name: 'Ir para el Edificio C',
        position: { x: -10.257817831379821, y: 0.28873252858175036, z: 0.5507832656850731 },
        color: new BABYLON.Color3(0.2, 0.8, 0.4) // Verde esmeralda
      });
    }

    portals.forEach((p, idx) => {
      // 1. Anillo exterior en el suelo
      const ring = BABYLON.MeshBuilder.CreateTorus(`portalRing_${idx}`, {
        diameter: 1.15,
        thickness: 0.035,
        tessellation: 32
      }, this.scene!);
      ring.position = new BABYLON.Vector3(p.position.x, p.position.y + 0.02, p.position.z);
      ring.rotation.x = Math.PI / 2;
      ring.isPickable = false;
      ring.renderingGroupId = 1;

      const ringMat = new BABYLON.StandardMaterial(`portalRingMat_${idx}`, this.scene!);
      ringMat.diffuseColor = p.color;
      ringMat.emissiveColor = p.color;
      ringMat.specularColor = BABYLON.Color3.Black();
      ringMat.alpha = 0.85;
      ring.material = ringMat;
      this.portalMeshes.push(ring);

      // 2. Disco interior luminoso suave
      const disc = BABYLON.MeshBuilder.CreateDisc(`portalDisc_${idx}`, {
        radius: 0.52,
        tessellation: 24
      }, this.scene!);
      disc.position = new BABYLON.Vector3(p.position.x, p.position.y + 0.015, p.position.z);
      disc.rotation.x = Math.PI / 2;
      disc.isPickable = false;
      disc.renderingGroupId = 1;

      const discMat = new BABYLON.StandardMaterial(`portalDiscMat_${idx}`, this.scene!);
      discMat.diffuseColor = p.color;
      discMat.emissiveColor = p.color.scale(0.6);
      discMat.specularColor = BABYLON.Color3.Black();
      discMat.alpha = 0.28;
      disc.material = discMat;
      this.portalMeshes.push(disc);

      // 3. Haz cilíndrico holográfico vertical
      const beacon = BABYLON.MeshBuilder.CreateCylinder(`portalBeacon_${idx}`, {
        height: 1.1,
        diameterTop: 0.75,
        diameterBottom: 1.05,
        tessellation: 16
      }, this.scene!);
      beacon.position = new BABYLON.Vector3(p.position.x, p.position.y + 0.55, p.position.z);
      beacon.isPickable = false;
      beacon.renderingGroupId = 1;

      const beaconMat = new BABYLON.StandardMaterial(`portalBeaconMat_${idx}`, this.scene!);
      beaconMat.diffuseColor = p.color;
      beaconMat.emissiveColor = p.color.scale(0.8);
      beaconMat.specularColor = BABYLON.Color3.Black();
      beaconMat.alpha = 0.10;
      beaconMat.backFaceCulling = false;
      beacon.material = beaconMat;
      this.portalMeshes.push(beacon);
    });

    // Animación continua de respiración/pulso para los portales
    if (this.portalMeshes.length > 0) {
      let t = 0;
      this.portalAnimObserver = this.scene.onBeforeRenderObservable.add(() => {
        t += 0.04;
        const pulse = 1.0 + Math.sin(t) * 0.06;
        for (let i = 0; i < this.portalMeshes.length; i += 3) {
          const ring = this.portalMeshes[i];
          const beacon = this.portalMeshes[i + 2];
          if (ring && !ring.isDisposed()) {
            ring.scaling.set(pulse, pulse, 1.0);
          }
          if (beacon && !beacon.isDisposed() && beacon.material) {
            (beacon.material as BABYLON.StandardMaterial).alpha = 0.08 + Math.sin(t) * 0.04;
          }
        }
      });
    }
  }

  public getActiveModelWorldBounds(padding = 0.04): { minX: number; maxX: number; minZ: number; maxZ: number } | null {
    if (!this.modelRoot || this.modelRoot.isDisposed()) return null;
    this.modelRoot.computeWorldMatrix(true);
    const meshes = this.modelRoot.getChildMeshes(
      false,
      (m): m is BABYLON.AbstractMesh =>
        m instanceof BABYLON.AbstractMesh && m.isVisible && m.visibility > 0 && m.getTotalVertices() > 0
    );
    if (meshes.length === 0) return null;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const m of meshes) {
      m.computeWorldMatrix(true);
      const bb = m.getBoundingInfo().boundingBox;
      if (bb.minimumWorld.x < minX) minX = bb.minimumWorld.x;
      if (bb.maximumWorld.x > maxX) maxX = bb.maximumWorld.x;
      if (bb.minimumWorld.z < minZ) minZ = bb.minimumWorld.z;
      if (bb.maximumWorld.z > maxZ) maxZ = bb.maximumWorld.z;
    }

    if (!isFinite(minX) || !isFinite(maxX) || !isFinite(minZ) || !isFinite(maxZ)) {
      return null;
    }

    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;
    const padX = Math.min(padding, Math.max(0, spanX * 0.05));
    const padZ = Math.min(padding, Math.max(0, spanZ * 0.05));

    return {
      minX: minX + padX,
      maxX: maxX - padX,
      minZ: minZ + padZ,
      maxZ: maxZ - padZ
    };
  }

  private clampPointToBounds(
    point: BABYLON.Vector3,
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null
  ): BABYLON.Vector3 {
    if (!bounds) return point.clone();
    return new BABYLON.Vector3(
      Math.max(bounds.minX, Math.min(bounds.maxX, point.x)),
      point.y,
      Math.max(bounds.minZ, Math.min(bounds.maxZ, point.z))
    );
  }

  public drawAnimatedRoute(
    points: BABYLON.Vector3[],
    clearExisting = true,
    onSegmentDrawn?: (
      segmentIndex: number,
      totalSegments: number,
      midpoint: BABYLON.Vector3,
      isLast: boolean
    ) => void,
    isEntranceTransition = false,
    options?: {
      preserveIndividualY?: boolean;
      straightSegments?: boolean;
      isSedeRoute?: boolean;
    }
  ): Promise<void> {
    return new Promise<void>(async (resolve) => {
      if (!this.scene || points.length < 2) {
        resolve();
        return;
      }
      if (clearExisting) {
        this.clearGuideArrows();
        this.routeSegmentMeshes = [];
      }

      ++this.currentRouteAnimId;

      const preserveIndividualY = !!options?.preserveIndividualY;
      const straightSegments = !!options?.straightSegments;
      const isSedeRoute = !!options?.isSedeRoute;
      const modelBounds = this.getActiveModelWorldBounds(isSedeRoute ? 0.5 : 0.04);

      // Nivelar altura Y al suelo del pasillo (o conservar la altura de cada punto en rutas de la Sede)
      const corridorY = points[0].y;
      const leveledPoints: BABYLON.Vector3[] = points.map((p) =>
        this.clampPointToBounds(
          new BABYLON.Vector3(p.x, (preserveIndividualY ? p.y : corridorY) + 0.08, p.z),
          modelBounds
        )
      );

      // Insertar punto de codo en L si son solo 2 puntos y suavizar curvas (salvo rutas rectas de Sede)
      const elbowPoints = straightSegments ? leveledPoints : this.insertElbowPoint(leveledPoints);
      const rawWorldPoints = straightSegments ? elbowPoints : this.smoothWaypoints(elbowPoints);
      const worldPoints = rawWorldPoints.map(p => this.clampPointToBounds(p, modelBounds));
      const totalSegments = worldPoints.length - 1;

      // Configurar a Inacapito y la línea de ruta en el piso dentro de los límites del mapa
      const meshes = await this.inacapitoGuide.setupRoute(
        this.scene,
        worldPoints,
        isEntranceTransition,
        isSedeRoute,
        modelBounds
      );
      this.guideArrowMeshes.push(...meshes);
      this.isFollowingInacapito = true;
      this.isUserInteracting = false;

            // Recorrido automático: Inacapito camina todos los tramos y notifica cada paso
      this.inacapitoGuide.startAutoPlay(
        totalSegments,
        onSegmentDrawn,
        () => this.routeShouldLoopFn(),
        () => this.routeFinishedFn?.()
      );

      resolve();
    });
  }

  /**
   * Muestra el segmento indicado y anima a Inacapito caminando a lo largo de él.
   * Llama al callback de navegación para sincronizar la tarjeta activa.
   */
  public showRouteStep(
    stepIndex: number,
    totalSegments?: number,
    onSegmentDrawn?: (
      segmentIndex: number,
      totalSegments: number,
      midpoint: BABYLON.Vector3,
      isLast: boolean
    ) => void
  ): void {
    const total = totalSegments ?? this.inacapitoGuide.getSegmentCount();
    this.isFollowingInacapito = true;
    this.isUserInteracting = false;
    this.inacapitoGuide.goToStep(stepIndex, total, onSegmentDrawn);
  }

  /** Retorna el número de segmentos de la ruta actualmente cargada. */
  public getRouteSegmentCount(): number {
    return this.inacapitoGuide.getSegmentCount();
  }

  /**
   * Proyecta un punto 3D en espacio mundo a coordenadas de pantalla (píxeles).
   * Utiliza la misma matriz de transformación que updateScreenMarkers.
   * Devuelve null si la escena, cámara o engine no están inicializados.
   */
  public projectWorldPointToScreen(
    worldPoint: BABYLON.Vector3
  ): { x: number; y: number; visible: boolean } | null {
    if (!this.scene || !this.camera || !this.engine) return null;

    const viewMatrix = this.camera.getViewMatrix();
    const projectionMatrix = this.camera.getProjectionMatrix();
    const transformMatrix = viewMatrix.multiply(projectionMatrix);
    const viewport = new BABYLON.Viewport(
      0, 0,
      this.engine.getRenderWidth(),
      this.engine.getRenderHeight()
    );

    const screenCoords = BABYLON.Vector3.Project(
      worldPoint,
      BABYLON.Matrix.Identity(),
      transformMatrix,
      viewport
    );

    const isVisible =
      screenCoords.z > 0 &&
      screenCoords.z < 1 &&
      screenCoords.x > 0 &&
      screenCoords.x < this.engine.getRenderWidth() &&
      screenCoords.y > 0 &&
      screenCoords.y < this.engine.getRenderHeight();

    return { x: screenCoords.x, y: screenCoords.y, visible: isVisible };
  }

  /**
   * Transforma un punto del espacio local del modelo OBJ al espacio mundo de Babylon.
   * Las coordenadas de Firestore (Locaciones, navigation-paths) están en el sistema de
   * coordenadas local del OBJ. Para dibujar flechas en la posición correcta se debe
   * aplicar la misma matriz mundo que usa el modelRoot (rotación, escala, traslación).
   */
  public localToWorld(localPoint: BABYLON.Vector3): BABYLON.Vector3 {
    if (!this.modelRoot) return localPoint.clone();
    return BABYLON.Vector3.TransformCoordinates(localPoint, this.modelRoot.getWorldMatrix());
  }

  public clearGuideArrows(): void {
    this.isFollowingInacapito = false;
    this.inacapitoGuide.clear();
    this.guideArrowMeshes.forEach(mesh => {
      if (!mesh.isDisposed()) mesh.dispose();
    });
    this.guideArrowMeshes = [];
    this.routeSegmentMeshes = [];
  }

  public zoomOutToBuildingOverview(durationMs = 900): void {
    if (!this.camera || this.isCameraTransitioning) return;
    this.isFollowingInacapito = false;
    const animId = this.beginCameraAnimation(false);

    const isSede = this.currentBuilding === 'S' || this.isSedeModelName(this.currentFloorModel, this.currentBuilding);
    const bldDef = this.buildingRegistry.getBuilding(this.currentBuilding);
    const endTarget = BABYLON.Vector3.Zero();
    const endRadius = isSede ? 210 : (bldDef?.cameraRadius ?? (this.currentBuilding === 'B' ? 36.4 : 28));
    const endAlpha = isSede ? -Math.PI / 2 : (bldDef?.cameraBaseAlpha ?? (Math.PI / 4));
    const endBeta = isSede ? 1.18 : Math.PI / 3;

    const startTarget = this.camera.target.clone();
    const startRadius = this.camera.radius;
    const startAlpha = this.camera.alpha;
    const startBeta = this.camera.beta;
    const diffAlpha = this.shortestAngleDelta(startAlpha, endAlpha);

    void this.runSceneAnimation(animId, durationMs, (t) => {
      if (!this.camera) return;
      const eased = 1 - Math.pow(1 - t, 3);
      this.camera.target = BABYLON.Vector3.Lerp(startTarget, endTarget, eased);
      this.camera.radius = startRadius + (endRadius - startRadius) * eased;
      this.camera.alpha = startAlpha + diffAlpha * eased;
      this.camera.beta = startBeta + (endBeta - startBeta) * eased;
      this.baseRadius = this.camera.radius;
    });
  }


  public setDestinationMarker(position: BABYLON.Vector3): void {
    if (!this.scene) return;
    this.clearDestinationMarker();

    const marker = new BABYLON.TransformNode('destinationMarker', this.scene);
    // position ya viene en coordenadas mundo (world space) reales del 3D viewport.
    // Se asigna directamente sin emparentar a modelRoot para evitar rotaciones duplicadas.
    const isSede = this.currentBuilding === 'S' || this.isSedeModelName(this.currentFloorModel, this.currentBuilding);
    const bounds = this.getActiveModelWorldBounds(isSede ? 0.5 : 0.04);
    const clampedPos = this.clampPointToBounds(position, bounds);
    marker.position = new BABYLON.Vector3(clampedPos.x, Math.max(clampedPos.y, 0.05), clampedPos.z);

    const material = new BABYLON.StandardMaterial('destMat', this.scene);
    material.diffuseColor = new BABYLON.Color3(0.95, 0.05, 0.05);
    material.emissiveColor = new BABYLON.Color3(0.8, 0.1, 0.1);

    const sphere = BABYLON.MeshBuilder.CreateSphere('destSphere', { diameter: 0.6 }, this.scene);
    sphere.position.y = 1.2;
    sphere.material = material;
    sphere.parent = marker;

    const cone = BABYLON.MeshBuilder.CreateCylinder('destCone', {
      height: 0.9,
      diameterTop: 0.6,
      diameterBottom: 0
    }, this.scene);
    cone.position.y = 0.45;
    cone.material = material;
    cone.parent = marker;

    this.destinationMarker = marker;
  }

  public clearDestinationMarker(): void {
    if (this.destinationMarker) {
      // true = liberar también el material 'destMat' (antes quedaba uno por búsqueda)
      this.destinationMarker.dispose(false, true);
      this.destinationMarker = null;
    }
  }

  public zoomIn(): void {
    if (!this.camera) return;
    this.camera.radius = Math.max(4, this.camera.radius - 8);
    this.baseRadius = this.camera.radius;
    this.registerUserInteraction();
  }

  public zoomOut(): void {
    if (!this.camera) return;
    this.camera.radius = Math.min(350, this.camera.radius + 8);
    this.baseRadius = this.camera.radius;
    this.registerUserInteraction();
  }

  public resetCamera(): void {
    if (!this.camera || this.isCameraTransitioning) return;
    this.beginCameraAnimation(false);
    this.currentFocusedBuilding = null;
    this.clearBuildingHighlight();
    this.clearAccessPortals();
    const isSede = this.currentBuilding === 'S' || this.isSedeModelName(this.currentFloorModel, this.currentBuilding);
    const bldDef = this.buildingRegistry.getBuilding(this.currentBuilding);
    this.camera.target = BABYLON.Vector3.Zero();
    this.camera.alpha = isSede ? -Math.PI / 2 : (bldDef?.cameraBaseAlpha ?? (Math.PI / 4));
    this.camera.beta = isSede ? 1.18 : Math.PI / 3;
    this.camera.radius = isSede ? 210 : (bldDef?.cameraRadius ?? (this.currentBuilding === 'B' ? 36.4 : 28));
    this.baseRadius = this.camera.radius;
    this.registerUserInteraction();
  }

  /**
   * Obtiene la orientación del Norte respecto a la vista actual de la cámara (en grados).
   * El Norte real se ubica hacia donde antes apuntaba el sur (actual Este / derecha, alpha = 0).
   */
  public getCameraAlphaDeg(): number {
    if (!this.camera) return 0;
    // El Norte real se ubica hacia donde antes apuntaba el sur (alpha = 0, actual Este / derecha)
    const currentAlpha = this.camera.alpha;
    const needleDeg = -(currentAlpha * (180 / Math.PI));
    return ((needleDeg % 360) + 360) % 360;
  }

  /**
   * Registra un callback que se invoca en cada frame cuando cambia la rotación de la cámara.
   * Retorna una función para cancelar la suscripción.
   */
  public onCameraAngleChange(callback: (deg: number) => void): () => void {
    if (!this.scene) return () => {};
    let lastDeg: number | null = null;
    const obs = this.scene.onBeforeRenderObservable.add(() => {
      const deg = this.getCameraAlphaDeg();
      if (lastDeg === null || Math.abs(deg - lastDeg) > 0.05) {
        lastDeg = deg;
        callback(deg);
      }
    });
    return () => {
      this.scene?.onBeforeRenderObservable.remove(obs);
    };
  }

  /**
   * Alinea suavemente la cámara con el Norte real (alpha = 0, hacia el actual Este) tomando la ruta angular más corta.
   */
  public resetCameraToNorth(durationMs = 450): void {
    if (!this.camera || this.isCameraTransitioning) return;
    const animId = this.beginCameraAnimation(false);
    const startAlpha = this.camera.alpha;
    const diff = this.shortestAngleDelta(startAlpha, 0);

    void this.runSceneAnimation(animId, durationMs, (t) => {
      if (!this.camera) return;
      const eased = 1 - Math.pow(1 - t, 3);
      this.camera.alpha = startAlpha + diff * eased;
    }, (completed) => {
      if (completed && this.camera) {
        this.camera.alpha = this.normalizeAngle(this.camera.alpha);
      }
    });
  }

  public getMeshByName(meshName: string): BABYLON.AbstractMesh | null {
    if (!this.scene) return null;

    let mesh = this.scene.getMeshByName(meshName);
    if (mesh) return mesh;

    const clean = (meshName || '').trim();
    const normalizedMeshName = clean.replace(/[^a-z0-9]/gi, '').toLowerCase();

    // 1. Coincidencia normalizada directa
    const directCandidate = this.scene.meshes.find((candidate) => {
      const meshNameCandidate = (candidate.name || '').toLowerCase();
      const normalizedCandidate = meshNameCandidate.replace(/[^a-z0-9]/gi, '');
      return meshNameCandidate === normalizedMeshName || normalizedCandidate === normalizedMeshName;
    });
    if (directCandidate) return directCandidate;

    // 2. Coincidencia por número de cuerpo/grupo (ej: "cuerpo17", "17" -> busca "C_P1_Grupo_17", "Grupo_17", "cuerpo17")
    const numMatch = clean.match(/(\d+)/);
    if (numMatch) {
      const targetNum = parseInt(numMatch[1], 10);
      const groupCandidate = this.scene.meshes.find((candidate) => {
        const cName = candidate.name || '';
        const cNumMatch = cName.match(/_grupo_?0*(\d+)/i) || cName.match(/^grupo_?0*(\d+)/i) || cName.match(/cuerpo_?0*(\d+)/i) || cName.match(/^[a-z]0*(\d{3})/i);
        return cNumMatch ? parseInt(cNumMatch[1], 10) === targetNum : false;
      });
      if (groupCandidate) return groupCandidate;
    }

    // 3. Coincidencia por código de sala (ej: "C101", "D101", "E101")
    const codeMatch = clean.match(/([a-e]\d{3})/i);
    if (codeMatch) {
      const targetCode = codeMatch[1].toLowerCase();
      const codeCandidate = this.scene.meshes.find((candidate) => {
        const cName = (candidate.name || '').toLowerCase();
        return cName.includes(targetCode);
      });
      if (codeCandidate) return codeCandidate;
    }

    return null;
  }

  /**
   * Determina de qué lado del eje central está un cuerpo, comparando su posición
   * world contra el centro del modelo (que ya está normalizado a x=0 / z=0 en loadModel).
   * Devuelve 1 o -1 según el lado. Útil para inferir automáticamente hacia dónde
   * "mira" el cuerpo sin mantener listas manuales.
   */
  public getMeshFacingSide(meshName: string, axis: 'x' | 'z' = 'x'): number | null {
    const mesh = this.getMeshByName(meshName);
    if (!mesh) return null;
    mesh.computeWorldMatrix(true);
    mesh.refreshBoundingInfo({});
    const center = mesh.getBoundingInfo().boundingBox.centerWorld;
    const value = axis === 'x' ? center.x : center.z;
    return value >= 0 ? 1 : -1;
  }

  public focusOnMesh(meshName: string, targetRadius = 6, durationMs = 700, flipAngle = false, baseAlpha = Math.PI / 2): void {
    if (!this.camera || !this.scene || this.isCameraTransitioning) return;
    const animId = this.beginCameraAnimation(false);

    const targetMesh = this.getMeshByName(meshName);
    if (!targetMesh) return;

    targetMesh.computeWorldMatrix(true);
    targetMesh.refreshBoundingInfo({});
    const boundingInfo = targetMesh.getBoundingInfo();
    const targetPosition = boundingInfo.boundingBox.centerWorld.clone();

    // Ángulo fijo tipo "vista desde dentro" para todos los cuerpos
    const targetAlpha = flipAngle ? baseAlpha + Math.PI : baseAlpha;
    const targetBeta = Math.PI / 2 - 0.6; // casi horizontal, mirando hacia el frente

    const startTarget = this.camera.target.clone();
    const startRadius = this.camera.radius;
    const startAlpha = this.camera.alpha;
    const startBeta = this.camera.beta;
    const deltaAlpha = this.shortestAngleDelta(startAlpha, targetAlpha);

    void this.runSceneAnimation(animId, durationMs, (t) => {
      if (!this.camera) return;
      const eased = 1 - Math.pow(1 - t, 3); // ease-out
      this.camera.target = BABYLON.Vector3.Lerp(startTarget, targetPosition, eased);
      this.camera.radius = startRadius + (targetRadius - startRadius) * eased;
      this.camera.alpha = startAlpha + deltaAlpha * eased;
      this.camera.beta = startBeta + (targetBeta - startBeta) * eased;
      this.baseRadius = this.camera.radius;
    });
  }

  public getMeshWorldPosition(locName: string, cuerpoId?: string): BABYLON.Vector3 | null {
    if (!this.scene) return null;

    const findMeshCI = (name: string): BABYLON.AbstractMesh | null => {
      if (!name || !this.scene) return null;
      return this.getMeshByName(name);
    };

    // 1. Buscar por cuerpoId explícito (ej. cuerpo15 o Cuerpo15)
    let targetMesh = cuerpoId ? findMeshCI(cuerpoId) : null;

    // 2. Si no se encontró por cuerpoId, buscar por locName
    if (!targetMesh && locName) {
      targetMesh = findMeshCI(locName);

      // 3. Fallbacks para nombres clave como 'ConectorEdificioB', 'Escaleras', 'Acceso'
      if (!targetMesh) {
        const normLoc = locName.toLowerCase();
        if (normLoc.includes('conector') || normLoc.includes('acceso') || normLoc.includes('escalera') || normLoc.includes('main')) {
          targetMesh = findMeshCI('cuerpo3') || findMeshCI('cuerpo1') || findMeshCI('cuerpo13');
        }
      }
    }

    if (!targetMesh) return null;

    targetMesh.computeWorldMatrix(true);
    targetMesh.refreshBoundingInfo({});
    return targetMesh.getBoundingInfo().boundingBox.centerWorld.clone();
  }

  /**
   * Procesa la captura de coordenadas 3D para una posición de pantalla o PickingInfo.
   * Emite el valor al listener angular e imprime en consola si es un clic.
   */
  private processCoordinatePick(
    pickInfo?: BABYLON.PickingInfo | null,
    screenX?: number,
    screenY?: number,
    isClick = false
  ): void {
    if (!this.scene) return;

    let pick = pickInfo;
    if (pick?.pickedMesh?.name === 'skyBox') {
      pick = null;
    }
    if (!pick || !pick.hit || !pick.pickedPoint) {
      const px = screenX !== undefined ? screenX : this.scene.pointerX;
      const py = screenY !== undefined ? screenY : this.scene.pointerY;
      if (px !== undefined && py !== undefined && !isNaN(px) && !isNaN(py)) {
        pick = this.scene.pick(px, py, (m) => m.isVisible && m.name !== 'skyBox') || pick;
      }
    }

    let pickedPoint = pick?.pickedPoint;
    const pickedMesh = pick?.pickedMesh;
    const meshName = pickedMesh?.name || 'suelo/espacio';

    // Si no impactó directamente en una malla, proyectar rayo al plano horizontal del piso
    if (!pickedPoint && this.camera && screenX !== undefined && screenY !== undefined) {
      const ray = this.scene.createPickingRay(screenX, screenY, BABYLON.Matrix.Identity(), this.camera);
      const floorY = this.currentBuilding === 'S' ? 0.0 : 0.05;
      const denom = ray.direction.y;
      if (Math.abs(denom) > 0.0001) {
        const t = (floorY - ray.origin.y) / denom;
        if (t > 0) {
          pickedPoint = ray.origin.add(ray.direction.scale(t));
        }
      }
    }

    if (pickedPoint) {
      // Detección inteligente de cuerpo si impactó en suelo, espacio o estructura de fondo
      let resolvedMesh = pickedMesh;
      let resolvedName = meshName;
      if ((!pickedMesh || /suelo|ground|espacio|skybox|piso|estructura/i.test(meshName)) && this.modelRoot) {
        const candidateMeshes = this.modelRoot.getChildMeshes(false, (m: any) => m.isVisible && !/suelo|ground|skybox|base_maqueta|estructura/i.test(m.name || ''));
        let closestDist = Infinity;
        let closestMesh: BABYLON.AbstractMesh | null = null;
        for (const m of candidateMeshes) {
          const bi = m.getBoundingInfo();
          const min = bi.boundingBox.minimumWorld;
          const max = bi.boundingBox.maximumWorld;
          if (pickedPoint.x >= min.x && pickedPoint.x <= max.x && pickedPoint.z >= min.z && pickedPoint.z <= max.z) {
            closestMesh = m;
            break;
          }
          const center = bi.boundingBox.centerWorld;
          const dist = Math.hypot(pickedPoint.x - center.x, pickedPoint.z - center.z);
          if (dist < closestDist && dist < 4.0) {
            closestDist = dist;
            closestMesh = m;
          }
        }
        if (closestMesh) {
          resolvedMesh = closestMesh;
          resolvedName = closestMesh.name;
        }
      }

      // Extraer estrictamente el número de cuerpo (NUNCA mezclar con la sala)
      const cleanR = resolvedName.replace(/\s+/g, '').toLowerCase();
      const cMatch = cleanR.match(/^cuerpo(\d+)/i) || cleanR.match(/cuerpo\s*(\d+)/i);
      const gMatch = cleanR.match(/^[a-z]_p\d+_grupo_?(\d+)/i) || cleanR.match(/^grupo_?(\d+)/i);
      const mMatch = cleanR.match(/^mesh(\d+)/i);
      const roomMatch = cleanR.match(/^([a-z])(\d{3})/i);

      let cuerpoLabel = '';
      if (cMatch) {
        cuerpoLabel = `Cuerpo ${cMatch[1]}`;
      } else if (gMatch) {
        cuerpoLabel = `Cuerpo ${gMatch[1]}`;
      } else if (mMatch) {
        cuerpoLabel = `Cuerpo ${mMatch[1]}`;
      } else if (roomMatch) {
        cuerpoLabel = `Cuerpo ${roomMatch[2]}`;
      }

      // La sala va por separado si la malla lleva el código de sala (ej. E101, D201, C102)
      let salaLabel = roomMatch ? `Sala ${roomMatch[0].toUpperCase()}` : '';
      if (this.currentBuilding === 'A' && (cleanR === 'cuerpo31' || cleanR.includes('biblioteca') || cMatch?.[1] === '31')) {
        salaLabel = 'Biblioteca';
      }

      this.lastHoveredCoords = pickedPoint.clone();
      this.lastHoveredMeshName = resolvedName;
      this.lastHoveredCuerpo = cuerpoLabel;
      this.lastHoveredSala = salaLabel;

      if (this.onCoordinatesUpdatedCb) {
        this.onCoordinatesUpdatedCb({
          coords: this.lastHoveredCoords,
          meshName: resolvedName,
          cuerpo: cuerpoLabel,
          sala: salaLabel,
          building: this.currentBuilding,
          floor: this.currentFloorModel
        });
      }

      if (isClick) {
        const xStr = pickedPoint.x.toFixed(2);
        const yStr = pickedPoint.y.toFixed(2);
        const zStr = pickedPoint.z.toFixed(2);

        // Formato clásico histórico del proyecto (compatibilidad F12):
        console.log('Mesh seleccionado:', resolvedName, '| Cuerpo:', cuerpoLabel || 'Sin cuerpo asignado', '| Sala:', salaLabel || 'N/A', '| Coordenadas:', pickedPoint);

        // Formato destacado en consola F12 separando claramente Cuerpo de Sala:
        const cuerpoPart = cuerpoLabel ? ` | %c${cuerpoLabel}%c` : '';
        const salaPart = salaLabel ? ` | %c${salaLabel}%c` : '';
        console.log(
          `%c📍 COORDENADAS 3D [F12] %c Mesh: %c${resolvedName}%c${cuerpoPart}${salaPart} | X: ${xStr}, Y: ${yStr}, Z: ${zStr} (Edificio: ${this.currentBuilding}, Piso: ${this.currentFloorModel})\n` +
          `%c📋 JSON Firestore:%c { "x": ${xStr}, "y": ${yStr}, "z": ${zStr} }`,
          'background: #111; color: #00ffaa; font-weight: bold; padding: 3px 8px; border-radius: 4px;',
          'color: #aaa;',
          'color: #ffaa00; font-weight: bold;',
          'color: #aaa;',
          ...(cuerpoLabel ? ['color: #00ccff; font-weight: bold; font-size: 13px;', 'color: #aaa;'] : []),
          ...(salaLabel ? ['color: #68d391; font-weight: bold; font-size: 13px;', 'color: #aaa;'] : []),
          'color: #ffffff; font-weight: bold;',
          'color: #a0aec0; font-family: monospace;',
          'color: #f6e05e; font-weight: bold; font-family: monospace;'
        );
      }
    }
  }

  /**
   * Suscripción para recibir cambios de coordenadas 3D en tiempo real (para HUD UI).
   */
  public onCoordinatesChange(
    cb: (data: { coords: BABYLON.Vector3 | null; meshName: string; cuerpo: string; sala: string; building: BuildingId; floor: string }) => void
  ): () => void {
    this.onCoordinatesUpdatedCb = cb;
    return () => {
      if (this.onCoordinatesUpdatedCb === cb) {
        this.onCoordinatesUpdatedCb = undefined;
      }
    };
  }

  /**
   * Imprime en consola un resumen completo de coordenadas 3D al presionar F12 o invocar depuración.
   */
  public logCurrentCoordinates(trigger = 'F12'): void {
    const camTarget = this.camera?.target
      ? `X: ${this.camera.target.x.toFixed(2)}, Y: ${this.camera.target.y.toFixed(2)}, Z: ${this.camera.target.z.toFixed(2)}`
      : 'N/A';
    const camPos = this.camera?.position
      ? `X: ${this.camera.position.x.toFixed(2)}, Y: ${this.camera.position.y.toFixed(2)}, Z: ${this.camera.position.z.toFixed(2)}`
      : 'N/A';
    const ptrCoords = this.lastHoveredCoords
      ? `X: ${this.lastHoveredCoords.x.toFixed(2)}, Y: ${this.lastHoveredCoords.y.toFixed(2)}, Z: ${this.lastHoveredCoords.z.toFixed(2)}`
      : 'Haz clic o mueve el cursor sobre el mapa';
    const lastMesh = this.lastHoveredMeshName || 'Ninguno';

    // Extraer estrictamente número de cuerpo (sin sala)
    const cMatch2 = lastMesh.match(/cuerpo\s*(\d+)/i)
      || lastMesh.match(/^[a-z]_p\d+_grupo_?(\d+)/i)
      || lastMesh.match(/^grupo_?(\d+)/i)
      || lastMesh.match(/^mesh(\d+)/i)
      || lastMesh.match(/^[a-z](\d{3})/i);
    const cuerpoLabel2 = cMatch2 ? `Cuerpo ${cMatch2[1]}` : (this.lastHoveredCuerpo || 'Sin cuerpo');
    const rMatch2 = lastMesh.match(/^([a-z])(\d{3})/i);
    const salaLabel2 = rMatch2 ? `Sala ${rMatch2[0].toUpperCase()}` : (this.lastHoveredSala || '');

    const cuerpoDisplay = cuerpoLabel2 ? ` | ${cuerpoLabel2}` : '';
    const salaDisplay = salaLabel2 ? ` | ${salaLabel2}` : '';

    console.log(
      `%c📍 INACAP RENCA 3D — COORDENADAS [${trigger}] 📍%c\n` +
      `🏢 Edificio: ${this.currentBuilding} | Modelo/Piso: ${this.currentFloorModel}\n` +
      `🎯 Punto 3D Cursor: %c${ptrCoords}%c (Malla: ${lastMesh}${cuerpoDisplay}${salaDisplay})\n` +
      `📷 Cámara -> Target: ${camTarget} | Pos: ${camPos} | Radio: ${this.camera?.radius?.toFixed(2)} | Alpha: ${this.camera?.alpha?.toFixed(2)} | Beta: ${this.camera?.beta?.toFixed(2)}`,
      'background: #d32f2f; color: #fff; font-weight: bold; font-size: 13px; padding: 4px 10px; border-radius: 4px;',
      'color: #00ffaa; font-weight: bold; font-size: 12px;',
      'color: #ffaa00; font-weight: bold;',
      'color: #ffffff;'
    );
    if (this.lastHoveredCoords) {
      console.log('Vector3 Cursor:', this.lastHoveredCoords);
    }
    if (this.camera?.target) {
      console.log('Vector3 Cámara Target:', this.camera.target);
    }
  }

  public dispose(): void {
    if (this.f12KeyHandler) {
      window.removeEventListener('keydown', this.f12KeyHandler);
      this.f12KeyHandler = null;
    }
    this.cameraAnimId++;
    this.activeTransitionId++;
    this.isCameraTransitioning = false;
    this.currentFocusedBuilding = null;
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.clearBuildingHighlight();
    this.clearAccessPortals();
    if (this.cartoTexture) {
      this.cartoTexture.dispose();
      this.cartoTexture = null;
    }
    if (this.urbanContextRoot) {
      this.urbanContextRoot.dispose(false, true);
      this.urbanContextRoot = null;
      this.cartoGround = null;
    }
    if (this.highlightLayer) {
      this.highlightLayer.dispose();
      this.highlightLayer = null;
    }
    if (this.engine) {
      this.engine.stopRenderLoop();
      this.engine.dispose();
      this.engine = null;
    }
    this.scene = null;
    this.camera = null;
  }

  ngOnDestroy(): void {
    this.dispose();
  }
}
