import xml.etree.ElementTree as ET
import os

def create_sequence_drawio():
    mxfile = ET.Element("mxfile", host="Electron", modified="2026-11-27T19:50:00Z", agent="InaGo Architectural Suite", version="21.6.8", type="device")
    diagram = ET.SubElement(mxfile, "diagram", id="seq_inago_route", name="Secuencia Cálculo Ruta 3D")
    model = ET.SubElement(diagram, "mxGraphModel", dx="1422", dy="800", grid="1", gridSize="10", guides="1", tooltips="1", connect="1", arrows="1", fold="1", page="1", pageScale="1", pageWidth="1654", pageHeight="2339", math="0", shadow="0")
    root = ET.SubElement(model, "root")
    
    ET.SubElement(root, "mxCell", id="0")
    ET.SubElement(root, "mxCell", id="1", parent="0")
    
    # Header / Universe Title Box
    title_box = ET.SubElement(root, "mxCell", id="title_header", 
        value="<b>Universo del Sistema: API REST — Backend InaGo</b><br/><font style='font-size: 13px; font-weight: normal;'>Diagrama de Secuencia: Petición HTTP Pública, Búsqueda de Ruta A* 3D, Caché en Memoria y Generación de Visualización</font>", 
        style="rounded=1;whiteSpace=wrap;html=1;fillColor=#1e293b;strokeColor=#0f172a;fontColor=#ffffff;fontSize=15;align=center;arcSize=8;shadow=1;", 
        vertex="1", parent="1")
    g = ET.SubElement(title_box, "mxGeometry", x="40", y="30", width="1560", height="60")
    g.set("as", "geometry")

    participants = [
        ("p_user", "Usuario\n(Navegante)", 60, "#334155", "actor"),
        ("p_fe", "Cliente Frontend\n(Angular + BabylonJS)", 200, "#2563eb", "participant"),
        ("p_rt", "Express Router\n/ Middleware", 380, "#475569", "participant"),
        ("p_ct", "Navegacion\nController", 540, "#0891b2", "participant"),
        ("p_uc", "CalcularRuta\nUseCase", 700, "#0d9488", "participant"),
        ("p_ca", "MemoryCache\nAdapter (RAM)", 860, "#d97706", "participant"),
        ("p_lr", "FirestoreLocacion\nRepository", 1020, "#ea580c", "participant"),
        ("p_nr", "FirestoreNav\nRepository", 1180, "#c026d3", "participant"),
        ("p_as", "AStarAlgorithm\n(Motor 3D)", 1340, "#4f46e5", "participant"),
        ("p_vz", "GenerarVisualizacion\nUseCase", 1500, "#16a34a", "participant"),
    ]

    # Draw lifelines
    y_start = 120
    lifeline_height = 860
    for pid, label, x, color, ptype in participants:
        style = f"shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;collapsible=0;recursiveResize=0;outlineConnect=0;size=40;fillColor={color};strokeColor={color};fontColor=#ffffff;fontStyle=1;fontSize=11;align=center;"
        if ptype == "actor":
            style = f"shape=umlLifeline;participant=umlActor;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;collapsible=0;recursiveResize=0;outlineConnect=0;size=40;fillColor={color};strokeColor={color};fontColor=#ffffff;fontStyle=1;fontSize=11;align=center;"
        box = ET.SubElement(root, "mxCell", id=pid, value=label, style=style, vertex="1", parent="1")
        g = ET.SubElement(box, "mxGeometry", x=str(x), y=str(y_start), width="100", height=str(lifeline_height))
        g.set("as", "geometry")

    # Sequence Messages
    messages = [
        ("m1", "1: Selecciona destino en buscador / mapa 3D", "p_user", "p_fe", 180, False),
        ("m2", "2: GET /api/v1/navegacion/ruta?origen={id}&destino={id} (Público)", "p_fe", "p_rt", 220, False),
        ("m3", "3: calcularRuta(req, res)", "p_rt", "p_ct", 260, False),
        ("m4", "4: execute({ origenId, destinoId })", "p_ct", "p_uc", 300, False),
        ("m5", "5: obtenerPorId(origenId) & obtenerPorId(destinoId)", "p_uc", "p_lr", 340, False),
        ("m6", "6: Retorna Locacion (Coords 3D, Piso, Edificio)", "p_lr", "p_uc", 370, True),
        ("m7", "7: obtenerGrafoTopologico()", "p_uc", "p_ca", 410, False),
        ("m8", "8: [Hit]: Retorna Grafo Topológico (< 2ms)", "p_ca", "p_uc", 440, True),
        ("m9", "9: [Miss]: obtenerGrafoCompleto() Firestore", "p_uc", "p_nr", 480, False),
        ("m10", "10: Retorna Nodos y Aristas (navigation-paths)", "p_nr", "p_uc", 510, True),
        ("m11", "11: guardarGrafo(grafo, ttl=300s)", "p_uc", "p_ca", 540, False),
        ("m12", "12: buscarRutaOptima(grafo, origen, destino)", "p_uc", "p_as", 580, False),
        ("m13", "13: Retorna Secuencia Nodos Óptimos + Distancia (m)", "p_as", "p_uc", 620, True),
        ("m14", "14: generarGeometriaRuta(secuenciaNodos)", "p_uc", "p_vz", 660, False),
        ("m15", "15: Retorna DTO { waypoints, arrows, smoothedPolyline }", "p_vz", "p_uc", 700, True),
        ("m16", "16: Retorna ResultadoRutaDTO", "p_uc", "p_ct", 740, True),
        ("m17", "17: HTTP 200 OK (JSON estructurado)", "p_ct", "p_rt", 780, True),
        ("m18", "18: Entrega Response JSON al Cliente", "p_rt", "p_fe", 810, True),
        ("m19", "19: Renderiza mallas 3D, GlowLayer y anima cámara WebGL", "p_fe", "p_user", 860, True),
    ]

    p_map = {p[0]: p[2] + 50 for p in participants}

    for mid, text, src, tgt, y, is_return in messages:
        x_src = p_map[src]
        x_tgt = p_map[tgt]
        style = "html=1;verticalAlign=bottom;endArrow=block;edgeStyle=elbowEdgeStyle;elbow=vertical;curved=0;rounded=0;strokeWidth=1.5;strokeColor=#1e293b;fontColor=#0f172a;fontSize=10;fontStyle=1;"
        if is_return:
            style = "html=1;verticalAlign=bottom;endArrow=open;dashed=1;endSize=8;edgeStyle=elbowEdgeStyle;elbow=vertical;curved=0;rounded=0;strokeWidth=1.5;strokeColor=#475569;fontColor=#334155;fontSize=10;"
        
        edge = ET.SubElement(root, "mxCell", id=mid, value=text, style=style, edge="1", parent="1")
        geom = ET.SubElement(edge, "mxGeometry", relative="1")
        geom.set("as", "geometry")
        p1 = ET.SubElement(geom, "mxPoint", x=str(x_src), y=str(y))
        p1.set("as", "sourcePoint")
        p2 = ET.SubElement(geom, "mxPoint", x=str(x_tgt), y=str(y))
        p2.set("as", "targetPoint")

    # Frame alt for cache
    frame = ET.SubElement(root, "mxCell", id="alt_cache", 
        value="<b>alt</b> [Estrategia de Caché de Grafo Topológico]\n[Hit]: Latencia < 2ms en RAM / [Miss]: Consulta Firestore navigation-paths y puebla caché con TTL", 
        style="shape=umlFrame;whiteSpace=wrap;html=1;width=140;height=30;fillColor=none;strokeColor=#d97706;strokeWidth=1.5;fontColor=#b45309;fontSize=10;align=left;spacingLeft=10;", 
        vertex="1", parent="1")
    g_frame = ET.SubElement(frame, "mxGeometry", x="670", y="400", width="560", height="160")
    g_frame.set("as", "geometry")

    xml_str = ET.tostring(mxfile, encoding="utf-8")
    return xml_str

xml_data = create_sequence_drawio()
artifact_path = r"C:\Users\vario\.gemini\antigravity\brain\6deb03f1-787d-40e2-abba-219cd3f98c46\diagrama_secuencia_ruta.drawio"
with open(artifact_path, "wb") as f:
    f.write(xml_data)

workspace_path = r"c:\Users\vario\Documents\GitHub\Back_y_front\diagrama_secuencia_ruta.drawio"
with open(workspace_path, "wb") as f:
    f.write(xml_data)

print("draw.io sequence diagrams created successfully!")
