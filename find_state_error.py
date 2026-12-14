import subprocess, os

full_code = """stateDiagram-v2
    title Universo del Sistema: API REST — Ciclo de Vida de la Petición de Navegación y Ruteo 3D

    [*] --> SolicitudRecibida : GET /api/v1/navegacion/ruta

    state SolicitudRecibida {
        [*] --> ParseandoHeaders
        ParseandoHeaders --> ExtrayendoQueryParams : Origen y Destino
        ExtrayendoQueryParams --> [*]
    }

    SolicitudRecibida --> ValidandoParametros : parseRequest()

    state ValidandoParametros {
        [*] --> ChequeandoNulos
        ChequeandoNulos --> ValidandoFormatoUUID : Params presentes
        ValidandoFormatoUUID --> [*] : Formato correcto
    }

    ValidandoParametros --> FinalizadaConError_400 : [Parámetros ausentes, nulos o formato inválido] / Retorna 400 Bad Request
    ValidandoParametros --> ConsultandoCache : [Parámetros válidos] / withCache(key, fn, 300000)

    state ConsultandoCache {
        [*] --> VerificandoKeyRAM
        VerificandoKeyRAM --> EvaluandoTTL : Key existe
        EvaluandoTTL --> [*] : TTL vigente
    }

    ConsultandoCache --> GrafoDisponible : [Cache Hit: En memoria RAM] / Latencia < 2ms
    ConsultandoCache --> ConsultandoFirestore : [Cache Miss o TTL expirado] / Lectura navigation-paths

    state ConsultandoFirestore {
        [*] --> ConectandoSDK
        ConectandoSDK --> EjecutandoQuery : getDocs()
        EjecutandoQuery --> AlmacenandoEnCache : Snapshot recibido / set(key, data, 300s)
        AlmacenandoEnCache --> [*]
    }

    ConsultandoFirestore --> FinalizadaConError_500 : [Fallo de conexión o timeout Firebase] / Retorna 500 Internal Server Error
    ConsultandoFirestore --> GrafoDisponible : [Grafo topológico cargado y cacheado]

    state GrafoDisponible {
        [*] --> ResolviendoLocacionesExtremos
        ResolviendoLocacionesExtremos --> ValidandoExistenciaExtremos
        ValidandoExistenciaExtremos --> [*] : Coordenadas 3D obtenidas
    }

    GrafoDisponible --> FinalizadaConError_404 : [Origen o Destino inexistentes] / Retorna 404 Not Found
    GrafoDisponible --> EjecutandoAStar : [Nodos extremos válidos] / buscarRutaOptima()

    state EjecutandoAStar {
        [*] --> InicializandoColas
        InicializandoColas --> EvaluandoVecinosHeuristica3D : Heurística euclidiana + cambio nivel
        EvaluandoVecinosHeuristica3D --> ReconstruyendoCamino : Destino alcanzado
        ReconstruyendoCamino --> [*] : Secuencia de nodos resuelta
    }

    EjecutandoAStar --> FinalizadaConError_404 : [Grafo inconexo / Sin ruta viable] / Retorna 404 Route Not Found
    EjecutandoAStar --> RutaCalculada : [Ruta óptima hallada] / Distancia > 0 metros

    state RutaCalculada {
        [*] --> InterpolandoWaypoints3D
        InterpolandoWaypoints3D --> GenerandoVectoresFlechas : Normalización de ángulos
        GenerandoVectoresFlechas --> SuavizandoCurvaBezier : 10 puntos por tramo
        SuavizandoCurvaBezier --> [*] : Geometría vectorial lista
    }

    RutaCalculada --> DespachandoRespuesta : [DTO de visualización construido] / Empaquetar JSON

    state DespachandoRespuesta {
        [*] --> SerializandoJSON
        SerializandoJSON --> ComprimiendoGzip : Middleware compression
        ComprimiendoGzip --> [*]
    }

    DespachandoRespuesta --> FinalizadaConExito_200 : [HTTP 200 OK despachado] / Payload enviado al Cliente

    state FinalizadaConExito_200 {
        [*] --> EntregadoAlNavegador
        EntregadoAlNavegador --> RenderizadoBabylonJS : Instanciar GlowLayer y mallas 3D
        RenderizadoBabylonJS --> [*]
    }

    FinalizadaConExito_200 --> [*]
    FinalizadaConError_400 --> [*]
    FinalizadaConError_404 --> [*]
    FinalizadaConError_500 --> [*]
"""

lines = [l for l in full_code.splitlines() if l.strip()]

def test_lines(sub_lines):
    content = "\n".join(sub_lines)
    html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><script src="mermaid.min.js"></script></head><body><div id="diagram" class="mermaid">{content}</div><script>mermaid.initialize({{ startOnLoad: true }});</script></body></html>"""
    with open("test_sub.html", "w", encoding="utf-8") as f:
        f.write(html)
    cmd = [r'C:\Program Files\Google\Chrome\Application\chrome.exe', '--headless=new', '--disable-gpu', '--dump-dom', f'file:///{os.path.abspath("test_sub.html")}']
    res = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8')
    return "Syntax error in text" not in res.stdout

# Add line by line until it breaks
curr = [lines[0]]
for i in range(1, len(lines)):
    test = curr + [lines[i]]
    # if line opens state, we need to close it or test balanced
    if not test_lines(test):
        print(f"Failed at line {i}: {lines[i]}")
        break
    curr = test
else:
    print("All lines passed??")
