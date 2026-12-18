import { Component, HostListener, signal } from '@angular/core';
import { CommonModule } from '@angular/common';

export interface BuildingItem {
  id: string;
  name: string;
  description: string;
  foto?: string;
}

export interface ContributionHighlight {
  icono: string;
  titulo: string;
  detalle: string;
}

export interface VisualEvidence {
  titulo: string;
  subtitulo: string;
  etiqueta: string;
  imagen: string;
}

export interface CodeHighlight {
  archivo: string;
  lenguaje: string;
  resumen: string;
  codigo: string;
}

export interface VisualMetric {
  valor: string;
  etiqueta: string;
  progreso: number;
  color: string;
}

export interface BuildingColorChip {
  id: string;
  nombre: string;
  pisos: string[];
  color: string;
  glow: string;
  imagen3d: string;
  detalle: string;
  badge?: string;
}

export interface RouteScenario {
  id: string;
  titulo: string;
  meta: string;
  pasos: { icono: string; nombre: string; sub: string; detalle: string }[];
}

export interface HexLayerInfo {
  titulo: string;
  archivo: string;
  detalle: string;
  color: string;
}

export interface FirestoreCollectionView {
  id: string;
  nombre: string;
  badge: string;
  campos: { clave: string; valor: string }[];
  nota: string;
}

export interface Developer {
  id: string;
  nombre: string;
  carrera: string;
  rol: string;
  descripcion: string;
  iniciales: string;
  avatarColor: string;
  foto?: string;
  github?: string;
  linkedin?: string;
  especialidades?: string[];
  metricasVisuales?: VisualMetric[];
  visualTipo?: 'rutas-3d' | 'visor-colores' | 'datos-movil';
  paletaEdificios?: BuildingColorChip[];
  aportesMapa?: ContributionHighlight[];
  evidenciasVisuales?: VisualEvidence[];
  codigoDestacado?: CodeHighlight[];
  edificiosModelados?: BuildingItem[];
}

@Component({
  selector: 'app-developer-panel',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './developer-panel.component.html',
  styleUrls: ['./developer-panel.component.scss']
})
export class DeveloperPanelComponent {
  // Estado reactivo con Signals
  public isOpen = signal<boolean>(false);
  public activeDevId = signal<string>('valentina');
  public lightboxImage = signal<string | null>(null);
  public lightboxTitle = signal<string>('');
  public lightboxSubtitle = signal<string>('');
  public lightboxGallery = signal<VisualEvidence[]>([]);
  public lightboxIndex = signal<number>(0);

  // Estados interactivos por integrante
  public activeRouteIdx = signal<number>(0);
  public activeRouteStep = signal<number>(0);
  public activeHexIdx = signal<number>(0);
  public activeJanierBuildingId = signal<string>('F');
  public activeJanierHudTab = signal<number>(0);
  public activeDbTabIdx = signal<number>(0);
  public activePhoneTabIdx = signal<number>(1);

  private photoErrors = new Set<string>();

  public readonly routeScenarios: RouteScenario[] = [
    {
      id: 'sede-a106',
      titulo: 'Sede → Sala A106',
      meta: 'Grafo exterior + interior · Codo 90° · 38 m',
      pasos: [
        { icono: '📍', nombre: 'Sede Renca', sub: 'Origen GPS', detalle: 'Punto de inicio exterior en plano cartográfico sobre cota cero (Y=0.05).' },
        { icono: '🚪', nombre: 'Acceso Edif. A', sub: 'Transición', detalle: 'Carrier lateral entra al modelo 3D de Edificio A sin mover la cámara de golpe.' },
        { icono: '📐', nombre: 'Pasillo Piso 1', sub: 'Waypoints A*', detalle: 'Polilínea roja suavizada con codos ortogonales y flechas direccionales.' },
        { icono: '🎯', nombre: 'Sala A106', sub: 'Inacapito 3D', detalle: 'Inacapito llega al destino, activa el pulso de meta y enfoca la sala.' }
      ]
    },
    {
      id: 'a-p1-p3',
      titulo: 'Edif. A Piso 1 → 3',
      meta: 'Multi-piso vertical · 2 cambios de elevación',
      pasos: [
        { icono: '🟦', nombre: 'A102 (P1)', sub: 'Elevación 0.05', detalle: 'Inicio en primer piso calculado con heurística euclidiana 3D en AStarAlgorithm.js.' },
        { icono: '🪜', nombre: 'Escalera Norte', sub: 'Nodo puente', detalle: 'Arista vertical conecta grafo de Piso 1 con Piso 2 y Piso 3.' },
        { icono: '⬆️', nombre: 'Subida Piso 3', sub: 'Carrier Y +0.86', detalle: 'Transición vertical animada con offset en Y para cargar Edificio A Piso 3.' },
        { icono: '🎯', nombre: 'Sala A308', sub: 'Destino P3', detalle: 'Malla A308 resaltada con luz guía e Inacapito posicionado en la puerta.' }
      ]
    },
    {
      id: 'a-to-b',
      titulo: 'Edif. A ↔ Edif. B',
      meta: 'Inter-edificio · Patio Inglés + Conexión B',
      pasos: [
        { icono: '🟧', nombre: 'Salida Edif. A', sub: 'Umbral P1', detalle: 'Tramo interior hasta el portal de conexión hacia el campus exterior.' },
        { icono: '🏙️', nombre: 'Explanada Sede', sub: 'Cruce exterior', detalle: 'Recorrido sobre la maqueta urbana entre edificios con iluminación diurna.' },
        { icono: '🟦', nombre: 'Ingreso Edif. B', sub: 'Dock Yaw', detalle: 'Alineación automática de rotación y cambio de escena hacia Edificio B.' },
        { icono: '🎯', nombre: 'Taller B204', sub: 'Meta final', detalle: 'Cálculo unificado de principio a fin entregado en un único JSON enriquecido.' }
      ]
    }
  ];

  public readonly hexLayers: HexLayerInfo[] = [
    {
      titulo: '🌐 Adaptadores HTTP / BabylonJS',
      archivo: 'backEnd/src/api/infrastructure + frontend/map3d',
      detalle: 'Controladores Express, rate limiting y motor WebGL a 59.9 FPS con limpieza de recursos.',
      color: '#a855f7'
    },
    {
      titulo: '⚙️ Casos de Uso',
      archivo: 'backEnd/src/api/application/use-cases',
      detalle: 'Orquestan CalcularRuta y consulta de espacios sin acoplarse a Express ni Firebase.',
      color: '#38bdf8'
    },
    {
      titulo: '🧠 Dominio Puro (Grafo + A*)',
      archivo: 'backEnd/src/api/domain/algorithms/AStarAlgorithm.js',
      detalle: 'Nodos 3D, aristas multi-piso, heurística euclidiana y suavizado geométrico de trayectos.',
      color: '#f59e0b'
    },
    {
      titulo: '🗄️ Puertos → Firestore + Caché RAM',
      archivo: 'backEnd/src/api/infrastructure/persistence',
      detalle: 'Repositorios desacoplados con caché en memoria que reduce tiempos de respuesta a ~2 ms.',
      color: '#34d399'
    }
  ];

  public readonly firestoreCollections: FirestoreCollectionView[] = [
    {
      id: 'edificios',
      nombre: 'Edificios',
      badge: 'A .. M',
      nota: 'Catálogo maestro de cuerpos y elevaciones por edificio en Sede Renca.',
      campos: [
        { clave: 'id', valor: '"G"' },
        { clave: 'nombre', valor: '"Edificio G"' },
        { clave: 'pisos', valor: '["Piso 1", "Entrepiso", "Piso 2", "Piso 3"]' },
        { clave: 'accesosExterior', valor: 'true' }
      ]
    },
    {
      id: 'locaciones',
      nombre: 'Locaciones',
      badge: 'Salas & Servicios',
      nota: 'Coordenadas 3D calibradas por piso para salas, baños, oficinas y puntos clave.',
      campos: [
        { clave: 'nombre', valor: '"Sala C204"' },
        { clave: 'edificio', valor: '"C" · "Piso 2"' },
        { clave: 'coordenadas', valor: '{ x: -2.40, y: 0.41, z: 4.85 }' },
        { clave: 'tipo', valor: '"aula" | "bano" | "oficina"' }
      ]
    },
    {
      id: 'paths',
      nombre: 'NavigationPaths',
      badge: 'Grafos & Escaleras',
      nota: 'Waypoints de pasillos, escaleras y umbrales para unir rutas entre pisos y edificios.',
      campos: [
        { clave: 'edgeId', valor: '"C_P1_ESC -> C_P2_ESC"' },
        { clave: 'peso', valor: '4.2 m (multi-piso)' },
        { clave: 'puntos', valor: '[{ x, y, z }, ...]' },
        { clave: 'cacheTTL', valor: 'Hit en RAM (0.0019 s)' }
      ]
    },
    {
      id: 'auth',
      nombre: 'AdminAuth',
      badge: '11/11 Tests OK',
      nota: 'Middleware criptográfico con SHA-256 y timingSafeEqual para proteger escrituras.',
      campos: [
        { clave: 'header', valor: '"Authorization: Bearer <token>"' },
        { clave: 'comparacion', valor: 'crypto.timingSafeEqual(sha256)' },
        { clave: 'rechazos', valor: '401 Unauthorized / 400 Bad Request' },
        { clave: 'saneamiento', valor: 'Whitelist de campos y anti-XSS' }
      ]
    }
  ];

  public onPhotoError(id: string): void {
    this.photoErrors.add(id);
  }

  public hasPhotoError(id: string): boolean {
    return this.photoErrors.has(id);
  }

  public openLightbox(src: string, gallery?: VisualEvidence[], index = 0, title = '', subtitle = ''): void {
    if (gallery && gallery.length > 0) {
      const safeIdx = Math.max(0, Math.min(index, gallery.length - 1));
      this.lightboxGallery.set(gallery);
      this.lightboxIndex.set(safeIdx);
      this.lightboxImage.set(gallery[safeIdx].imagen);
      this.lightboxTitle.set(gallery[safeIdx].titulo);
      this.lightboxSubtitle.set(gallery[safeIdx].subtitulo);
      return;
    }
    this.lightboxGallery.set([]);
    this.lightboxIndex.set(0);
    this.lightboxImage.set(src);
    this.lightboxTitle.set(title);
    this.lightboxSubtitle.set(subtitle);
  }

  public stepLightbox(delta: number): void {
    const list = this.lightboxGallery();
    if (list.length <= 1) return;
    const next = (this.lightboxIndex() + delta + list.length) % list.length;
    this.lightboxIndex.set(next);
    this.lightboxImage.set(list[next].imagen);
    this.lightboxTitle.set(list[next].titulo);
    this.lightboxSubtitle.set(list[next].subtitulo);
  }

  public closeLightbox(): void {
    this.lightboxImage.set(null);
    this.lightboxGallery.set([]);
    this.lightboxTitle.set('');
    this.lightboxSubtitle.set('');
  }

  // Arreglo editable de los 10 edificios modelados por Tomas Palma (SIN MODIFICAR)
  public readonly edificios: BuildingItem[] = [
    {
      id: 'A',
      name: 'Edificio A',
      description: 'Edificio A — [Aulas y laboratorios principales de la sede]',
      foto: ''
    },
    {
      id: 'B',
      name: 'Edificio B',
      description: 'Edificio B — [Talleres de especialidad y salas de clases]',
      foto: ''
    },
    {
      id: 'D',
      name: 'Edificio D',
      description: 'Edificio D — [Aulas técnicas y áreas de estudio]',
      foto: ''
    },
    {
      id: 'E',
      name: 'Edificio E',
      description: 'Edificio E — [Laboratorios de computación y salas de clases]',
      foto: ''
    },
    {
      id: 'F',
      name: 'Edificio F',
      description: 'Edificio F — [Dependencias académicas y salas especializadas]',
      foto: ''
    },
    {
      id: 'G',
      name: 'Edificio G',
      description: 'Edificio G — [Aulas docentes y salas de profesores]',
      foto: ''
    },
    {
      id: 'H',
      name: 'Edificio H',
      description: 'Edificio H — [Talleres mecánicos y laboratorios industriales]',
      foto: ''
    },
    {
      id: 'J',
      name: 'Edificio J',
      description: 'Edificio J — [Salas de clases y espacios de especialidad]',
      foto: ''
    },
    {
      id: 'K',
      name: 'Edificio K',
      description: 'Edificio K — [Gimnasio y áreas de recreación y bienestar]',
      foto: ''
    },
    {
      id: 'L',
      name: 'Edificio L',
      description: 'Edificio L — [Casino y cafetería central]',
      foto: ''
    }
  ];

  // Arreglo tipado con los 4 integrantes del equipo
  public readonly developers: Developer[] = [
    {
      id: 'valentina',
      nombre: 'Valentina Ríos',
      carrera: 'Ingeniería Informática',
      rol: 'Líder de equipo · Desarrolladora BackEnd y FrontEnd',
      descripcion:
        'Lideró la arquitectura hexagonal del proyecto y coordinó la integración entre el motor 3D BabylonJS y el backend en Node.js/Express. Diseñó el sistema de grafos y rutas multi-piso con algoritmo A*, el entorno urbano cartográfico de la Sede, la mascota guía Inacapito y las transiciones cinemáticas entre edificios y pisos.',
      iniciales: 'VR',
      avatarColor: 'linear-gradient(135deg, #7c3aed, #a855f7)',
      foto: 'assets/team/valentina-rios.jpg',
      github: '',
      linkedin: '',
      especialidades: [
        'Arquitectura Hexagonal',
        'Algoritmo A* & Grafos',
        'BabylonJS WebGL',
        'Transiciones 3D',
        'Guía Inacapito'
      ],
      visualTipo: 'rutas-3d',
      metricasVisuales: [
        { valor: '59.9 FPS', etiqueta: 'Renderizado WebGL estable', progreso: 98, color: '#a855f7' },
        { valor: '7.5 MB', etiqueta: 'Memoria GPU Sede 3D', progreso: 86, color: '#38bdf8' },
        { valor: '4 Capas', etiqueta: 'Arquitectura Hexagonal', progreso: 100, color: '#34d399' }
      ],
      aportesMapa: [
        {
          icono: '🧭',
          titulo: 'Motor de Rutas A* Multi-Piso',
          detalle: 'Cálculo de trayectos óptimos con waypoints, flechas direccionales, codos en L de 90° y polilínea suavizada entre edificios y pisos.'
        },
        {
          icono: '🏙️',
          titulo: 'Entorno Cartográfico y Sede 3D',
          detalle: 'Construyó el plano urbano con calles, iluminación diurna, patio inglés Piso -1 y calibración de cota cero para 59.9 FPS estables.'
        },
        {
          icono: '🎬',
          titulo: 'Transiciones Cinemáticas & Inacapito',
          detalle: 'Programó las transiciones laterales/verticales entre edificios y el servicio del personaje 3D animado con limpieza de memoria WebGL.'
        }
      ],
      evidenciasVisuales: [
        {
          titulo: 'Campus Sede Renca 3D Completo',
          subtitulo: 'Vista isométrica de la maqueta urbana con edificios, canchas y áreas verdes.',
          etiqueta: 'Modelo 3D',
          imagen: 'assets/team/showcase/sede-campus-3d.png'
        },
        {
          titulo: 'Sede Renca 3D & Telemetría WebGL',
          subtitulo: 'Campus en vivo a 59.9 FPS y 7.5 MB de memoria GPU.',
          etiqueta: 'Escena 3D',
          imagen: 'assets/team/showcase/sede-3d-telemetria.jpg'
        },
        {
          titulo: 'Edificio A Multi-Piso (P1–P3)',
          subtitulo: 'Despiece vertical Piso 1, 2 y 3 conectado mediante nodos de escalera.',
          etiqueta: 'Multi-Piso',
          imagen: 'assets/team/showcase/edif-a-multipiso.png'
        },
        {
          titulo: 'Edificio B Multi-Piso (P1–P3)',
          subtitulo: 'Transiciones cinemáticas con carriers independientes y docking.',
          etiqueta: 'Transiciones',
          imagen: 'assets/team/showcase/edif-b-multipiso.png'
        },
        {
          titulo: 'Respuesta JSON de Ruta Enriquecida',
          subtitulo: 'Waypoints 3D, ángulos de flechas y polilínea suavizada desde la API.',
          etiqueta: 'Backend A*',
          imagen: 'assets/team/showcase/ruta-json-waypoints.jpg'
        }
      ],
      codigoDestacado: [
        {
          archivo: 'backEnd/.../AStarAlgorithm.js',
          lenguaje: 'JavaScript',
          resumen: 'Búsqueda de camino óptimo en grafo multi-piso usando distancia euclidiana 3D como heurística.',
          codigo: `const heuristic = (nodeA, nodeB) => {
  if (!nodeA?.point3d || !nodeB?.point3d) return 0;
  return nodeA.point3d.distanceTo(nodeB.point3d);
};

const tentativeG = (gScore.get(currentId) ?? Infinity) + edge.weight;
if (tentativeG < (gScore.get(neighborId) ?? Infinity)) {
  cameFrom.set(neighborId, currentId);
  gScore.set(neighborId, tentativeG);
  fScore.set(neighborId, tentativeG + heuristic(neighborNode, goalNode));
}`
        },
        {
          archivo: 'frontend/.../babylon-scene.service.ts',
          lenguaje: 'TypeScript',
          resumen: 'Carriers independientes para animar transiciones laterales y verticales entre edificios sin alterar el centrado de cada .obj.',
          codigo: `const incomingCarrier = new BABYLON.TransformNode('incomingTransitionCarrier', this.scene);
incomingRoot.parent = incomingCarrier;

if (isLateral) {
  incomingCarrier.position.set(startX, 0, startZ);
  incomingCarrier.rotation.y = dockYaw;
} else {
  incomingStartY = direction === 'up' ? incomingBaseY + OFFSET_Y : incomingBaseY - OFFSET_Y;
  incomingRoot.position.y = incomingStartY;
}`
        }
      ]
    },
    {
      id: 'janier',
      nombre: 'Janier Torres',
      carrera: 'Ingeniería Informática',
      rol: 'Desarrollador FrontEnd (encargado del frontend)',
      descripcion:
        'Encargado de la experiencia interactiva del visor 3D en Angular: integró y configuró los edificios F, G, H, J, K, L y M en el mapa con su color identificativo, rediseñó el selector en grilla de edificios y pisos, implementó el seguimiento automático de cámara sobre Inacapito con límites sobre el suelo, calibró accesos exteriores desde la Sede (A, B, H, J) y optimizó paneles y controles táctiles.',
      iniciales: 'JT',
      avatarColor: 'linear-gradient(135deg, #2563eb, #38bdf8)',
      foto: 'assets/team/janier-torres.jpg',
      github: '',
      linkedin: '',
      especialidades: [
        'Angular & UI/UX',
        'Seguimiento Cámara 3D',
        'Edificios F, G, H, J, K, L, M',
        'Accesos desde Sede',
        'Grilla & Controles Sticky'
      ],
      visualTipo: 'visor-colores',
      metricasVisuales: [
        { valor: '96 / 100', etiqueta: 'Accesibilidad Lighthouse', progreso: 96, color: '#34d399' },
        { valor: '7 Edif.', etiqueta: 'Integrados (F, G, H, J, K, L, M)', progreso: 100, color: '#38bdf8' },
        { valor: '13.8 : 1', etiqueta: 'Contraste WCAG 2.1 AA', progreso: 95, color: '#fbbf24' }
      ],
      paletaEdificios: [
        {
          id: 'F',
          nombre: 'Edificio F',
          pisos: ['Piso 1', 'Piso 2'],
          color: '#38d9fa',
          glow: 'rgba(56, 217, 250, 0.45)',
          imagen3d: 'assets/team/showcase/edif-f-3d.png',
          detalle: 'Integró Piso 1 y Piso 2 (.obj/.mtl), salas F201–F207 y color celeste en el mapa de Sede.',
          badge: 'F–M'
        },
        {
          id: 'G',
          nombre: 'Edificio G',
          pisos: ['Piso 1', 'Entrepiso', 'Piso 2', 'Piso 3'],
          color: '#f5b859',
          glow: 'rgba(245, 184, 89, 0.45)',
          imagen3d: 'assets/team/showcase/edif-g-3d.png',
          detalle: 'Integró Piso 1, Entrepiso, Piso 2 y Piso 3 completos junto con coordenadas de sus salas.',
          badge: '4 Pisos'
        },
        {
          id: 'H',
          nombre: 'Edificio H',
          pisos: ['Piso 1'],
          color: '#fae652',
          glow: 'rgba(250, 230, 82, 0.45)',
          imagen3d: 'assets/team/showcase/edif-h-3d.png',
          detalle: 'Integró Edificio H (H101–H106), su resaltado amarillo y rutas desde el acceso exterior.',
          badge: 'Nuevo'
        },
        {
          id: 'J',
          nombre: 'Edificio J',
          pisos: ['Piso 1', 'Piso 2'],
          color: '#949ef5',
          glow: 'rgba(148, 158, 245, 0.45)',
          imagen3d: 'assets/team/showcase/edif-j-3d.png',
          detalle: 'Integró J Piso 1 y 2 en BuildingRegistryService y conectó entradas/salidas desde la Sede.',
          badge: 'Nuevo'
        },
        {
          id: 'K',
          nombre: 'Edificio K',
          pisos: ['Piso 1', 'Piso 2'],
          color: '#f094ad',
          glow: 'rgba(240, 148, 173, 0.45)',
          imagen3d: 'assets/team/showcase/edif-k-3d.png',
          detalle: 'Integró K Piso 1 y 2 y corrigió el mapeo en Sede separando mallas L / L_mm* de L_Anexo.',
          badge: 'Nuevo'
        },
        {
          id: 'L',
          nombre: 'Edificio L',
          pisos: ['Piso 1'],
          color: '#73e6b8',
          glow: 'rgba(115, 230, 184, 0.45)',
          imagen3d: 'assets/team/showcase/edif-l-3d.png',
          detalle: 'Integró L Piso 1 (L101–L106) y aisló L_Anexo para evitar falsos positivos al hacer clic.',
          badge: 'Nuevo'
        },
        {
          id: 'M',
          nombre: 'Edificio M',
          pisos: ['Piso 1'],
          color: '#f585c7',
          glow: 'rgba(245, 133, 199, 0.45)',
          imagen3d: 'assets/team/showcase/edif-m-3d.png',
          detalle: 'Integró M Piso 1 excluyendo la losa Sector_M de la selección para mantener el resaltado limpio.',
          badge: 'Nuevo'
        }
      ],
      aportesMapa: [
        {
          icono: '🎥',
          titulo: 'Seguimiento Automático "GPS 3D"',
          detalle: 'Cámara dinámica que sigue a Inacapito mirando al frente, respeta límites sobre el suelo (clampCameraAboveGround) y se aleja al llegar.'
        },
        {
          icono: '🏛️',
          titulo: 'Integración Edificios F, G, H, J, K, L y M',
          detalle: 'Incorporó los modelos .obj/.mtl, separó mallas de la Sede sin falsos clics, asignó colores propios y calibró accesos desde Sede en A, B, H y J.'
        },
        {
          icono: '🎛️',
          titulo: 'Selector en Grilla, NavDrawer y Buscador',
          detalle: 'Rediseñó el selector de edificios en grilla rápida, el menú lateral por categorías, tarjetas de sala y controles sticky desplazables en móvil.'
        }
      ],
      evidenciasVisuales: [
        {
          titulo: 'Expansión en Sede: F, G, H, J, K, L y M',
          subtitulo: 'Identidad cromática aplicada sobre los edificios integrados en el campus 3D.',
          etiqueta: 'Sede 3D',
          imagen: 'assets/team/showcase/sede-expansion-fm.png'
        },
        {
          titulo: 'Visor Interactivo 3D (Edificio G · Piso 2)',
          subtitulo: 'Selector de pisos/edificios, buscador superior, brújula y controles de zoom.',
          etiqueta: 'Frontend UI',
          imagen: 'assets/team/showcase/visor-edificio-g.jpg'
        },
        {
          titulo: 'Edificio G · 4 Niveles Integrados',
          subtitulo: 'Piso 1, Entrepiso, Piso 2 y Piso 3 calibrados en el registro de edificios.',
          etiqueta: 'Modelo 3D',
          imagen: 'assets/team/showcase/edif-g-3d.png'
        },
        {
          titulo: 'Auditoría Lighthouse: 96/100 Accesibilidad',
          subtitulo: 'Alto contraste WCAG, etiquetas ARIA y vista responsiva móvil.',
          etiqueta: 'Accesibilidad',
          imagen: 'assets/team/showcase/lighthouse-accesibilidad.png'
        }
      ],
      codigoDestacado: [
        {
          archivo: 'frontend/.../babylon-scene.service.ts',
          lenguaje: 'TypeScript',
          resumen: 'Seguimiento suave de cámara sobre Inacapito proyectando la vista hacia su dirección de caminata.',
          codigo: `private followInacapitoInRenderLoop(): void {
  if (!this.isFollowingInacapito || this.isUserInteracting || !this.camera) return;
  const pos = this.inacapitoGuide.getCurrentPosition();
  if (!pos) return;

  const dir = this.inacapitoGuide.getWalkDirection();
  const lookAhead = dir ? dir.scale(2.0) : BABYLON.Vector3.Zero();
  const desiredTarget = new BABYLON.Vector3(pos.x + lookAhead.x, pos.y + 0.5, pos.z + lookAhead.z);
  this.camera.target = BABYLON.Vector3.Lerp(this.camera.target, desiredTarget, 0.08);
}`
        },
        {
          archivo: 'frontend/.../floor-selector.component.html',
          lenguaje: 'HTML / Angular',
          resumen: 'Grilla compacta para seleccionar cualquier edificio del campus en un toque.',
          codigo: `<div class="building-grid">
  <button
    *ngFor="let bld of availableBuildings"
    class="building-tile"
    type="button"
    [title]="bld.name"
    (click)="selectBuilding(bld.id)">
    <span class="building-tile__letter">{{ bld.id }}</span>
    <span class="building-tile__sub">Edif.</span>
  </button>
</div>`
        }
      ]
    },
    {
      id: 'vicente',
      nombre: 'Vicente Chandia',
      carrera: 'Ingeniería Informática',
      rol: 'Encargado de la Base de Datos (FullStack)',
      descripcion:
        'Diseñó, levantó y sincronizó la base de datos en Firebase Firestore (edificios, locaciones, salas, baños, oficinas y coordenadas 3D), reforzó la seguridad de los endpoints administrativos con ADMIN_TOKEN y pruebas automatizadas, y optimizó la vista móvil y el recorrido continuo en bucle de Inacapito.',
      iniciales: 'VC',
      avatarColor: 'linear-gradient(135deg, #059669, #34d399)',
      foto: '',
      github: '',
      linkedin: '',
      especialidades: [
        'Firebase Firestore',
        'Coordenadas 3D & Salas',
        'Seguridad AdminAuth',
        'Vista Móvil Responsive',
        'Loop Guía Inacapito'
      ],
      visualTipo: 'datos-movil',
      metricasVisuales: [
        { valor: '11 / 11', etiqueta: 'Tests Seguridad Admin', progreso: 100, color: '#34d399' },
        { valor: 'SHA-256', etiqueta: 'Validación Criptográfica', progreso: 100, color: '#38bdf8' },
        { valor: '100% dvh', etiqueta: 'Diseño Móvil Sin Solapes', progreso: 94, color: '#a855f7' }
      ],
      aportesMapa: [
        {
          icono: '🗄️',
          titulo: 'Catálogo Firestore & Coordenadas 3D',
          detalle: 'Registró y calibró colecciones de edificios, salas y servicios por piso en Firestore para el reconocimiento directo al tocar el mapa.'
        },
        {
          icono: '🔐',
          titulo: 'Seguridad & Control de Escrituras',
          detalle: 'Implementó verificación criptográfica con SHA-256 y timingSafeEqual en adminAuth.js protegiendo los endpoints de modificación.'
        },
        {
          icono: '📱',
          titulo: 'Adaptación Móvil & Loop de Ruta',
          detalle: 'Ajustó la maquetación para celular sin superposición de botones, añadió tarjetas opacas legibles y el recorrido en bucle de Inacapito.'
        }
      ],
      evidenciasVisuales: [
        {
          titulo: 'Suite de Seguridad AdminAuth (11/11 OK)',
          subtitulo: 'Validación de tokens, rechazo 401/400 y saneamiento de entradas en API.',
          etiqueta: 'Seguridad API',
          imagen: 'assets/team/showcase/seguridad-admin-auth.png'
        },
        {
          titulo: 'Endpoints Hexagonales & Firestore OK',
          subtitulo: 'Pruebas de integración consultando edificios, pisos, cuerpos y rutas.',
          etiqueta: 'Firestore + API',
          imagen: 'assets/team/showcase/endpoints-hexagonales.jpg'
        },
        {
          titulo: 'Edificio C · Mapeo 3D en Firestore',
          subtitulo: 'Salas C201–C208 y escaleras calibradas en el catálogo por piso.',
          etiqueta: 'Datos 3D',
          imagen: 'assets/team/showcase/edif-c-firestore.png'
        },
        {
          titulo: 'Edificio D · Coordenadas Piso 1 y 2',
          subtitulo: 'Registro espacial de aulas y servicios sincronizados con el visor.',
          etiqueta: 'Base de Datos',
          imagen: 'assets/team/showcase/edif-d-firestore.png'
        },
        {
          titulo: 'Rendimiento Caché RAM (Miss vs Hit)',
          subtitulo: 'Consultas repetidas a navigation-paths reducidas de 3.8 ms a 1.9 ms.',
          etiqueta: 'Optimización',
          imagen: 'assets/team/showcase/cache-ram-hit-miss.png'
        }
      ],
      codigoDestacado: [
        {
          archivo: 'backEnd/.../adminAuth.js',
          lenguaje: 'JavaScript',
          resumen: 'Comparación segura de tokens en tiempo constante para evitar ataques de temporización en rutas #admin.',
          codigo: `function compararSeguro(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

if (!token || tipo.toLowerCase() !== 'bearer' || !compararSeguro(token, esperado)) {
  return res.status(401).json({ error: 'Credenciales de administrador inválidas.' });
}`
        },
        {
          archivo: 'frontend/.../inacapito-guide.service.ts',
          lenguaje: 'TypeScript',
          resumen: 'Recorrido automático continuo de Inacapito mientras el usuario confirma un cambio de edificio o piso.',
          codigo: `public startAutoPlay(
  totalSegments: number,
  onSegmentDrawn?: SegmentCallback,
  shouldLoop: () => boolean = () => false,
  onFinished?: () => void
): void {
  this.stopAutoPlay();
  if (totalSegments < 1 || this.currentWorldPoints.length < 2) return;
  this.autoPlay = { total: totalSegments, cb: onSegmentDrawn, shouldLoop, onFinished };
  this.goToStep(0, totalSegments, onSegmentDrawn, 'auto');
}`
        }
      ]
    },
    {
      id: 'tomas',
      nombre: 'Tomas Palma',
      carrera: 'Ingeniería Informática',
      rol: 'Diseñador y modelador 3D',
      descripcion:
        'Modeló en 3D el mapa completo de la sede, con todos sus edificios.',
      iniciales: 'TP',
      avatarColor: 'linear-gradient(135deg, #ea580c, #fbbf24)',
      foto: '', // ej: 'assets/team/tomas-palma.jpg'
      github: '',
      linkedin: '',
      edificiosModelados: this.edificios
    }
  ];

  public get activeDeveloper(): Developer {
    return this.developers.find((d) => d.id === this.activeDevId()) || this.developers[0];
  }

  public get activeRouteScenario(): RouteScenario {
    return this.routeScenarios[this.activeRouteIdx()] || this.routeScenarios[0];
  }

  public get activeJanierBuilding(): BuildingColorChip | undefined {
    const janier = this.developers.find((d) => d.id === 'janier');
    const list = janier?.paletaEdificios || [];
    return list.find((b) => b.id === this.activeJanierBuildingId()) || list[0];
  }

  public get activeFirestoreCollection(): FirestoreCollectionView {
    return this.firestoreCollections[this.activeDbTabIdx()] || this.firestoreCollections[0];
  }

  public selectRouteScenario(idx: number): void {
    this.activeRouteIdx.set(idx);
    this.activeRouteStep.set(0);
  }

  public selectRouteStep(stepIdx: number): void {
    this.activeRouteStep.set(stepIdx);
  }

  public nextRouteStep(): void {
    const total = this.activeRouteScenario.pasos.length;
    this.activeRouteStep.update((s) => (s + 1) % total);
  }

  public selectJanierBuilding(id: string): void {
    this.activeJanierBuildingId.set(id);
  }

  public togglePanel(): void {
    this.isOpen.update((v) => !v);
  }

  public openPanel(): void {
    this.isOpen.set(true);
  }

  public closePanel(): void {
    this.isOpen.set(false);
  }

  public selectDeveloper(id: string): void {
    this.activeDevId.set(id);
  }

  @HostListener('document:keydown', ['$event'])
  public handleKeydown(event: KeyboardEvent): void {
    if (this.lightboxImage()) {
      if (event.key === 'Escape') {
        this.closeLightbox();
      } else if (event.key === 'ArrowRight') {
        this.stepLightbox(1);
      } else if (event.key === 'ArrowLeft') {
        this.stepLightbox(-1);
      }
      return;
    }
    if (event.key === 'Escape' && this.isOpen()) {
      this.closePanel();
    }
  }
}
