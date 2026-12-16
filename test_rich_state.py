import subprocess, os

test_rich = """stateDiagram-v2
    direction TB
    title Universo del Sistema: API REST — Ciclo de Vida de la Petición de Navegación y Ruteo 3D

    [*] --> SolicitudRecibida : GET /api/v1/navegacion/ruta

    state "Solicitud Recibida" as SolicitudRecibida
    SolicitudRecibida : entry / Leer petición HTTP pública
    SolicitudRecibida : do / Parsear query params (origenId, destinoId)

    state "Validando Parámetros" as ValidandoParametros
    ValidandoParametros : do / Verificar existencia y tipos de ID
    ValidandoParametros : do / Sanitizar contra inyecciones

    SolicitudRecibida --> ValidandoParametros : parseRequest()

    state "Finalizada con Error (400)" as FinalizadaConError_400
    FinalizadaConError_400 : entry / Formatear JSON de error
    FinalizadaConError_400 : exit / HTTP 400 Bad Request

    state "Consultando Caché RAM" as ConsultandoCache
    ConsultandoCache : do / MemoryCacheAdapter.withCache()
    ConsultandoCache : do / Comprobar TTL vigente (300s)

    ValidandoParametros --> FinalizadaConError_400 : [Parámetros inválidos o ausentes]
    ValidandoParametros --> ConsultandoCache : [Parámetros válidos]

    state "Consultando Firestore" as ConsultandoFirestore
    ConsultandoFirestore : do / Firestore.getDocs(navigation-paths)
    ConsultandoFirestore : do / Poblar MemoryCacheAdapter en RAM

    state "Finalizada con Error (500)" as FinalizadaConError_500
    FinalizadaConError_500 : entry / Loguear traza de error en consola
    FinalizadaConError_500 : exit / HTTP 500 Internal Server Error

    state "Grafo Disponible" as GrafoDisponible
    GrafoDisponible : do / Cargar nodos y aristas en grafo topológico
    GrafoDisponible : do / Resolver coordenadas 3D de extremos (origen, destino)

    ConsultandoCache --> GrafoDisponible : [Cache Hit: En memoria RAM] / Latencia < 2ms
    ConsultandoCache --> ConsultandoFirestore : [Cache Miss o TTL expirado]

    ConsultandoFirestore --> FinalizadaConError_500 : [Error de conexión o fallo SDK]
    ConsultandoFirestore --> GrafoDisponible : [Snapshot obtenido y cacheado en RAM]

    state "Finalizada con Error (404)" as FinalizadaConError_404
    FinalizadaConError_404 : entry / Formatear mensaje de entidad no encontrada
    FinalizadaConError_404 : exit / HTTP 404 Not Found

    state "Ejecutando A* 3D" as EjecutandoAStar
    EjecutandoAStar : entry / Inicializar colas de prioridad
    EjecutandoAStar : do / Evaluar heurística euclidiana 3D + penalización cambio nivel
    EjecutandoAStar : exit / Reconstruir camino óptimo

    GrafoDisponible --> FinalizadaConError_404 : [Origen o Destino inexistente en BD]
    GrafoDisponible --> EjecutandoAStar : [Nodos extremos válidos y proyectados]

    state "Ruta Calculada" as RutaCalculada
    RutaCalculada : do / Extraer distancia total acumulada (m)
    RutaCalculada : do / Consolidar secuencia de IDs de nodos

    EjecutandoAStar --> FinalizadaConError_404 : [Grafo inconexo o sin camino viable]
    EjecutandoAStar --> RutaCalculada : [Ruta óptima encontrada]

    state "Generando Geometría 3D" as GenerandoGeometria3D
    GenerandoGeometria3D : do / Interpolación de waypoints 3D
    GenerandoGeometria3D : do / Cálculo de vectores de rotación de flechas
    GenerandoGeometria3D : do / Suavizado de curva Bézier (10 pts/tramo)

    RutaCalculada --> GenerandoGeometria3D : generarGeometriaRuta()

    state "Despachando Respuesta" as DespachandoRespuesta
    DespachandoRespuesta : entry / Construir ResultadoRutaDTO
    DespachandoRespuesta : do / Comprimir payload (Gzip)

    state "Finalizada con Éxito (200)" as FinalizadaConExito_200
    FinalizadaConExito_200 : exit / HTTP 200 OK (JSON estructurado)
    FinalizadaConExito_200 : do / Renderizado en Cliente: Angular + BabylonJS

    GenerandoGeometria3D --> DespachandoRespuesta : [Geometría 3D y visualización listas]
    DespachandoRespuesta --> FinalizadaConExito_200 : [Payload serializado y despachado]

    FinalizadaConExito_200 --> [*]
    FinalizadaConError_400 --> [*]
    FinalizadaConError_404 --> [*]
    FinalizadaConError_500 --> [*]
"""

def test_string(s):
    html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><script src="mermaid.min.js"></script></head><body><div id="diagram" class="mermaid">{s}</div><script>mermaid.initialize({{ startOnLoad: true }});</script></body></html>"""
    with open("test_sub.html", "w", encoding="utf-8") as f:
        f.write(html)
    cmd = [r'C:\Program Files\Google\Chrome\Application\chrome.exe', '--headless=new', '--disable-gpu', '--dump-dom', f'file:///{os.path.abspath("test_sub.html")}']
    res = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8')
    return "Syntax error in text" not in res.stdout

print("Rich state diagram test:", test_string(test_rich))
