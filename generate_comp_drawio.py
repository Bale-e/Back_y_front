import xml.etree.ElementTree as ET
import os

def create_component_drawio():
    mxfile = ET.Element("mxfile", host="Electron", modified="2026-11-27T20:15:00Z", agent="InaGo Architectural Suite", version="21.6.8", type="device")
    diagram = ET.SubElement(mxfile, "diagram", id="comp_inago_arch", name="Diagrama de Componentes")
    model = ET.SubElement(diagram, "mxGraphModel", dx="1600", dy="950", grid="1", gridSize="10", guides="1", tooltips="1", connect="1", arrows="1", fold="1", page="1", pageScale="1", pageWidth="1700", pageHeight="1300", math="0", shadow="0")
    root = ET.SubElement(model, "root")
    
    ET.SubElement(root, "mxCell", id="0")
    ET.SubElement(root, "mxCell", id="1", parent="0")
    
    # Header / Universe Title Box
    title_box = ET.SubElement(root, "mxCell", id="title_header", 
        value="<b>Universo del Sistema: Arquitectura de Software InaGo</b><br/><font style='font-size: 13px; font-weight: normal;'>Diagrama de Componentes: Desglose Multicapa de Frontend Angular, API REST Express, Caché en RAM y Cloud Firestore</font>", 
        style="rounded=1;whiteSpace=wrap;html=1;fillColor=#1e293b;strokeColor=#0f172a;fontColor=#ffffff;fontSize=15;align=center;arcSize=8;shadow=1;", 
        vertex="1", parent="1")
    g = ET.SubElement(title_box, "mxGeometry", x="40", y="20", width="1580", height="60")
    g.set("as", "geometry")

    # 1. FRONTEND SUBSYSTEM
    fe_sub = ET.SubElement(root, "mxCell", id="fe_subsystem", 
        value="<b>&laquo;subsystem&raquo;<br/>Frontend: Aplicación Web SPA (Angular 18 + BabylonJS)</b>", 
        style="shape=folder;fontStyle=1;spacingTop=10;tabWidth=260;tabHeight=35;tabPosition=left;html=1;whiteSpace=wrap;fillColor=#eff6ff;strokeColor=#2563eb;strokeWidth=2;fontColor=#1e3a8a;fontSize=13;verticalAlign=top;align=left;spacingLeft=15;", 
        vertex="1", parent="1")
    g_fe = ET.SubElement(fe_sub, "mxGeometry", x="40", y="110", width="680", height="800")
    g_fe.set("as", "geometry")

    # Frontend UI Package
    fe_ui_pkg = ET.SubElement(root, "mxCell", id="fe_ui_pkg", 
        value="<b>Capa de Componentes de Presentación (UI)</b>", 
        style="shape=folder;fontStyle=1;tabWidth=240;tabHeight=25;html=1;whiteSpace=wrap;fillColor=#dbeafe;strokeColor=#3b82f6;fontColor=#1e40af;fontSize=11;verticalAlign=top;align=left;spacingLeft=10;", 
        vertex="1", parent="fe_subsystem")
    g_fe_ui = ET.SubElement(fe_ui_pkg, "mxGeometry", x="20", y="50", width="640", height="440")
    g_fe_ui.set("as", "geometry")

    fe_components = [
        ("c_map", "<b>&laquo;component&raquo;<br/>Map3dContainerComponent</b><br/>Canvas WebGL, Shaders, GlowLayer<br/>y ArcRotateCamera", 40, 95, 270, 75, "#ffffff", "#2563eb"),
        ("c_search", "<b>&laquo;component&raquo;<br/>SearchAndNavDrawerComponent</b><br/>Buscador, autocompletado reactivo<br/>y catálogo de recintos", 350, 95, 290, 75, "#ffffff", "#2563eb"),
        ("c_detail", "<b>&laquo;component&raquo;<br/>LocationDetailComponent</b><br/>Ficha de recinto, piso, edificio<br/>y acción 'Cómo Llegar'", 40, 200, 270, 75, "#ffffff", "#2563eb"),
        ("c_admin", "<b>&laquo;component&raquo;<br/>AdminPanelComponent</b><br/>Gestión de edificios, formularios<br/>y autenticación por token", 350, 200, 290, 75, "#ffffff", "#2563eb"),
        ("c_dev", "<b>&laquo;component&raquo;<br/>DeveloperPanelComponent</b><br/>Fichas de equipo, Modal Lightbox<br/>y Signals con fallback de imagen", 190, 310, 300, 75, "#ffffff", "#2563eb"),
    ]

    for cid, val, x, y, w, h, bg, st in fe_components:
        c_cell = ET.SubElement(root, "mxCell", id=cid, value=val, 
            style=f"shape=module;align=center;verticalAlign=middle;html=1;whiteSpace=wrap;fillColor={bg};strokeColor={st};strokeWidth=1.5;fontColor=#0f172a;fontSize=10;shadow=1;", 
            vertex="1", parent="fe_subsystem")
        gc = ET.SubElement(c_cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h))
        gc.set("as", "geometry")

    # Frontend Services Package
    fe_srv_pkg = ET.SubElement(root, "mxCell", id="fe_srv_pkg", 
        value="<b>Capa de Servicios y Lógica de Negocio en Cliente</b>", 
        style="shape=folder;fontStyle=1;tabWidth=280;tabHeight=25;html=1;whiteSpace=wrap;fillColor=#dbeafe;strokeColor=#3b82f6;fontColor=#1e40af;fontSize=11;verticalAlign=top;align=left;spacingLeft=10;", 
        vertex="1", parent="fe_subsystem")
    g_fe_srv = ET.SubElement(fe_srv_pkg, "mxGeometry", x="20", y="520", width="640", height="250")
    g_fe_srv.set("as", "geometry")

    fe_services = [
        ("s_guide", "<b>&laquo;service&raquo;<br/>InacapitoGuideService</b><br/>Asistente virtual y orientación guiada", 40, 570, 270, 65, "#ffffff", "#1d4ed8"),
        ("s_build", "<b>&laquo;service&raquo;<br/>BuildingRegistryService</b><br/>Catálogo 3D y calibración Edificio G", 350, 570, 290, 65, "#ffffff", "#1d4ed8"),
        ("s_api", "<b>&laquo;service&raquo;<br/>NavigationApiService</b><br/>Cliente HTTP (HttpClient / RxJS)", 190, 665, 300, 65, "#ffffff", "#1d4ed8"),
    ]

    for sid, val, x, y, w, h, bg, st in fe_services:
        s_cell = ET.SubElement(root, "mxCell", id=sid, value=val, 
            style=f"shape=module;align=center;verticalAlign=middle;html=1;whiteSpace=wrap;fillColor={bg};strokeColor={st};strokeWidth=1.5;fontColor=#0f172a;fontSize=10;shadow=1;", 
            vertex="1", parent="fe_subsystem")
        gs = ET.SubElement(s_cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h))
        gs.set("as", "geometry")

    # 2. BACKEND SUBSYSTEM
    be_sub = ET.SubElement(root, "mxCell", id="be_subsystem", 
        value="<b>&laquo;subsystem&raquo;<br/>Backend: API REST (Node.js v24.15.0 + Express)</b>", 
        style="shape=folder;fontStyle=1;spacingTop=10;tabWidth=280;tabHeight=35;tabPosition=left;html=1;whiteSpace=wrap;fillColor=#f0fdf4;strokeColor=#16a34a;strokeWidth=2;fontColor=#14532d;fontSize=13;verticalAlign=top;align=left;spacingLeft=15;", 
        vertex="1", parent="1")
    g_be = ET.SubElement(be_sub, "mxGeometry", x="780", y="110", width="840", height="800")
    g_be.set("as", "geometry")

    # Backend Bootstrap & Config
    be_boot_pkg = ET.SubElement(root, "mxCell", id="be_boot_pkg", 
        value="<b>Arranque y Configuración</b>", 
        style="shape=folder;fontStyle=1;tabWidth=180;tabHeight=25;html=1;whiteSpace=wrap;fillColor=#dcfce7;strokeColor=#22c55e;fontColor=#14532d;fontSize=11;verticalAlign=top;align=left;spacingLeft=10;", 
        vertex="1", parent="be_subsystem")
    g_be_boot = ET.SubElement(be_boot_pkg, "mxGeometry", x="20", y="50", width="800", height="110")
    g_be_boot.set("as", "geometry")

    be_boots = [
        ("b_server", "<b>&laquo;entrypoint&raquo;<br/>server.js</b><br/>HTTP listener (Puerto 3000)", 40, 85, 230, 55, "#ffffff", "#16a34a"),
        ("b_app", "<b>&laquo;component&raquo;<br/>app.js</b><br/>Montaje Express y rutas", 305, 85, 230, 55, "#ffffff", "#16a34a"),
        ("b_env", "<b>&laquo;config&raquo;<br/>EnvConfig (.env)</b><br/>Carga absoluta (BUG-01/02)", 570, 85, 230, 55, "#ffffff", "#16a34a"),
    ]
    for bid, val, x, y, w, h, bg, st in be_boots:
        b_cell = ET.SubElement(root, "mxCell", id=bid, value=val, 
            style=f"shape=module;align=center;verticalAlign=middle;html=1;whiteSpace=wrap;fillColor={bg};strokeColor={st};strokeWidth=1.5;fontColor=#0f172a;fontSize=10;shadow=1;", 
            vertex="1", parent="be_subsystem")
        gb = ET.SubElement(b_cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h))
        gb.set("as", "geometry")

    # Backend Middlewares
    be_mid_pkg = ET.SubElement(root, "mxCell", id="be_mid_pkg", 
        value="<b>Middlewares de Seguridad y Rendimiento</b>", 
        style="shape=folder;fontStyle=1;tabWidth=250;tabHeight=25;html=1;whiteSpace=wrap;fillColor=#dcfce7;strokeColor=#22c55e;fontColor=#14532d;fontSize=11;verticalAlign=top;align=left;spacingLeft=10;", 
        vertex="1", parent="be_subsystem")
    g_be_mid = ET.SubElement(be_mid_pkg, "mxGeometry", x="20", y="180", width="800", height="110")
    g_be_mid.set("as", "geometry")

    be_mids = [
        ("m_rate", "<b>&laquo;middleware&raquo;<br/>rateLimits</b><br/>express-rate-limit por IP", 40, 215, 175, 55, "#ffffff", "#059669"),
        ("m_comp", "<b>&laquo;middleware&raquo;<br/>compression</b><br/>Gzip (7.33MB a 1.15MB)", 235, 215, 175, 55, "#ffffff", "#059669"),
        ("m_auth", "<b>&laquo;middleware&raquo;<br/>authMiddleware</b><br/>requireAdmin / timingSafeEqual", 430, 215, 185, 55, "#ffffff", "#dc2626"),
        ("m_val", "<b>&laquo;middleware&raquo;<br/>validateEdificio</b><br/>Whitelist &amp; Regex sanitizado", 635, 215, 170, 55, "#ffffff", "#dc2626"),
    ]
    for mid, val, x, y, w, h, bg, st in be_mids:
        m_cell = ET.SubElement(root, "mxCell", id=mid, value=val, 
            style=f"shape=module;align=center;verticalAlign=middle;html=1;whiteSpace=wrap;fillColor={bg};strokeColor={st};strokeWidth=1.5;fontColor=#0f172a;fontSize=9.5;shadow=1;", 
            vertex="1", parent="be_subsystem")
        gm = ET.SubElement(m_cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h))
        gm.set("as", "geometry")

    # Backend Controllers & Routing
    be_ctrl_pkg = ET.SubElement(root, "mxCell", id="be_ctrl_pkg", 
        value="<b>Capa de Controladores y Enrutamiento</b>", 
        style="shape=folder;fontStyle=1;tabWidth=240;tabHeight=25;html=1;whiteSpace=wrap;fillColor=#dcfce7;strokeColor=#22c55e;fontColor=#14532d;fontSize=11;verticalAlign=top;align=left;spacingLeft=10;", 
        vertex="1", parent="be_subsystem")
    g_be_ctrl = ET.SubElement(be_ctrl_pkg, "mxGeometry", x="20", y="310", width="800", height="110")
    g_be_ctrl.set("as", "geometry")

    be_ctrls = [
        ("ct_edif", "<b>&laquo;controller&raquo;<br/>EdificiosController</b><br/>GET /api/v1/edificios", 40, 345, 175, 55, "#ffffff", "#0891b2"),
        ("ct_loc", "<b>&laquo;controller&raquo;<br/>LocacionesController</b><br/>GET /api/v1/locaciones", 235, 345, 175, 55, "#ffffff", "#0891b2"),
        ("ct_nav", "<b>&laquo;controller&raquo;<br/>NavegacionController</b><br/>GET /api/v1/navegacion/ruta", 430, 345, 185, 55, "#ffffff", "#0891b2"),
        ("ct_adm", "<b>&laquo;controller&raquo;<br/>FirestoreAdminController</b><br/>POST, PUT, DELETE /api/admin", 635, 345, 170, 55, "#ffffff", "#b91c1c"),
    ]
    for cid, val, x, y, w, h, bg, st in be_ctrls:
        c_cell = ET.SubElement(root, "mxCell", id=cid, value=val, 
            style=f"shape=module;align=center;verticalAlign=middle;html=1;whiteSpace=wrap;fillColor={bg};strokeColor={st};strokeWidth=1.5;fontColor=#0f172a;fontSize=9.5;shadow=1;", 
            vertex="1", parent="be_subsystem")
        gc = ET.SubElement(c_cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h))
        gc.set("as", "geometry")

    # Backend Domain & Use Cases
    be_dom_pkg = ET.SubElement(root, "mxCell", id="be_dom_pkg", 
        value="<b>Capa de Casos de Uso y Dominio</b>", 
        style="shape=folder;fontStyle=1;tabWidth=220;tabHeight=25;html=1;whiteSpace=wrap;fillColor=#dcfce7;strokeColor=#22c55e;fontColor=#14532d;fontSize=11;verticalAlign=top;align=left;spacingLeft=10;", 
        vertex="1", parent="be_subsystem")
    g_be_dom = ET.SubElement(be_dom_pkg, "mxGeometry", x="20", y="440", width="800", height="130")
    g_be_dom.set("as", "geometry")

    be_domains = [
        ("uc_ruta", "<b>&laquo;use-case&raquo;<br/>CalcularRutaUseCase</b><br/>Orquestador de navegación 3D", 40, 480, 230, 65, "#ffffff", "#4f46e5"),
        ("dm_astar", "<b>&laquo;domain-service&raquo;<br/>AStarAlgorithm</b><br/>Heurística euclidiana 3D y desniveles", 305, 480, 230, 65, "#ffffff", "#4f46e5"),
        ("uc_viz", "<b>&laquo;use-case&raquo;<br/>GenerarVisualizacionRutaUseCase</b><br/>Waypoints, flechas 3D y curva Bézier", 570, 480, 230, 65, "#ffffff", "#4f46e5"),
    ]
    for did, val, x, y, w, h, bg, st in be_domains:
        d_cell = ET.SubElement(root, "mxCell", id=did, value=val, 
            style=f"shape=module;align=center;verticalAlign=middle;html=1;whiteSpace=wrap;fillColor={bg};strokeColor={st};strokeWidth=1.5;fontColor=#0f172a;fontSize=9.5;shadow=1;", 
            vertex="1", parent="be_subsystem")
        gd = ET.SubElement(d_cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h))
        gd.set("as", "geometry")

    # Backend Infrastructure & Persistence
    be_inf_pkg = ET.SubElement(root, "mxCell", id="be_inf_pkg", 
        value="<b>Capa de Infraestructura y Persistencia (Shared)</b>", 
        style="shape=folder;fontStyle=1;tabWidth=280;tabHeight=25;html=1;whiteSpace=wrap;fillColor=#dcfce7;strokeColor=#22c55e;fontColor=#14532d;fontSize=11;verticalAlign=top;align=left;spacingLeft=10;", 
        vertex="1", parent="be_subsystem")
    g_be_inf = ET.SubElement(be_inf_pkg, "mxGeometry", x="20", y="590", width="800", height="180")
    g_be_inf.set("as", "geometry")

    be_infras = [
        ("inf_cache", "<b>&laquo;cache-adapter&raquo;<br/>MemoryCacheAdapter</b><br/>RAM Store (TTL 300s, &lt;2ms)", 40, 640, 230, 65, "#ffffff", "#d97706"),
        ("rp_nav", "<b>&laquo;repository&raquo;<br/>FirestoreNavegacionRepo</b><br/>Colección navigation-paths", 305, 640, 230, 65, "#ffffff", "#0d9488"),
        ("rp_loc", "<b>&laquo;repository&raquo;<br/>FirestoreLocacionRepo</b><br/>Colección locaciones", 570, 640, 230, 65, "#ffffff", "#0d9488"),
        ("inf_sdk", "<b>&laquo;cloud-adapter&raquo;<br/>FirebaseAdminSDK (v13.10.0)</b><br/>Única pasarela de conexión autenticada a GCP", 305, 725, 495, 35, "#fef3c7", "#d97706"),
    ]
    for iid, val, x, y, w, h, bg, st in be_infras:
        i_cell = ET.SubElement(root, "mxCell", id=iid, value=val, 
            style=f"shape=module;align=center;verticalAlign=middle;html=1;whiteSpace=wrap;fillColor={bg};strokeColor={st};strokeWidth=1.5;fontColor=#0f172a;fontSize=9.5;shadow=1;", 
            vertex="1", parent="be_subsystem")
        gi = ET.SubElement(i_cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h))
        gi.set("as", "geometry")

    # 3. EXTERNAL STORAGE & CLOUD
    # Storage Assets 3D
    ast_box = ET.SubElement(root, "mxCell", id="ast_box", 
        value="<b>&laquo;storage&raquo;<br/>Repositorio de Assets 3D (.obj / .mtl)</b><br/>Modelos Edificios A a L, texturas y calibración Edificio G", 
        style="shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=15;fillColor=#faf5ff;strokeColor=#9333ea;strokeWidth=1.5;fontColor=#581c87;fontSize=11;align=center;shadow=1;", 
        vertex="1", parent="1")
    g_ast = ET.SubElement(ast_box, "mxGeometry", x="140", y="960", width="480", height="90")
    g_ast.set("as", "geometry")

    # Google Cloud Firestore
    cloud_box = ET.SubElement(root, "mxCell", id="cloud_box", 
        value="<b>&laquo;cloud-platform&raquo;<br/>Google Cloud Firestore (NoSQL Distribuido)</b><br/>Colecciones: edificios, locaciones, navigation-paths y rutas-legacy", 
        style="shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=15;fillColor=#fef3c7;strokeColor=#d97706;strokeWidth=2;fontColor=#78350f;fontSize=11;align=center;shadow=1;", 
        vertex="1", parent="1")
    g_cloud = ET.SubElement(cloud_box, "mxGeometry", x="960", y="960", width="520", height="90")
    g_cloud.set("as", "geometry")

    # Connections / Interconnections
    interconnections = [
        ("c_http", "HTTPS / REST (JSON)", "s_api", "b_server", "#2563eb"),
        ("c_assets", "Carga HTTP Assets 3D", "c_map", "ast_box", "#9333ea"),
        ("c_gcp", "gRPC / HTTPS Admin SDK", "inf_sdk", "cloud_box", "#d97706"),
    ]
    for cid, label, src, tgt, col in interconnections:
        edge_style = f"html=1;verticalAlign=bottom;endArrow=block;rounded=1;strokeWidth=2;strokeColor={col};fontColor=#0f172a;fontSize=10;fontStyle=1;"
        edge = ET.SubElement(root, "mxCell", id=cid, value=label, style=edge_style, edge="1", parent="1")
        edge.set("source", src)
        edge.set("target", tgt)
        ge = ET.SubElement(edge, "mxGeometry", relative="1")
        ge.set("as", "geometry")

    xml_str = ET.tostring(mxfile, encoding="utf-8")
    return xml_str

xml_data = create_component_drawio()
artifact_path = r"C:\Users\vario\.gemini\antigravity\brain\6deb03f1-787d-40e2-abba-219cd3f98c46\diagrama_componentes.drawio"
with open(artifact_path, "wb") as f:
    f.write(xml_data)

workspace_path = r"c:\Users\vario\Documents\GitHub\Back_y_front\diagrama_componentes.drawio"
with open(workspace_path, "wb") as f:
    f.write(xml_data)

print("draw.io component diagrams created successfully!")
