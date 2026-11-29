# -*- coding: utf-8 -*-
"""
Script para actualizar el Product Backlog de InaGo! sincronizado con el historial de Git
desde mediados de octubre hasta la fecha actual (26 de noviembre de 2026).
Genera:
1. Product_Backlog_InaGo_Actualizado.xlsx (Excel con las 3 hojas completas)
2. Product_Backlog_InaGo_Actualizado.csv (CSV unificado)
"""

import os
import zipfile
import xml.sax.saxutils as saxutils

# --- DATOS HOJA 1: PRODUCT BACKLOG ---
backlog_rows = [
    # ID, Epica, Actor, Historia de Usuario, Criterios de Aceptacion, Prioridad, Story Points, Sprint, Estado
    ("HU-01", "Gestión de Contenido", "Administrador",
     "Como administrador, quiero gestionar los puntos de interés del mapa, para mantener actualizada la información de salas, servicios y ubicaciones.",
     "- CRUD de puntos de interés\n- Asociar punto a edificio/piso\n- Validar coordenadas 3D en Firestore",
     "Alta", "8", "Sprint 1", "Completado"),

    ("HU-02", "Gestión de Contenido", "Administrador",
     "Como administrador, quiero administrar las rutas de navegación entre puntos, para que el sistema calcule trayectos correctos dentro del campus.",
     "- CRUD de navigation-paths\n- Definir accesos, giros y waypoints\n- Asociar ruta a piso/edificio",
     "Alta", "8", "Sprint 1", "Completado"),

    ("HU-03", "Gestión de Contenido", "Administrador",
     "Como administrador, quiero gestionar los edificios registrados en el sistema, para agregar, editar o dar de baja edificios y sus pisos.",
     "- CRUD de edificios y elevaciones\n- Asociar modelo 3D (.obj/.mtl) por edificio/piso\n- Soporte para Edificios A, B, C, D y G",
     "Alta", "5", "Sprint 2", "Completado"),

    ("HU-04", "Gestión de Contenido", "Administrador",
     "Como administrador, quiero actualizar la información de salas y servicios, para reflejar cambios de nombre, uso o disponibilidad.",
     "- Edición de nombre/descripción\n- Historial y sincronización directa con Firestore\n- Validación de consistencia de recintos",
     "Media", "5", "Sprint 2", "Completado"),

    ("HU-05", "Configuración del Sistema", "Administrador",
     "Como administrador, quiero configurar parámetros del mapa (zoom, cámara, colores por piso), para ajustar la experiencia visual sin modificar código.",
     "- Ajustes de iluminación y contrastes\n- Paleta cromática distintiva por piso (Pisos pintados)\n- Límites orbitales y rotación suave",
     "Media", "5", "Sprint 3", "Completado"),

    ("HU-06", "Gestión de Contenido", "Administrador",
     "Como administrador, quiero administrar los servicios disponibles (baños, escaleras, accesos), para mantener actualizada su ubicación y estado.",
     "- Marcadores 3D e íconos vectoriales\n- Etiquetas de servicios posicionadas en escena\n- Vinculación piso/edificio",
     "Media", "5", "Sprint 3", "Completado"),

    ("HU-07", "Interacción con el Tótem", "Usuario",
     "Como usuario, quiero interactuar con el tótem táctil, para comenzar a explorar el mapa del campus sin ayuda externa.",
     "- Pantalla táctil responsiva y modo kiosco\n- Soporte de navegación táctil horizontal\n- Nav-Drawer desplegable para recintos",
     "Alta", "5", "Sprint 1", "Completado"),

    ("HU-08", "Navegación del Mapa", "Usuario",
     "Como usuario, quiero navegar el mapa 3D interactivo, para explorar los distintos edificios y pisos del campus.",
     "- Rotación orbital y zoom delimitado\n- Selector dinámico de pisos por edificio\n- Etiquetas de transición entre edificios",
     "Alta", "8", "Sprint 1", "Completado"),

    ("HU-09", "Búsqueda", "Usuario",
     "Como usuario, quiero buscar un sitio específico por nombre, para llegar directamente a él sin navegar manualmente por el mapa.",
     "- Barra de búsqueda con autocompletado en tiempo real\n- Filtro por coincidencia fonética/texto\n- Enfoque directo de cámara sobre el recinto",
     "Alta", "5", "Sprint 2", "Completado"),

    ("HU-10", "Búsqueda", "Usuario",
     "Como usuario, quiero buscar un punto de interés (sala, baño, escalera), para ubicar rápidamente servicios específicos dentro de un edificio.",
     "- Búsqueda categorizada por tipo de recinto\n- Resultados agrupados por edificio/piso\n- Selección rápida desde el listado",
     "Alta", "5", "Sprint 2", "Completado"),

    ("HU-11", "Información Detallada", "Usuario",
     "Como usuario, quiero ver información detallada de un punto de interés al seleccionarlo, para conocer su nombre, ubicación y descripción antes de dirigirme a él.",
     "- Tarjeta de detalle sin desenfoque de fondo\n- Datos: nombre, tipo, edificio, piso y descripción\n- Botón interactivo 'Cómo llegar'",
     "Alta", "5", "Sprint 2", "Completado"),

    ("HU-12", "Cálculo de Rutas", "Usuario",
     "Como usuario, quiero calcular una ruta accesible hacia un destino, para desplazarme evitando escaleras u obstáculos si lo requiero.",
     "- Algoritmo A* multinivel vía navigation-paths\n- Parámetro de penalización para rutas accesibles (rampas/ascensores)\n- Manejo de excepciones de conectividad",
     "Media", "8", "Sprint 3", "Completado"),

    ("HU-13", "Visualización de Rutas", "Usuario",
     "Como usuario, quiero visualizar la ruta calculada sobre el mapa 3D, para seguir visualmente el trayecto hasta mi destino.",
     "- Flechas direccionales vectoriales animadas\n- Curva suavizada Bézier (10 puntos intermedios)\n- Marcador destacado en destino final",
     "Alta", "8", "Sprint 3", "Completado"),

    ("HU-14", "Navegación del Mapa", "Usuario",
     "Como usuario, quiero hacer zoom en un cuerpo/sala específica al tocarla, para ver con más detalle esa ubicación dentro del edificio.",
     "- Animación cinematográfica suave de cámara\n- Ángulo orientado hacia el interior de la sala\n- Configuración de distancia focal por piso",
     "Media", "5", "Sprint 4", "Completado"),

    ("HU-15", "Arquitectura y Backend", "Equipo de Desarrollo",
     "Como equipo de desarrollo, queremos definir una arquitectura hexagonal y un modelo de datos robusto, para mantener el código organizado, mantenible y escalable a futuro.",
     "- Capas de Dominio, Aplicación e Infraestructura\n- Modelo NoSQL en Google Cloud Firestore\n- Saneamiento de configuración con .env.example",
     "Alta", "8", "Sprint 1", "Completado"),

    ("HU-16", "Seguridad y Backend", "Equipo de Desarrollo",
     "Como equipo de desarrollo, queremos autenticar y proteger las solicitudes hacia la API y Firebase mediante token y defensas perimetrales.",
     "- Middleware requireAdmin con validación segura de token\n- Middleware validateEdificio (lista blanca y regex)\n- Rate limiting por IP (1200 req/15min)",
     "Alta", "5", "Sprint 1", "Completado"),

    # --- NUEVAS HISTORIAS DE USUARIO CREADAS Y COMPLETADAS (Octubre - Noviembre 2026) ---
    ("HU-17", "Asistente Virtual", "Usuario",
     "Como usuario, quiero contar con un guía virtual interactivo ('Inacapito'), para recibir orientación amigable, recomendaciones y sugerencias de uso del mapa.",
     "- Servicio InacapitoGuideService reactivo en Angular\n- Mensajes y sugerencias contextuales según navegación\n- Avatar y diálogo animado integrado en la escena 3D",
     "Media", "5", "Sprint 3", "Completado"),

    ("HU-18", "Administración Segura", "Administrador",
     "Como administrador, quiero disponer de un panel web protegido para gestionar colecciones de Firestore (edificios, salas, rutas), sin manipular la consola de Firebase.",
     "- Controlador FirestoreAdminController con validación de rol\n- Interfaz gráfica moderna en Angular (admin-panel)\n- CRUD con feedback en tiempo real y protección ante inyecciones",
     "Alta", "8", "Sprint 3", "Completado"),

    ("HU-19", "Información del Proyecto", "Usuario",
     "Como usuario o evaluador, quiero consultar un panel con las fichas de los desarrolladores del proyecto, sus tecnologías, roles y mascota interactiva.",
     "- Componente developer-panel con diseño institucional\n- Fotos de perfil con visor Lightbox y fallback reactivo\n- Tarjetas de estadísticas técnicas y mascota 3D",
     "Baja", "3", "Sprint 4", "Completado"),

    ("HU-20", "Calidad y Rendimiento", "Equipo de Desarrollo",
     "Como equipo de desarrollo, queremos optimizar la memoria y el renderizado WebGL, para garantizar estabilidad continua (prueba de fatiga) y alta respuesta en tótems.",
     "- Adaptador MemoryCacheAdapter con TTL para reducir latencia un 49%\n- Tasa de cuadros sostenida a ~60 FPS en BabylonJS\n- Auditoría Google Lighthouse > 90 en Accesibilidad y Buenas Prácticas",
     "Alta", "5", "Sprint 4", "Completado")
]

# --- DATOS HOJA 2: RESUMEN POR SPRINT ---
resumen_rows = [
    ("Sprint 1", "HU-01, HU-02, HU-07, HU-08, HU-15, HU-16", "42", "Completado (100%)"),
    ("Sprint 2", "HU-03, HU-04, HU-09, HU-10, HU-11", "25", "Completado (100%)"),
    ("Sprint 3", "HU-05, HU-06, HU-12, HU-13, HU-17, HU-18", "39", "Completado (100%)"),
    ("Sprint 4", "HU-14, HU-19, HU-20", "13", "Completado (100%)"),
    ("Total General", "20 Historias de Usuario (MVP2 Estable)", "119", "Completado (100%)")
]

# --- DATOS HOJA 3: TAREAS DEL EQUIPO (Sincronizado con Planner y Git 15-Oct a 26-Nov) ---
tareas_rows = [
    # Tareas históricas de Septiembre
    ("Agregar coordenadas piso 1 edificio C a FireBase", "Vicente Jesús Chandía Rodríguez", "26/9", "Completado", "HU-01", "Gestión de Contenido"),
    ("Generar rutas entre pisos distintos", "Valentina Alejandra Ríos Canas", "27/9", "Completado", "HU-02", "Gestión de Contenido"),
    ("Continuar con la realización del segundo piso del edificio C", "Tomás Ignacio Palma Soto", "25/9", "Completado", "HU-03", "Gestión de Contenido"),
    ("Agregar visualización piso 1, edificio C", "Valentina Alejandra Ríos Canas", "27/9", "Completado", "HU-03", "Gestión de Contenido"),
    ("Tomar coordenadas del nuevo modelo", "Janier Torres Riascos", "25/9", "Completado", "HU-01", "Gestión de Contenido"),
    ("Agregar el zoom al edificio C", "Janier Torres Riascos", "25/9", "Completado", "HU-14", "Navegación del Mapa"),
    ("Agregar la etiqueta correspondiente al nuevo edificio", "Janier Torres Riascos", "25/9", "Completado", "HU-08", "Navegación del Mapa"),
    ("Realizar solicitudes GET de la API a Firebase mediante token de autenticación", "Janier Torres Riascos", "27/9", "Completado", "HU-16", "Arquitectura y Backend"),
    ("Refinar el sistema de obtención de rutas", "Valentina Alejandra Ríos Canas", "22/9", "Completado", "HU-02", "Gestión de Contenido"),
    ("Arreglar la base de datos: el nombre en la tarjeta no correspondía a la sala", "Vicente Jesús Chandía Rodríguez", "15/9", "Completado", "HU-11", "Información Detallada"),
    ("Agregar las etiquetas en los pisos correspondientes para ir a los demás edificios", "Janier Torres Riascos", "15/9", "Completado", "HU-08", "Navegación del Mapa"),
    ("Modificar modelo sede", "Tomás Ignacio Palma Soto", "31/8", "Completado", "HU-03", "Gestión de Contenido"),
    ("Comprobar modelo de la sede", "Valentina Alejandra Ríos Canas", "7/9", "Completado", "HU-03", "Gestión de Contenido"),
    ("Eliminar ventana piso 1 edificio B y paredes; alejar zoom edificio B piso 1", "Janier Torres Riascos", "8/9", "Completado", "HU-14", "Navegación del Mapa"),
    ("Arreglar el zoom del edificio B, piso 2", "Janier Torres Riascos", "8/9", "Completado", "HU-14", "Navegación del Mapa"),
    ("Eliminar tarjetas correspondientes del edificio B, piso 2", "Janier Torres Riascos", "8/9", "Completado", "HU-11", "Información Detallada"),
    ("Eliminar ventana piso 1; alejar zoom del piso 1 en todos los cuerpos", "Janier Torres Riascos", "8/9", "Completado", "HU-14", "Navegación del Mapa"),
    ("Revisar información sobre exportado de modelos", "Valentina Alejandra Ríos Canas", "7/9", "Completado", "HU-03", "Gestión de Contenido"),
    ("Modificar todo el piso 3 del edificio B: zoom, piso, nombres, paredes", "Janier Torres Riascos", "8/9", "Completado", "HU-14", "Navegación del Mapa"),
    ("Modelo primer piso edificio C", "Tomás Ignacio Palma Soto", "9/9", "Completado", "HU-03", "Gestión de Contenido"),
    ("Comenzar modelo de datos", "Valentina Alejandra Ríos Canas", "1/9", "Completado", "HU-15", "Arquitectura y Backend"),
    ("Revisar arquitectura hexagonal", "Valentina Alejandra Ríos Canas", "1/9", "Completado", "HU-15", "Arquitectura y Backend"),

    # Tareas ejecutadas desde mediados de Octubre hasta Noviembre (Verificadas en Git)
    ("Integrar modelo 3D y elevación del segundo piso del Edificio C", "Valentina Alejandra Ríos Canas", "13/10", "Completado", "HU-03", "Gestión de Contenido"),
    ("Desarrollar interfaz del Panel de Administración en Angular (admin-panel)", "Janier Torres Riascos", "19/10", "Completado", "HU-18", "Gestión de Contenido"),
    ("Implementar endpoints CRUD de edificios y pruebas de integración backend", "Janier Torres Riascos", "19/10", "Completado", "HU-03", "Arquitectura y Backend"),
    ("Actualizar y optimizar geometría del modelo general de la sede (INSTITUTO EN 3D)", "Valentina Alejandra Ríos Canas", "23/10", "Completado", "HU-03", "Gestión de Contenido"),
    ("Implementar casos de uso de rutas y control de navegación lateral", "Valentina Alejandra Ríos Canas", "23/10", "Completado", "HU-02", "Cálculo de Rutas"),
    ("Consolidar cálculo algorítmico de rutas con resolución de pisos y waypoints", "Valentina Alejandra Ríos Canas", "24/10", "Completado", "HU-12", "Cálculo de Rutas"),
    ("Configurar iluminación hemisférica y sombras en escena 3D BabylonJS", "Valentina Alejandra Ríos Canas", "25/10", "Completado", "HU-05", "Navegación del Mapa"),
    ("Modelar e integrar Pisos 1 y 2 del Edificio D con selector de niveles", "Janier Torres Riascos", "29/10", "Completado", "HU-03", "Gestión de Contenido"),
    ("Optimizar malla poligonal y texturas de la sede en Wavefront OBJ", "Valentina Alejandra Ríos Canas", "30/10", "Completado", "HU-20", "Gestión de Contenido"),
    ("Migrar e integrar modelo coloreado de la sede (Instituto3D-color)", "Valentina Alejandra Ríos Canas", "02/11", "Completado", "HU-05", "Navegación del Mapa"),
    ("Revisión exhaustiva y refactorización de código limpio en frontend y backend", "Valentina Alejandra Ríos Canas", "03/11", "Completado", "HU-15", "Arquitectura y Backend"),
    ("Generar y posicionar etiquetas 3D de salas y recintos en el mapa", "Janier Torres Riascos", "04/11", "Completado", "HU-06", "Navegación del Mapa"),
    ("Aplicar diferenciación cromática de pisos en el modelo 3D (Pisos pintados)", "Valentina Alejandra Ríos Canas", "04/11", "Completado", "HU-05", "Navegación del Mapa"),
    ("Desarrollar servicio de guía interactiva y asistente virtual Inacapito", "Valentina Alejandra Ríos Canas", "17/11", "Completado", "HU-17", "Asistente Virtual"),
    ("Implementar navegación táctil horizontal y mejoras de ergonomía UX", "Valentina Alejandra Ríos Canas", "17/11", "Completado", "HU-07", "Interacción con el Tótem"),
    ("Suavizar animaciones de rotación orbital y transiciones cinemáticas", "Valentina Alejandra Ríos Canas", "18/11", "Completado", "HU-14", "Navegación del Mapa"),
    ("Diseñar e integrar componente Nav-Drawer para búsqueda y lista de recintos", "Janier Torres Riascos", "19/11", "Completado", "HU-11", "Información Detallada"),
    ("Ajustar visualización de tarjetas de sala y corregir solapamiento de etiquetas", "Janier Torres Riascos", "19/11", "Completado", "HU-11", "Información Detallada"),
    ("Levantar, calibrar y registrar coordenadas 3D del Edificio G en Firestore", "Janier Torres Riascos", "20/11", "Completado", "HU-01", "Gestión de Contenido"),
    ("Integrar modelos 3D del Edificio G (Pisos 1 y 3) y actualizar catálogo", "Janier Torres Riascos", "23/11", "Completado", "HU-03", "Gestión de Contenido"),
    ("Ejecutar pruebas de fatiga, consumo de memoria y optimización en BabylonJS", "Docente / Área QA", "24/11", "Completado", "HU-20", "Calidad y Rendimiento"),
    ("Estandarizar variables de entorno con plantilla segura .env.example", "Docente / Área QA", "24/11", "Completado", "HU-15", "Seguridad y Backend"),
    ("Completar registro de coordenadas de salas del Edificio G (Pisos 1, 2 y 3)", "Janier Torres Riascos", "25/11", "Completado", "HU-01", "Gestión de Contenido"),
    ("Implementar FirestoreAdminController con autenticación de admin y rate limits", "Janier Torres Riascos", "25/11", "Completado", "HU-18", "Administración Segura"),
    ("Construir panel de desarrolladores con fotos, roles y mascota interactiva", "Janier Torres Riascos", "25/11", "Completado", "HU-19", "Información del Proyecto"),
    ("Automatizar suites de pruebas de testing: test_hexagonal y test_auth", "Valentina Alejandra Ríos Canas", "26/11", "Completado", "HU-16", "Calidad y Rendimiento"),
    ("Corregir vulnerabilidad de Mass Assignment y XSS mediante validateEdificio", "Janier Torres Riascos", "26/11", "Completado", "HU-16", "Seguridad y Backend"),
    ("Solucionar inversión topológica de Piso 2 y Entrepiso en Edificio G", "Janier Torres Riascos", "26/11", "Completado", "HU-03", "Gestión de Contenido"),
    ("Implementar manejo reactivo con Signals para fallback de fotos de perfil", "Janier Torres Riascos", "26/11", "Completado", "HU-19", "Información del Proyecto")
]

# --- GENERADOR CSV ---
csv_file_path = "Product_Backlog_InaGo_Actualizado.csv"
with open(csv_file_path, "w", encoding="utf-8-sig") as f_csv:
    f_csv.write("InaGO — Product Backlog (Actualizado a Noviembre 2026),,,,,,,,\n")
    f_csv.write("Mapa interactivo 3D del campus INACAP · Historias de usuario por épica y sprint,,,,,,,,\n")
    f_csv.write("ID,Épica,Actor,Historia de Usuario,Criterios de Aceptación,Prioridad,Story Points,Sprint,Estado\n")
    for row in backlog_rows:
        escaped_hu = '"' + row[3].replace('"', '""') + '"'
        escaped_ca = '"' + row[4].replace('"', '""') + '"'
        f_csv.write(f'{row[0]},{row[1]},{row[2]},{escaped_hu},{escaped_ca},{row[5]},{row[6]},{row[7]},{row[8]}\n')
    
    f_csv.write("\n\nInaGO — Resumen por Sprint (Actualizado),,,\n")
    f_csv.write("Distribución de historias y story points por sprint,,,\n")
    f_csv.write("Sprint,Historias Incluidas,Puntos Totales,Estado General\n")
    for r in resumen_rows:
        escaped_h = '"' + r[1].replace('"', '""') + '"'
        f_csv.write(f'{r[0]},{escaped_h},{r[2]},{r[3]}\n')
        
    f_csv.write("\n\nInaGO — Tareas del Equipo (Sincronizado con Microsoft Planner y Git),,,,,\n")
    f_csv.write("Historial y ejecución real verificada en commits de GitHub (15/10 al 26/11),,,,,\n")
    f_csv.write("Tarea,Responsable,Fecha,Estado,HU Relacionada,Épica\n")
    for t in tareas_rows:
        escaped_t = '"' + t[0].replace('"', '""') + '"'
        f_csv.write(f'{escaped_t},{t[1]},{t[2]},{t[3]},{t[4]},{t[5]}\n')

print(f"✓ Archivo CSV generado con éxito: {csv_file_path}")

# --- GENERADOR NATIVO XLSX (OpenXML con 3 Hojas Estilizadas) ---
xlsx_file_path = "Product_Backlog_InaGo_Actualizado.xlsx"

def col_to_letter(col_idx):
    # col_idx is 1-based
    result = ""
    while col_idx > 0:
        col_idx, remainder = divmod(col_idx - 1, 26)
        result = chr(65 + remainder) + result
    return result

def make_sheet_xml(title, subtitle, headers, data):
    xml_rows = []
    
    # Fila 1: Título
    xml_rows.append(f'<row r="1" ht="26" customHeight="1"><c r="A1" t="inlineStr" s="1"><is><t>{saxutils.escape(title)}</t></is></c></row>')
    # Fila 2: Subtítulo
    xml_rows.append(f'<row r="2" ht="20" customHeight="1"><c r="A2" t="inlineStr" s="2"><is><t>{saxutils.escape(subtitle)}</t></is></c></row>')
    # Fila 3: Cabeceras
    h_cells = []
    for c_idx, h in enumerate(headers, 1):
        cell_ref = f"{col_to_letter(c_idx)}3"
        h_cells.append(f'<c r="{cell_ref}" t="inlineStr" s="3"><is><t>{saxutils.escape(h)}</t></is></c>')
    xml_rows.append(f'<row r="3" ht="24" customHeight="1">{"".join(h_cells)}</row>')
    
    # Filas de datos
    for r_idx, row in enumerate(data, 4):
        cells = []
        is_even = (r_idx % 2 == 0)
        default_style = "4" if is_even else "5"
        
        for c_idx, val in enumerate(row, 1):
            cell_ref = f"{col_to_letter(c_idx)}{r_idx}"
            s = default_style
            # Resaltar estado
            if str(val) == "Completado" or "100%" in str(val):
                s = "6" # Verde
            elif "Alta" in str(val) or "Crítica" in str(val):
                s = "7" # Destacado
                
            cells.append(f'<c r="{cell_ref}" t="inlineStr" s="{s}"><is><t>{saxutils.escape(str(val))}</t></is></c>')
        xml_rows.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
        
    return f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>
    <col min="1" max="1" width="12" customWidth="1"/>
    <col min="2" max="2" width="22" customWidth="1"/>
    <col min="3" max="3" width="18" customWidth="1"/>
    <col min="4" max="4" width="45" customWidth="1"/>
    <col min="5" max="5" width="45" customWidth="1"/>
    <col min="6" max="6" width="12" customWidth="1"/>
    <col min="7" max="7" width="14" customWidth="1"/>
    <col min="8" max="8" width="14" customWidth="1"/>
    <col min="9" max="9" width="16" customWidth="1"/>
  </cols>
  <sheetData>
    {"".join(xml_rows)}
  </sheetData>
</worksheet>'''

sheet1_xml = make_sheet_xml(
    "InaGO — Product Backlog (Sincronizado a Noviembre 2026)",
    "Mapa interactivo 3D del campus INACAP · Historias de usuario por épica y sprint",
    ["ID", "Épica", "Actor", "Historia de Usuario", "Criterios de Aceptación", "Prioridad", "Story Points", "Sprint", "Estado"],
    backlog_rows
)

sheet2_xml = make_sheet_xml(
    "InaGO — Resumen por Sprint (Actualizado)",
    "Distribución de historias, story points y estado de avance por ciclo Scrum",
    ["Sprint", "Historias Incluidas", "Puntos Totales", "Estado General"],
    resumen_rows
)

sheet3_xml = make_sheet_xml(
    "InaGO — Tareas del Equipo (Sincronizado con Git y Planner)",
    "Seguimiento y ejecución real verificada en commits del repositorio (Agosto a Noviembre 2026)",
    ["Tarea", "Responsable", "Fecha", "Estado", "HU Relacionada", "Épica"],
    tareas_rows
)

styles_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="6">
    <font><name val="Segoe UI"/><sz val="10"/></font>
    <font><b/><name val="Segoe UI"/><sz val="14"/><color rgb="FFB91C1C"/></font>
    <font><i/><name val="Segoe UI"/><sz val="10"/><color rgb="FF475569"/></font>
    <font><b/><name val="Segoe UI"/><sz val="10"/><color rgb="FFFFFFFF"/></font>
    <font><b/><name val="Segoe UI"/><sz val="10"/><color rgb="FF047857"/></font>
    <font><b/><name val="Segoe UI"/><sz val="10"/><color rgb="FFB91C1C"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFD1FAE5"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyBorder="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyBorder="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
</styleSheet>'''

workbook_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Product Backlog" sheetId="1" r:id="rId1"/>
    <sheet name="Resumen por Sprint" sheetId="2" r:id="rId2"/>
    <sheet name="Tareas del Equipo" sheetId="3" r:id="rId3"/>
  </sheets>
</workbook>'''

workbook_rels_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>'''

content_types_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>'''

rels_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>'''

with zipfile.ZipFile(xlsx_file_path, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', content_types_xml)
    z.writestr('_rels/.rels', rels_xml)
    z.writestr('xl/_rels/workbook.xml.rels', workbook_rels_xml)
    z.writestr('xl/workbook.xml', workbook_xml)
    z.writestr('xl/styles.xml', styles_xml)
    z.writestr('xl/worksheets/sheet1.xml', sheet1_xml)
    z.writestr('xl/worksheets/sheet2.xml', sheet2_xml)
    z.writestr('xl/worksheets/sheet3.xml', sheet3_xml)

print(f"✓ Archivo Excel XLSX generado con éxito: {xlsx_file_path} ({os.path.getsize(xlsx_file_path):,} bytes)")
