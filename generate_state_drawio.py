import xml.etree.ElementTree as ET
import os

def create_state_drawio():
    mxfile = ET.Element("mxfile", host="Electron", modified="2026-11-27T20:10:00Z", agent="InaGo Architectural Suite", version="21.6.8", type="device")
    diagram = ET.SubElement(mxfile, "diagram", id="state_inago_route", name="Ciclo de Vida Peticion Ruteo")
    model = ET.SubElement(diagram, "mxGraphModel", dx="1422", dy="800", grid="1", gridSize="10", guides="1", tooltips="1", connect="1", arrows="1", fold="1", page="1", pageScale="1", pageWidth="1400", pageHeight="2000", math="0", shadow="0")
    root = ET.SubElement(model, "root")
    
    ET.SubElement(root, "mxCell", id="0")
    ET.SubElement(root, "mxCell", id="1", parent="0")
    
    # Header / Universe Title Box
    title_box = ET.SubElement(root, "mxCell", id="title_header", 
        value="<b>Universo del Sistema: API REST — Backend InaGo</b><br/><font style='font-size: 13px; font-weight: normal;'>Diagrama de Estados: Ciclo de Vida de la Petición HTTP de Ruteo 3D, Manejo de Caché, Búsqueda Heurística y Excepciones</font>", 
        style="rounded=1;whiteSpace=wrap;html=1;fillColor=#1e293b;strokeColor=#0f172a;fontColor=#ffffff;fontSize=15;align=center;arcSize=8;shadow=1;", 
        vertex="1", parent="1")
    g = ET.SubElement(title_box, "mxGeometry", x="40", y="30", width="1320", height="60")
    g.set("as", "geometry")

    # Initial Pseudo-state
    init = ET.SubElement(root, "mxCell", id="init_state", value="", style="ellipse;html=1;shape=startState;fillColor=#0f172a;strokeColor=#0f172a;", vertex="1", parent="1")
    g_init = ET.SubElement(init, "mxGeometry", x="480", y="120", width="30", height="30")
    g_init.set("as", "geometry")

    # States definitions: (id, label, x, y, width, height, fillColor, strokeColor)
    states = [
        ("s_recibida", "<b>Solicitud Recibida</b><hr/><i>entry</i> / Leer petición pública<br/><i>do</i> / Parsear query params", 380, 190, 230, 70, "#f8fafc", "#475569"),
        ("s_validando", "<b>Validando Parámetros</b><hr/><i>do</i> / Verificar existencia IDs<br/><i>do</i> / Sanitizar contra inyecciones", 380, 300, 230, 70, "#f8fafc", "#475569"),
        ("s_cache", "<b>Consultando Caché RAM</b><hr/><i>do</i> / withCache(key, fn, 300s)<br/><i>do</i> / Comprobar TTL vigente", 380, 420, 230, 70, "#fef3c7", "#d97706"),
        ("s_firestore", "<b>Consultando Firestore</b><hr/><i>do</i> / getDocs(navigation-paths)<br/><i>do</i> / Poblar caché RAM", 740, 420, 230, 70, "#fef2f2", "#dc2626"),
        ("s_grafo", "<b>Grafo Disponible</b><hr/><i>do</i> / Cargar nodos y aristas<br/><i>do</i> / Resolver coords 3D extremos", 380, 560, 230, 70, "#f0fdf4", "#16a34a"),
        ("s_astar", "<b>Ejecutando A* 3D</b><hr/><i>do</i> / Heurística euclidiana 3D<br/><i>do</i> / Penalización cambio de piso", 380, 690, 230, 70, "#eff6ff", "#2563eb"),
        ("s_ruta", "<b>Ruta Calculada</b><hr/><i>do</i> / Extraer distancia total (m)<br/><i>do</i> / Consolidar secuencia IDs", 380, 820, 230, 70, "#f5f3ff", "#7c3aed"),
        ("s_geom", "<b>Generando Geometría 3D</b><hr/><i>do</i> / Interpolar waypoints 3D<br/><i>do</i> / Vectores flechas + Curva Bézier", 380, 950, 230, 70, "#ecfdf5", "#059669"),
        ("s_despacho", "<b>Despachando Respuesta</b><hr/><i>entry</i> / Serializar DTO<br/><i>do</i> / Compresión Gzip", 380, 1070, 230, 70, "#f8fafc", "#475569"),
        ("s_exito", "<b>Finalizada con Éxito (200)</b><hr/><i>exit</i> / HTTP 200 OK<br/><i>do</i> / Renderizado WebGL BabylonJS", 380, 1190, 230, 70, "#dcfce7", "#15803d"),
        
        # Error Terminal States (Lateral Column)
        ("s_err_400", "<b>Finalizada con Error (400)</b><hr/><i>exit</i> / HTTP 400 Bad Request<br/>Parámetros ausentes o inválidos", 80, 300, 220, 65, "#fee2e2", "#b91c1c"),
        ("s_err_500", "<b>Finalizada con Error (500)</b><hr/><i>exit</i> / HTTP 500 Server Error<br/>Fallo de conexión o timeout Firebase", 1040, 420, 230, 65, "#fee2e2", "#b91c1c"),
        ("s_err_404_bd", "<b>Finalizada con Error (404)</b><hr/><i>exit</i> / HTTP 404 Not Found<br/>Origen o destino no existen en BD", 80, 560, 220, 65, "#fee2e2", "#b91c1c"),
        ("s_err_404_ruta", "<b>Finalizada con Error (404)</b><hr/><i>exit</i> / HTTP 404 Route Not Found<br/>Grafo inconexo o sin camino viable", 80, 690, 220, 65, "#fee2e2", "#b91c1c"),
    ]

    for sid, text, x, y, w, h, bg, stroke in states:
        style = f"rounded=1;whiteSpace=wrap;html=1;arcSize=14;fillColor={bg};strokeColor={stroke};strokeWidth=1.5;fontColor=#0f172a;fontSize=11;align=center;shadow=1;"
        s_cell = ET.SubElement(root, "mxCell", id=sid, value=text, style=style, vertex="1", parent="1")
        g_s = ET.SubElement(s_cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h))
        g_s.set("as", "geometry")

    # Final Pseudo-states
    final_success = ET.SubElement(root, "mxCell", id="final_success", value="", style="ellipse;html=1;shape=endState;fillColor=#15803d;strokeColor=#15803d;", vertex="1", parent="1")
    g_fs = ET.SubElement(final_success, "mxGeometry", x="480", y="1300", width="30", height="30")
    g_fs.set("as", "geometry")

    # Error End States
    err_end_left = ET.SubElement(root, "mxCell", id="final_err_left", value="", style="ellipse;html=1;shape=endState;fillColor=#b91c1c;strokeColor=#b91c1c;", vertex="1", parent="1")
    g_el = ET.SubElement(err_end_left, "mxGeometry", x="175", y="790", width="30", height="30")
    g_el.set("as", "geometry")

    err_end_right = ET.SubElement(root, "mxCell", id="final_err_right", value="", style="ellipse;html=1;shape=endState;fillColor=#b91c1c;strokeColor=#b91c1c;", vertex="1", parent="1")
    g_er = ET.SubElement(err_end_right, "mxGeometry", x="1140", y="520", width="30", height="30")
    g_er.set("as", "geometry")

    # Transitions (edges)
    transitions = [
        ("t0", "GET /api/v1/navegacion/ruta", "init_state", "s_recibida", "#0f172a"),
        ("t1", "parseRequest()", "s_recibida", "s_validando", "#475569"),
        ("t2", "[Válidos]", "s_validando", "s_cache", "#16a34a"),
        ("t3", "[Inválidos] / 400", "s_validando", "s_err_400", "#dc2626"),
        ("t4", "[Hit RAM < 2ms]", "s_cache", "s_grafo", "#16a34a"),
        ("t5", "[Miss / Expirado]", "s_cache", "s_firestore", "#d97706"),
        ("t6", "Snapshot guardado en RAM", "s_firestore", "s_grafo", "#16a34a"),
        ("t7", "[Error SDK / Timeout]", "s_firestore", "s_err_500", "#dc2626"),
        ("t8", "[Nodos proyectados OK]", "s_grafo", "s_astar", "#2563eb"),
        ("t9", "[Locación inexistente]", "s_grafo", "s_err_404_bd", "#dc2626"),
        ("t10", "[Ruta óptima hallada]", "s_astar", "s_ruta", "#7c3aed"),
        ("t11", "[Sin camino viable]", "s_astar", "s_err_404_ruta", "#dc2626"),
        ("t12", "generarGeometriaRuta()", "s_ruta", "s_geom", "#059669"),
        ("t13", "[DTO visualización listo]", "s_geom", "s_despacho", "#475569"),
        ("t14", "[200 OK despachado]", "s_despacho", "s_exito", "#15803d"),
        ("t15", "", "s_exito", "final_success", "#15803d"),
        
        # Errors to End states
        ("te1", "", "s_err_400", "final_err_left", "#b91c1c"),
        ("te2", "", "s_err_404_bd", "final_err_left", "#b91c1c"),
        ("te3", "", "s_err_404_ruta", "final_err_left", "#b91c1c"),
        ("te4", "", "s_err_500", "final_err_right", "#b91c1c"),
    ]

    for tid, label, src, tgt, color in transitions:
        edge_style = f"html=1;verticalAlign=bottom;endArrow=block;rounded=1;edgeStyle=orthogonalEdgeStyle;strokeWidth=1.5;strokeColor={color};fontColor=#0f172a;fontSize=10;fontStyle=1;"
        edge = ET.SubElement(root, "mxCell", id=tid, value=label, style=edge_style, edge="1", parent="1")
        edge.set("source", src)
        edge.set("target", tgt)
        g_e = ET.SubElement(edge, "mxGeometry", relative="1")
        g_e.set("as", "geometry")

    xml_str = ET.tostring(mxfile, encoding="utf-8")
    return xml_str

xml_data = create_state_drawio()
artifact_path = r"C:\Users\vario\.gemini\antigravity\brain\6deb03f1-787d-40e2-abba-219cd3f98c46\diagrama_estados_peticion.drawio"
with open(artifact_path, "wb") as f:
    f.write(xml_data)

workspace_path = r"c:\Users\vario\Documents\GitHub\Back_y_front\diagrama_estados_peticion.drawio"
with open(workspace_path, "wb") as f:
    f.write(xml_data)

print("draw.io state diagrams created successfully!")
