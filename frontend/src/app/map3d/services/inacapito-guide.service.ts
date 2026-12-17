/**
 * Servicio para renderizar a Inacapito caminando a lo largo de las rutas de navegación en BabylonJS.
 * Reemplaza la flecha estática (cono y tubo) por el modelo 3D animado de Inacapito que camina
 * guiando al usuario paso a paso hacia su destino.
 */
import { Injectable, NgZone } from '@angular/core';
import * as BABYLON from 'babylonjs';

export const INACAPITO_MODEL_URL = 'assets/3d-models/Inacapito/inacapito_walking.glb';
export const INACAPITO_DEFAULT_SCALE = 80;
export const INACAPITO_SEDE_SCALE = 140;
export const ROUTE_LINE_COLOR = new BABYLON.Color3(0.92, 0.12, 0.12);

// ── Recorrido automático ─────────────────────────────────────────────────────
/** Duración mínima de cada paso (caminata + pausa) antes de pasar al siguiente. */
const AUTO_STEP_MIN_MS = 2000;
/** Pausa mínima al llegar al final de un tramo, aunque la caminata haya sido larga. */
const AUTO_ARRIVAL_PAUSE_MS = 350;
/** Pausa al terminar el recorrido completo antes de repetirlo (cuando espera una confirmación). */
const AUTO_LOOP_RESTART_MS = 2000;
/** Pausa al terminar la ruta final antes de avisar que terminó. */
const AUTO_FINISH_PAUSE_MS = 400;
/** Tiempo sin tocar las flechas para que el recorrido automático se reanude. */
const AUTO_RESUME_AFTER_MANUAL_MS = 4000;

type SegmentCallback = (
  segmentIndex: number,
  totalSegments: number,
  midpoint: BABYLON.Vector3,
  isLast: boolean
) => void;

@Injectable({
  providedIn: 'root'
})
export class InacapitoGuideService {
  private containerCache: BABYLON.AssetContainer | null = null;
  private isCacheLoading = false;

  // Instancia activa en la escena
  private activeRootNode: BABYLON.TransformNode | null = null;
  private activeMeshes: BABYLON.AbstractMesh[] = [];
  private activeAnimationGroup: BABYLON.AnimationGroup | null = null;

  // Meshes de la línea de ruta en el piso
  private groundLineMeshes: BABYLON.AbstractMesh[] = [];
  /**
   * Materiales, texturas y esqueletos creados por la ruta actual (línea roja
   * de la ruta y la copia de Inacapito). Antes solo se borraban las mallas:
   * en cada búsqueda quedaban en memoria ~6 materiales, 2 texturas y 1
   * esqueleto (prueba de fatiga 2026-11-24: 35 → 83 MB en 94 búsquedas).
   */
  private recursosRuta: { materiales: BABYLON.Material[]; texturas: BABYLON.BaseTexture[]; esqueletos: BABYLON.Skeleton[] } =
    { materiales: [], texturas: [], esqueletos: [] };

  // Puntos del recorrido actual
  private currentWorldPoints: BABYLON.Vector3[] = [];
  private activeStepIndex = 0;
  private isCurrentEntranceTransition = false;
  private isSedeRouteActive = false;
  private activeWorldBounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;

  // Control de animación de movimiento
  private walkObserver: BABYLON.Observer<BABYLON.Scene> | null = null;
  private loopTimeoutId: any = null;
  private currentScene: BABYLON.Scene | null = null;

  // Recorrido automático de la ruta completa
  private autoPlay: {
    total: number;
    cb?: SegmentCallback;
    shouldLoop: () => boolean;
    onFinished?: () => void;
  } | null = null;
  private autoPlayPaused = false;
  private autoPlayResumeTimerId: any = null;

  constructor(private ngZone: NgZone) {}

  /**
   * Pre-carga el modelo glTF de Inacapito si aún no está en cache.
   */
  public async preloadModel(scene: BABYLON.Scene): Promise<void> {
    if (this.containerCache || this.isCacheLoading) return;
    try {
      this.isCacheLoading = true;
      const container = await BABYLON.SceneLoader.LoadAssetContainerAsync(
        '',
        INACAPITO_MODEL_URL,
        scene
      );
      this.containerCache = container;
    } catch (err) {
      console.warn('InacapitoGuideService: No se pudo pre-cargar el modelo de Inacapito:', err);
    } finally {
      this.isCacheLoading = false;
    }
  }

  /**
   * Dibuja la ruta y posiciona a Inacapito al inicio.
   * Retorna los meshes generados (líneas de piso + personaje) para que el llamador pueda
   * gestionar visibilidad/fadeouts durante transiciones de piso.
   * @param isEntranceTransition Si es true, activa una zancada y onda de aparición de portal
   */
  private clampToBounds(point: BABYLON.Vector3): BABYLON.Vector3 {
    if (!this.activeWorldBounds) return point.clone();
    return new BABYLON.Vector3(
      Math.max(this.activeWorldBounds.minX, Math.min(this.activeWorldBounds.maxX, point.x)),
      point.y,
      Math.max(this.activeWorldBounds.minZ, Math.min(this.activeWorldBounds.maxZ, point.z))
    );
  }

  public async setupRoute(
    scene: BABYLON.Scene,
    worldPoints: BABYLON.Vector3[],
    isEntranceTransition = false,
    isSedeRoute = false,
    worldBounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null
  ): Promise<BABYLON.AbstractMesh[]> {
    this.clear();
    this.currentScene = scene;
    this.activeWorldBounds = worldBounds ? { ...worldBounds } : null;
    const boundedPoints = worldPoints.map(p => this.clampToBounds(p));
    this.currentWorldPoints = boundedPoints;
    this.isCurrentEntranceTransition = isEntranceTransition;
    this.isSedeRouteActive = isSedeRoute;

    if (boundedPoints.length < 2) {
      return [];
    }

    // Foto de lo que ya existe: lo que aparezca después lo creó esta ruta.
    const previos = {
      materiales: new Set(scene.materials),
      texturas: new Set(scene.textures),
      esqueletos: new Set(scene.skeletons),
    };

    const createdMeshes: BABYLON.AbstractMesh[] = [];

    // 1. Crear línea punteada y brillante del camino en el piso (guía visual destacada)
    const totalSegments = boundedPoints.length - 1;
    for (let i = 0; i < totalSegments; i++) {
      const from = boundedPoints[i];
      const to   = boundedPoints[i + 1];
      const segDist = BABYLON.Vector3.Distance(from, to);
      if (segDist <= 0.05) continue;

      const segDir = to.subtract(from).normalize();
      const scaleFactor = this.isSedeRouteActive ? 2.8 : 1;
      const dashLength = 0.22 * scaleFactor;
      const gapLength  = 0.14 * scaleFactor;
      const tubeRadius = this.isSedeRouteActive ? 0.11 : 0.045;
      const stepDist   = dashLength + gapLength;

      const mat = new BABYLON.StandardMaterial(`inacapitoRouteMat_${i}`, scene);
      mat.diffuseColor  = new BABYLON.Color3(1.0, 0.15, 0.15); // Rojo INACAP
      mat.emissiveColor = new BABYLON.Color3(1.0, 0.40, 0.40); // Resplandor brillante neón
      mat.specularColor = new BABYLON.Color3(1.0, 0.85, 0.85);
      mat.alpha = 0.95;

      let currentDist = 0;
      let dashIndex = 0;

      while (currentDist < segDist) {
        const dStart = currentDist;
        const dEnd   = Math.min(currentDist + dashLength, segDist);

        if (dEnd - dStart > 0.03) {
          const p1 = from.add(segDir.scale(dStart));
          const p2 = from.add(segDir.scale(dEnd));

          const tube = BABYLON.MeshBuilder.CreateTube(`inacapitoRouteDash_${i}_${dashIndex}`, {
            path: [p1, p2],
            radius: tubeRadius, // grosor nítido y visible
            tessellation: 8,
            cap: BABYLON.Mesh.CAP_ALL,
            updatable: false
          }, scene);

          tube.material = mat;
          tube.isPickable = false;
          tube.checkCollisions = false;
          tube.renderingGroupId = 1;
          tube.metadata = { segmentIndex: i };

          this.groundLineMeshes.push(tube);
          createdMeshes.push(tube);
          dashIndex++;
        }
        currentDist += stepDist;
      }
    }

    // 2. Cargar o instanciar a Inacapito
    try {
      if (!this.containerCache) {
        this.containerCache = await BABYLON.SceneLoader.LoadAssetContainerAsync(
          '',
          INACAPITO_MODEL_URL,
          scene
        );
      }

      const entries = this.containerCache.instantiateModelsToScene(
        name => `inacapito_${name}`,
        false,
        { doNotInstantiate: false }
      );

      this.activeMeshes = entries.rootNodes
        .filter(n => n instanceof BABYLON.AbstractMesh) as BABYLON.AbstractMesh[];
      createdMeshes.push(...this.activeMeshes);

      // Root de Inacapito para mover y rotar con libertad
      const rootNode = new BABYLON.TransformNode('inacapitoGuideRoot', scene);
      this.activeRootNode = rootNode;

      entries.rootNodes.forEach(rn => {
        rn.parent = rootNode;
        rn.getChildMeshes().forEach(m => {
          m.renderingGroupId = 1;
          m.isPickable = false;
          createdMeshes.push(m);
          if (m.material) {
            if (m.material instanceof BABYLON.PBRMaterial) {
              const pbr = m.material.clone(`inacapitoRedPBR_${m.name}`) as BABYLON.PBRMaterial;
              pbr.albedoTexture = null;
              pbr.albedoColor = new BABYLON.Color3(1.0, 0.02, 0.02); // Rojo intenso
              pbr.emissiveColor = new BABYLON.Color3(0.55, 0.0, 0.0); // Brillo rojo intenso para destacar en el mapa
              pbr.roughness = 0.4;
              pbr.metallic = 0.1;
              m.material = pbr;
            } else if (m.material instanceof BABYLON.StandardMaterial) {
              const std = m.material.clone(`inacapitoRedStd_${m.name}`) as BABYLON.StandardMaterial;
              std.diffuseTexture = null;
              std.diffuseColor = new BABYLON.Color3(1.0, 0.02, 0.02);
              std.emissiveColor = new BABYLON.Color3(0.55, 0.0, 0.0);
              m.material = std;
            }
          }
        });
      });

      // Escalar al tamaño deseado
      const scale = this.isSedeRouteActive ? INACAPITO_SEDE_SCALE : INACAPITO_DEFAULT_SCALE;
      rootNode.scaling = new BABYLON.Vector3(scale, scale, scale);

      // Configurar animación de caminar
      if (entries.animationGroups.length > 0) {
        this.activeAnimationGroup = entries.animationGroups[0];
        this.activeAnimationGroup.speedRatio = 1.15; // Ritmo ágil y natural
      }

      // Posicionar en el punto inicial de la ruta
      const startPoint = this.clampToBounds(boundedPoints[0]);
      rootNode.position.copyFrom(startPoint);

      if (boundedPoints.length > 1) {
        const nextPoint = this.clampToBounds(boundedPoints[1]);
        const lookTarget = new BABYLON.Vector3(nextPoint.x, startPoint.y, nextPoint.z);
        rootNode.lookAt(lookTarget);
      }

      if (this.isCurrentEntranceTransition) {
        this.triggerEntrancePortalEffect(startPoint, scene);
      }
    } catch (err) {
      console.error('InacapitoGuideService: Error al instanciar Inacapito:', err);
    }

    // Lo del modelo base (containerCache) se reutiliza entre rutas: nunca se libera aquí.
    const delContenedor = new Set<unknown>([
      ...(this.containerCache?.materials ?? []),
      ...(this.containerCache?.textures ?? []),
      ...(this.containerCache?.skeletons ?? []),
    ]);
    this.recursosRuta = {
      materiales: scene.materials.filter(m => !previos.materiales.has(m) && !delContenedor.has(m)),
      texturas: scene.textures.filter(t => !previos.texturas.has(t) && !delContenedor.has(t)),
      esqueletos: scene.skeletons.filter(k => !previos.esqueletos.has(k) && !delContenedor.has(k)),
    };

    return createdMeshes;
  }

  private activeDirection: BABYLON.Vector3 | null = null;

  public getCurrentPosition(): BABYLON.Vector3 | null {
    if (!this.activeRootNode || this.activeRootNode.isDisposed()) return null;
    return this.activeRootNode.position.clone();
  }

  public getWalkDirection(): BABYLON.Vector3 | null {
    return this.activeDirection ? this.activeDirection.clone() : null;
  }

  // ── Recorrido automático ───────────────────────────────────────────────────

  /**
   * Inicia el recorrido automático: Inacapito camina todos los tramos de la ruta, uno tras otro
   * (cada paso dura al menos AUTO_STEP_MIN_MS), notificando cada paso con `onSegmentDrawn`.
   * Al terminar el último tramo:
   *  - si `shouldLoop()` es true (la ruta espera una confirmación del usuario) vuelve al inicio y repite;
   *  - si no, se detiene en el destino y avisa con `onFinished`.
   */
  public startAutoPlay(
    totalSegments: number,
    onSegmentDrawn?: SegmentCallback,
    shouldLoop: () => boolean = () => false,
    onFinished?: () => void
  ): void {
    this.stopAutoPlay();
    if (totalSegments < 1 || this.currentWorldPoints.length < 2) return;

    this.autoPlay = { total: totalSegments, cb: onSegmentDrawn, shouldLoop, onFinished };
    this.autoPlayPaused = false;
    this.goToStep(0, totalSegments, onSegmentDrawn, 'auto');
  }

  /** Detiene el recorrido automático (Inacapito queda donde esté). */
  public stopAutoPlay(): void {
    this.autoPlay = null;
    this.autoPlayPaused = false;
    if (this.autoPlayResumeTimerId) {
      clearTimeout(this.autoPlayResumeTimerId);
      this.autoPlayResumeTimerId = null;
    }
  }

  public isAutoPlaying(): boolean {
    return this.autoPlay !== null;
  }

  /** El usuario tomó el control con las flechas: pausar el automático y reanudarlo si deja de tocarlas. */
  private pauseAutoPlayForManual(): void {
    if (!this.autoPlay) return;
    this.autoPlayPaused = true;
    if (this.autoPlayResumeTimerId) {
      clearTimeout(this.autoPlayResumeTimerId);
    }
    this.autoPlayResumeTimerId = setTimeout(() => {
      this.autoPlayResumeTimerId = null;
      this.autoPlayPaused = false;
    }, AUTO_RESUME_AFTER_MANUAL_MS);
  }

  /**
   * Al llegar al final de un tramo, programa el paso siguiente (o el cierre / la repetición
   * si era el último). Inacapito descansa de pie mientras espera, en vez de caminar en el lugar.
   */
  private scheduleAutoAdvance(stepIdx: number, walkStartMs: number): void {
    const ap = this.autoPlay;
    if (!ap) return;

    const isLastStep = stepIdx + 1 >= ap.total;
    const elapsed = performance.now() - walkStartMs;

    let delay: number;
    if (isLastStep) {
      delay = ap.shouldLoop() ? AUTO_LOOP_RESTART_MS : AUTO_FINISH_PAUSE_MS;
    } else {
      delay = Math.max(AUTO_ARRIVAL_PAUSE_MS, AUTO_STEP_MIN_MS - elapsed);
    }

    if (delay >= 900 && this.activeAnimationGroup) {
      this.activeAnimationGroup.stop();
    }

    this.loopTimeoutId = setTimeout(() => {
      this.loopTimeoutId = null;
      const current = this.autoPlay;
      if (!current || this.autoPlayPaused || this.activeStepIndex !== stepIdx) return;

      if (!isLastStep) {
        this.goToStep(stepIdx + 1, current.total, current.cb, 'auto');
        return;
      }

      if (current.shouldLoop()) {
        this.goToStep(0, current.total, current.cb, 'auto');
      } else {
        const finished = current.onFinished;
        this.stopAutoPlay();
        finished?.();
      }
    }, delay);
  }

  /**
   * Muestra y anima a Inacapito a lo largo del segmento indicado.
   * Mientras el usuario permanece en ese paso, Inacapito camina en bucle
   * demostrando la dirección. Al avanzar al siguiente paso, Inacapito
   * cambia al nuevo tramo inmediatamente.
   *
   * Con el recorrido automático activo, el último tramo también se camina (antes Inacapito
   * saltaba al destino y se quedaba quieto). `source` indica si el paso lo pidió el usuario
   * con las flechas ('manual', pausa el automático unos segundos) o el propio recorrido ('auto').
   */
  public goToStep(
    stepIndex: number,
    totalSegments: number,
    onSegmentDrawn?: SegmentCallback,
    source: 'manual' | 'auto' = 'manual'
  ): void {
    if (source === 'manual') {
      this.pauseAutoPlayForManual();
    }

    this.activeStepIndex = stepIndex;
    const clampedIdx = Math.max(0, Math.min(stepIndex, this.currentWorldPoints.length - 2));
    const isLast = (stepIndex + 1) >= totalSegments;

    // Resaltar el segmento activo en la línea del suelo punteada y brillante
    this.groundLineMeshes.forEach((mesh) => {
      const segIdx = (mesh.metadata as any)?.segmentIndex;
      if (mesh.material && mesh.material instanceof BABYLON.StandardMaterial) {
        mesh.material.alpha = (segIdx === clampedIdx) ? 1.0 : 0.38;
      }
    });

    if (this.currentWorldPoints.length < 2) return;

    const from = this.currentWorldPoints[clampedIdx];
    const to   = this.currentWorldPoints[clampedIdx + 1];

    if (onSegmentDrawn) {
      const midpoint = new BABYLON.Vector3(
        (from.x + to.x) / 2,
        (from.y + to.y) / 2,
        (from.z + to.z) / 2
      );
      onSegmentDrawn(clampedIdx, totalSegments, midpoint, isLast);
    }

    if (!this.activeRootNode) return;

    if (isLast && totalSegments > 1 && !this.autoPlay) {
      // Último paso (sin recorrido automático): Inacapito se ubica en el destino y descansa de pie
      this.stopCurrentWalk();
      this.activeRootNode.position.copyFrom(this.clampToBounds(to));
      if (this.activeAnimationGroup) {
        this.activeAnimationGroup.stop();
      }
      return;
    }

    // Iniciar caminata animada a lo largo del segmento
    this.startSegmentWalk(this.clampToBounds(from), this.clampToBounds(to), clampedIdx);
  }

  /**
   * Anima a Inacapito caminando de 'from' a 'to'. Con el recorrido automático activo, al llegar
   * programa el paso siguiente. Si no (o si el usuario tomó el control con las flechas), espera
   * brevemente y repite el tramo para seguir indicando la ruta.
   */
  private startSegmentWalk(from: BABYLON.Vector3, to: BABYLON.Vector3, expectedStepIdx: number): void {
    this.stopCurrentWalk();

    if (!this.activeRootNode || !this.currentScene) return;

    const rootNode = this.activeRootNode;
    const scene = this.currentScene;

    // Orientar a Inacapito hacia el destino del segmento (manteniendo eje Y)
    const dir = new BABYLON.Vector3(to.x - from.x, 0, to.z - from.z);
    this.activeDirection = dir.lengthSquared() > 0.0001 ? dir.normalize() : this.activeDirection;
    const lookTarget = new BABYLON.Vector3(to.x, from.y, to.z);
    rootNode.position.copyFrom(from);
    rootNode.lookAt(lookTarget);

    // Iniciar la animación de caminar
    if (this.activeAnimationGroup && !this.activeAnimationGroup.isPlaying) {
      this.activeAnimationGroup.play(true);
    }

    const distance = BABYLON.Vector3.Distance(from, to);
    const speed = this.isSedeRouteActive ? 6.5 : 1.6; // unidades por segundo
    const durationMs = this.isSedeRouteActive
      ? Math.max(900, Math.min(3600, (distance / speed) * 1000))
      : Math.max(1200, Math.min(4500, (distance / speed) * 1000));

    const startTime = performance.now();

    this.walkObserver = scene.onBeforeRenderObservable.add(() => {
      // Verificar si el paso sigue siendo el actual
      if (this.activeStepIndex !== expectedStepIdx) {
        this.stopCurrentWalk();
        return;
      }

      const elapsed = performance.now() - startTime;
      const progress = Math.min(1.0, elapsed / durationMs);

      // Interpolación lineal de la posición dentro de los límites del mapa
      const nextPos = this.clampToBounds(new BABYLON.Vector3(
        from.x + (to.x - from.x) * progress,
        from.y + (to.y - from.y) * progress,
        from.z + (to.z - from.z) * progress
      ));
      rootNode.position.copyFrom(nextPos);

      // Zancada de entrada natural al aparecer desde el conector inter-edificio
      if (this.isCurrentEntranceTransition && expectedStepIdx === 0) {
        const entranceFactor = Math.min(1.0, progress / 0.35);
        const baseScale = this.isSedeRouteActive ? INACAPITO_SEDE_SCALE : INACAPITO_DEFAULT_SCALE;
        const curScale = baseScale * (0.82 + 0.18 * entranceFactor);
        rootNode.scaling.set(curScale, curScale, curScale);
      }

      if (progress >= 1.0) {
        // Llegó al final del segmento
        this.stopCurrentWalk();

        // Recorrido automático: pasar al siguiente tramo (o repetir / terminar si era el último)
        if (this.autoPlay && !this.autoPlayPaused) {
          this.scheduleAutoAdvance(expectedStepIdx, startTime);
          return;
        }

        // Si el usuario aún sigue en este paso, pausar un momento y reiniciar
        this.loopTimeoutId = setTimeout(() => {
          if (this.activeStepIndex === expectedStepIdx && this.activeRootNode) {
            this.startSegmentWalk(from, to, expectedStepIdx);
          }
        }, 600);
      }
    });
  }

  /**
   * Genera un efecto de onda expansiva translúcida en los pies al emerger por el punto de acceso.
   */
  private triggerEntrancePortalEffect(point: BABYLON.Vector3, scene: BABYLON.Scene): void {
    try {
      const ring = BABYLON.MeshBuilder.CreateTorus('entrancePortalRing', {
        diameter: 0.6,
        thickness: 0.04,
        tessellation: 32
      }, scene);
      ring.position = new BABYLON.Vector3(point.x, point.y + 0.04, point.z);
      ring.rotation.x = Math.PI / 2;

      const ringMat = new BABYLON.StandardMaterial('entrancePortalRingMat', scene);
      ringMat.diffuseColor = new BABYLON.Color3(0.15, 0.75, 1.0);
      ringMat.emissiveColor = new BABYLON.Color3(0.2, 0.85, 1.0);
      ringMat.specularColor = BABYLON.Color3.Black();
      ringMat.alpha = 0.9;
      ring.material = ringMat;
      ring.renderingGroupId = 1;
      ring.isPickable = false;

      const startTime = performance.now();
      const duration = 1200;
      const observer = scene.onBeforeRenderObservable.add(() => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(1.0, elapsed / duration);
        const scale = 1.0 + progress * 2.5;
        ring.scaling.set(scale, scale, 1.0);
        ringMat.alpha = (1.0 - progress) * 0.9;
        if (progress >= 1.0) {
          scene.onBeforeRenderObservable.remove(observer);
          ring.dispose();
          ringMat.dispose();
        }
      });
    } catch (err) {
      console.warn('InacapitoGuideService: Error al generar efecto de portal:', err);
    }
  }

  /**
   * Detiene el observador de caminata actual y timers pendientes.
   */
  private stopCurrentWalk(): void {
    if (this.walkObserver && this.currentScene) {
      this.currentScene.onBeforeRenderObservable.remove(this.walkObserver);
      this.walkObserver = null;
    }
    if (this.loopTimeoutId) {
      clearTimeout(this.loopTimeoutId);
      this.loopTimeoutId = null;
    }
  }

  /**
   * Retorna la cantidad de segmentos de la ruta cargada.
   */
  public getSegmentCount(): number {
    return Math.max(0, this.currentWorldPoints.length - 1);
  }

  /**
   * Limpia y desecha todos los meshes y animaciones activas.
   */
  public clear(): void {
    this.stopAutoPlay();
    this.stopCurrentWalk();
    this.activeDirection = null;

    if (this.activeAnimationGroup) {
      this.activeAnimationGroup.stop();
      this.activeAnimationGroup.dispose();
      this.activeAnimationGroup = null;
    }

    if (this.activeRootNode) {
      this.activeRootNode.dispose(false, true);
      this.activeRootNode = null;
    }

    this.activeMeshes.forEach(m => {
      if (!m.isDisposed()) m.dispose();
    });
    this.activeMeshes = [];

    this.groundLineMeshes.forEach(m => {
      if (!m.isDisposed()) m.dispose();
    });
    this.groundLineMeshes = [];

    // Liberar lo que creó la ruta (después de las mallas que los usaban)
    this.recursosRuta.esqueletos.forEach(k => k.dispose());
    this.recursosRuta.materiales.forEach(m => m.dispose(false, false));
    this.recursosRuta.texturas.forEach(t => t.dispose());
    this.recursosRuta = { materiales: [], texturas: [], esqueletos: [] };

    this.currentWorldPoints = [];
    this.activeStepIndex = 0;
    this.isSedeRouteActive = false;
    this.activeWorldBounds = null;
    this.currentScene = null;
  }
}