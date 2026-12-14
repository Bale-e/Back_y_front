import subprocess
import os

mermaid_code = """sequenceDiagram
    autonumber
    title Universo del Sistema: API REST — Backend InaGo (Secuencia de Cálculo y Visualización de Ruta 3D)

    actor User as Usuario (Navegante)
    participant FE as Cliente: Angular + BabylonJS
    participant RT as Express Router / Middleware
    participant CT as NavegacionController
    participant UC as CalcularRutaUseCase
    participant CA as MemoryCacheAdapter (NodeCache)
    participant LR as FirestoreLocacionRepo
    participant NR as FirestoreNavegacionRepo
    participant AS as AStarAlgorithm (Dominio)
    participant VZ as GenerarVisualizacionRutaUseCase

    %% 1. Interacción de inicio
    User->>FE: Selecciona destino en buscador / mapa
    activate FE
    FE->>FE: Obtener origen (Punto inicial o GPS campus)
    
    %% 2. Petición HTTP pública (Sin Bearer Token)
    Note over FE,RT: Petición pública GET (Sin requerir autenticación Bearer)
    FE->>RT: GET /api/v1/navegacion/ruta?origen={id}&destino={id}
    activate RT
    
    %% 3. Validación en Middleware
    RT->>RT: Validar query params (origen y destino válidos)
    RT->>CT: calcularRuta(req, res)
    activate CT
    
    %% 4. Ejecución del Caso de Uso Principal
    CT->>UC: execute({ origenId, destinoId })
    activate UC
    
    %% 5. Resolución de locaciones
    par Consulta de Puntos Extremos
        UC->>LR: obtenerPorId(origenId)
        activate LR
        LR-->>UC: Locacion (coords 3D, piso, edificio)
        deactivate LR
    and
        UC->>LR: obtenerPorId(destinoId)
        activate LR
        LR-->>UC: Locacion (coords 3D, piso, edificio)
        deactivate LR
    end

    %% 6. Estrategia de Caché de Grafo Topológico
    UC->>CA: obtenerGrafoTopologico()
    activate CA
    alt Cache Hit (Grafo en memoria RAM)
        CA-->>UC: GrafoTopologico (en memoria, latencia < 2ms)
    else Cache Miss (Grafo expirado o arranque en frío)
        CA-->>UC: null (miss)
        UC->>NR: obtenerGrafoCompleto()
        activate NR
        NR-->>UC: Nodos y aristas desde Firestore (navigation-paths)
        deactivate NR
        UC->>CA: guardarGrafo(grafo, ttl=300s)
        CA-->>UC: OK (almacenado en RAM)
    end
    deactivate CA

    %% 7. Algoritmo de Rutas (A* 3D)
    UC->>AS: buscarRutaOptima(grafo, nodoOrigen, nodoDestino)
    activate AS
    AS->>AS: Evaluar heurística euclidiana 3D + penalización cambio nivel
    AS-->>UC: Secuencia de nodos óptimos + Distancia total (m)
    deactivate AS

    %% 8. Generación de Geometría y Visualización en Servidor
    UC->>VZ: generarGeometriaRuta(secuenciaNodos)
    activate VZ
    VZ->>VZ: Generar waypoints 3D + vectores orientación flechas
    VZ->>VZ: Interpolar curva suavizada Bézier (10 pts/tramo)
    VZ-->>UC: DTO VisualizacionRuta (waypoints, flechas, polyline)
    deactivate VZ

    %% 9. Retorno de Respuesta al Controlador y Frontend
    UC-->>CT: ResultadoRutaDTO (coordenadas, distancia, visualización)
    deactivate UC
    CT-->>RT: HTTP 200 OK (JSON estructurado)
    deactivate CT
    RT-->>FE: Response JSON { waypoints, arrows, distance, metadata }
    deactivate RT

    %% 10. Renderizado y Cinemática en Cliente (BabylonJS)
    FE->>FE: BabylonJS: instanciar GlowLayer & mallas de ruta 3D
    FE->>FE: BabylonJS: animar ArcRotateCamera hacia punto de partida
    FE-->>User: Visualización interactiva de ruta 3D en Canvas WebGL
    deactivate FE
"""

html_content = f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <script src="mermaid.min.js"></script>
</head>
<body>
    <div id="diagram" class="mermaid">
{mermaid_code}
    </div>
    <script>
        mermaid.initialize({{ startOnLoad: true, theme: 'default' }});
    </script>
</body>
</html>
"""

with open("test_seq.html", "w", encoding="utf-8") as f:
    f.write(html_content)

print("test_seq.html written successfully")
