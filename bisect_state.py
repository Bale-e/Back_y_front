import subprocess
import os

code_lines = [
    "stateDiagram-v2",
    "    [*] --> SolicitudRecibida : GET /api/v1/navegacion/ruta",
    "    SolicitudRecibida --> ValidandoParametros : parseRequest()",
    "    ValidandoParametros --> FinalizadaConError_400 : Parametros invalidos / 400 Bad Request",
    "    ValidandoParametros --> ConsultandoCache : Parametros validos",
    "    ConsultandoCache --> GrafoDisponible : Cache Hit RAM (latencia < 2ms)",
    "    ConsultandoCache --> ConsultandoFirestore : Cache Miss o TTL expirado",
    "    ConsultandoFirestore --> FinalizadaConError_500 : Error de conexion / 500 Server Error",
    "    ConsultandoFirestore --> GrafoDisponible : Snapshot obtenido y guardado en RAM",
    "    GrafoDisponible --> FinalizadaConError_404 : Origen o Destino inexistente / 404 Not Found",
    "    GrafoDisponible --> EjecutandoAStar : Nodos validos / buscarRutaOptima()",
    "    EjecutandoAStar --> FinalizadaConError_404 : Sin ruta viable / 404 Route Not Found",
    "    EjecutandoAStar --> RutaCalculada : Ruta optima hallada",
    "    RutaCalculada --> DespachandoRespuesta : Geometria generada (waypoints, flechas, bezier)",
    "    DespachandoRespuesta --> FinalizadaConExito_200 : HTTP 200 OK con payload JSON",
    "    FinalizadaConExito_200 --> [*]",
    "    FinalizadaConError_400 --> [*]",
    "    FinalizadaConError_404 --> [*]",
    "    FinalizadaConError_500 --> [*]"
]

def test_code(lines):
    content = "\n".join(lines)
    html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><script src="mermaid.min.js"></script></head><body><div id="diagram" class="mermaid">{content}</div><script>mermaid.initialize({{ startOnLoad: true }});</script></body></html>"""
    with open("test_sub.html", "w", encoding="utf-8") as f:
        f.write(html)
    cmd = [r'C:\Program Files\Google\Chrome\Application\chrome.exe', '--headless=new', '--disable-gpu', '--dump-dom', f'file:///{os.path.abspath("test_sub.html")}']
    res = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8')
    return "Syntax error in text" not in res.stdout

print("Base test passes?", test_code(code_lines))
