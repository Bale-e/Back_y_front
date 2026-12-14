import subprocess, os

# Let's test the complete diagram with clean blocks
code_clean = """stateDiagram-v2
    direction TB
    title Universo del Sistema: API REST — Ciclo de Vida de la Petición de Navegación y Ruteo 3D

    [*] --> SolicitudRecibida : GET /api/v1/navegacion/ruta
    
    SolicitudRecibida --> ValidandoParametros : parseRequest()
    
    ValidandoParametros --> FinalizadaConError_400 : Parametros ausentes o invalidos / 400 Bad Request
    ValidandoParametros --> ConsultandoCache : Parametros validos (origenId, destinoId)
    
    ConsultandoCache --> GrafoDisponible : Cache Hit RAM (latencia < 2ms)
    ConsultandoCache --> ConsultandoFirestore : Cache Miss o TTL expirado
    
    ConsultandoFirestore --> FinalizadaConError_500 : Error SDK o timeout Firebase / 500 Server Error
    ConsultandoFirestore --> GrafoDisponible : Snapshot obtenido / Grafo guardado en RAM
    
    GrafoDisponible --> FinalizadaConError_404 : Origen o Destino inexistente en BD / 404 Not Found
    GrafoDisponible --> EjecutandoAStar : Nodos validos / buscarRutaOptima()
    
    EjecutandoAStar --> FinalizadaConError_404 : Grafo inconexo / Sin ruta viable
    EjecutandoAStar --> RutaCalculada : Secuencia optima hallada / Distancia > 0m
    
    RutaCalculada --> GenerandoGeometria3D : generarGeometriaRuta()
    GenerandoGeometria3D --> DespachandoRespuesta : DTO listo (Waypoints, Flechas, Curva Bezier)
    
    DespachandoRespuesta --> FinalizadaConExito_200 : HTTP 200 OK / Payload JSON entregado
    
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

print("Clean diagram test:", test_string(code_clean))
