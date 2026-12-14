# -*- coding: utf-8 -*-
"""
Generador del Product Backlog perfecto para InaGo!
Preserva al 100% los estilos, colores, fuentes, rellenos, bordes y formatos
del archivo original de Excel (media_1795663322209_f46d18de.xlsx).
Actualiza estados e incorpora todas las nuevas funciones desarrolladas entre mediados de octubre y noviembre de 2026.
"""

import os
import zipfile
import xml.sax.saxutils as saxutils

SRC_XLSX = r"C:/Users/t_roxx/.gemini/antigravity/brain/f89f02d9-df12-4415-a840-14d6dd51b1f8/.user_uploaded/media_1795663322209_f46d18de.xlsx"
OUT_XLSX = "Product_Backlog_InaGo_Actualizado.xlsx"
OUT_CSV  = "Product_Backlog_InaGo_Actualizado.csv"

# --- TABLA DE SHARED STRINGS DINÁMICA ---
shared_strings = []
string_to_id = {}

def get_str_id(s):
    if s is None:
        s = ""
    s = str(s)
    if s in string_to_id:
        return string_to_id[s]
    idx = len(shared_strings)
    shared_strings.append(s)
    string_to_id[s] = idx
    return idx

# --- DATOS HOJA 1: PRODUCT BACKLOG ---
# ID, Epica, Actor, Historia de Usuario, Criterios de Aceptacion, Prioridad, Story Points (num), Sprint, Estado
backlog_data = [
    ("HU-01", "Gestión de Contenido", "Administrador",
     "Como administrador, quiero gestionar los puntos de interés del mapa, para mantener actualizada la información de salas, servicios y ubicaciones.",
     "- CRUD de puntos de interés\n- Asociar punto a edificio/piso\n- Validar coordenadas 3D en Firestore",
     "Alta", 8, "Sprint 1", "Completado"),

    ("HU-02", "", "Administrador",
     "Como administrador, quiero administrar las rutas de navegación entre puntos, para que el sistema calcule trayectos correctos dentro del campus.",
     "- CRUD de navigation-paths\n- Definir accesos, giros y waypoints\n- Asociar ruta a piso/edificio",
     "Alta", 8, "Sprint 1", "Completado"),

    ("HU-03", "", "Administrador",
     "Como administrador, quiero gestionar los edificios registrados en el sistema, para agregar, editar o dar de baja edificios y sus pisos.",
     "- CRUD de edificios y elevaciones\n- Asociar modelo 3D (.obj) por edificio/piso\n- Soporte para Edificios A, B, C, D y G",
     "Alta", 5, "Sprint 2", "Completado"),

    ("HU-04", "", "Administrador",
     "Como administrador, quiero actualizar la información de salas y servicios, para reflejar cambios de nombre, uso o disponibilidad.",
     "- Edición de nombre/descripción\n- Historial y sincronización directa en Firestore\n- Validación de consistencia de recintos",
     "Media", 5, "Sprint 2", "Completado"),

    ("HU-05", "Configuración del Sistema", "Administrador",
     "Como administrador, quiero configurar parámetros del mapa (zoom, cámara, colores por piso), para ajustar la experiencia visual sin modificar código.",
     "- Panel de configuración visual\n- Iluminación hemisférica y sombras en BabylonJS\n- Diferenciación cromática por pisos (Pisos pintados)",
     "Media", 5, "Sprint 3", "Completado"),

    ("HU-06", "Gestión de Contenido", "Administrador",
     "Como administrador, quiero administrar los servicios disponibles (baños, escaleras, accesos), para mantener actualizada su ubicación y estado.",
     "- Marcadores 3D e íconos por tipo de servicio\n- Etiquetas 2D/3D posicionadas en escena\n- Asociar a piso/edificio",
     "Media", 5, "Sprint 3", "Completado"),

    ("HU-07", "Interacción con el Tótem", "Usuario",
     "Como usuario, quiero interactuar con el tótem táctil, para comenzar a explorar el mapa del campus sin ayuda externa.",
     "- Pantalla táctil responsiva y modo kiosco\n- Soporte de navegación táctil horizontal\n- Nav-Drawer lateral para recintos",
     "Alta", 5, "Sprint 1", "Completado"),

    ("HU-08", "Navegación del Mapa", "Usuario",
     "Como usuario, quiero navegar el mapa 3D interactivo, para explorar los distintos edificios y pisos del campus.",
     "- Rotación orbital y zoom delimitado\n- Selector dinámico de pisos por edificio\n- Etiquetas de transición entre edificios",
     "Alta", 8, "Sprint 1", "Completado"),

    ("HU-09", "Búsqueda", "Usuario",
     "Como usuario, quiero buscar un sitio específico por nombre, para llegar directamente a él sin navegar manualmente por el mapa.",
     "- Barra de búsqueda con autocompletado en tiempo real\n- Filtro en tiempo real por coincidencia\n- Enfoque inmediato de cámara sobre la sala",
     "Alta", 5, "Sprint 2", "Completado"),

    ("HU-10", "", "Usuario",
     "Como usuario, quiero buscar un punto de interés (sala, baño, escalera), para ubicar rápidamente servicios específicos dentro de un edificio.",
     "- Búsqueda categorizada por tipo de punto de interés\n- Resultados agrupados por edificio/piso\n- Menú categorizado en Nav-Drawer",
     "Alta", 5, "Sprint 2", "Completado"),

    ("HU-11", "Información Detallada", "Usuario",
     "Como usuario, quiero ver información detallada de un punto de interés al seleccionarlo, para conocer su nombre, ubicación y descripción antes de dirigirme a él.",
     "- Panel de detalle sin desenfoque de fondo\n- Datos: nombre, edificio, piso, descripción\n- Botón interactivo 'Cómo llegar'",
     "Alta", 5, "Sprint 2", "Completado"),

    ("HU-12", "Cálculo de Rutas", "Usuario",
     "Como usuario, quiero calcular una ruta accesible hacia un destino, para desplazarme evitando escaleras u obstáculos si lo requiero.",
     "- Cálculo vía navigation-paths con algoritmo A*\n- Parámetro de penalización para rutas accesibles (rampas/ascensores)\n- Manejo de excepciones y rutas no encontradas",
     "Media", 8, "Sprint 3", "Completado"),

    ("HU-13", "Visualización de Rutas", "Usuario",
     "Como usuario, quiero visualizar la ruta calculada sobre el mapa 3D, para seguir visualmente el trayecto hasta mi destino.",
     "- Flechas direccionales vectoriales animadas\n- Curva suavizada Bézier (10 puntos intermedios)\n- Marcador destacado en destino final",
     "Alta", 8, "Sprint 3", "Completado"),

    ("HU-14", "Navegación del Mapa", "Usuario",
     "Como usuario, quiero hacer zoom en un cuerpo/sala específica al tocarla, para ver con más detalle esa ubicación dentro del edificio.",
     "- Animación suave y cinemática de cámara\n- Ángulo orientado hacia el interior de la sala\n- Distancia focal configurable por piso/edificio",
     "Media", 5, "Sprint 4", "Completado"),

    ("HU-15", "Arquitectura y Backend", "Equipo de Desarrollo",
     "Como equipo de desarrollo, queremos definir una arquitectura hexagonal y un modelo de datos robusto, para mantener el código organizado, mantenible y escalable a futuro.",
     "- Capas de dominio, aplicación e infraestructura\n- Modelo de datos en Firestore (Edificios, Locaciones, navigation-paths)\n- Saneamiento y configuración con .env.example",
     "Alta", 8, "Sprint 1", "Completado"),

    ("HU-16", "", "Equipo de Desarrollo",
     "Como equipo de desarrollo, queremos autenticar las solicitudes hacia Firebase mediante token, para proteger el acceso a los datos del sistema.",
     "- Middleware requireAdmin con validación segura de token\n- Middleware validateEdificio (lista blanca y regex)\n- Limitador de peticiones rateLimits (1200 req/15min)",
     "Alta", 5, "Sprint 1", "Completado"),

    # --- NUEVAS FUNCIONES Y MÓDULOS DEL PROTOTIPO ---
    ("HU-17", "Asistente Virtual", "Usuario",
     "Como usuario, quiero interactuar con un guía virtual amigable ('Inacapito'), para recibir orientación interactiva, consejos de uso y asistencia en la navegación del campus.",
     "- Servicio InacapitoGuideService en Angular\n- Diálogos y sugerencias contextuales según la navegación\n- Avatar y presencia animada de la mascota en escena 3D",
     "Media", 5, "Sprint 3", "Completado"),

    ("HU-18", "Configuración del Sistema", "Administrador",
     "Como administrador, quiero acceder a un panel web protegido para gestionar directamente las entidades de Firestore (edificios, salas, rutas), sin manipular la consola de Firebase.",
     "- Interfaz web admin-panel con autenticación por token\n- Controlador backend FirestoreAdminController\n- Operaciones CRUD con sincronización instantánea y feedback",
     "Alta", 8, "Sprint 3", "Completado"),

    ("HU-19", "Información Detallada", "Usuario",
     "Como usuario o evaluador, quiero visualizar un panel de desarrolladores con las fichas del equipo, sus tecnologías, roles y catálogo de edificios de la sede.",
     "- Componente developer-panel con botón de acceso exclusivo\n- Fotos de perfil con marco degradado, glow y lightbox modal\n- Fallback reactivo con Signals ante fallo de carga de imagen\n- Catálogo de edificios de la sede (A al L) con especificaciones 3D",
     "Media", 5, "Sprint 4", "Completado"),

    ("HU-20", "Arquitectura y Backend", "Equipo de Desarrollo",
     "Como equipo de desarrollo, queremos optimizar la gestión de memoria y el renderizado WebGL, para garantizar estabilidad continua (prueba de fatiga) y latencias mínimas en tótems.",
     "- Adaptador MemoryCacheAdapter con TTL para reducir latencia un 49%\n- Tasa de cuadros sostenida a ~60 FPS en BabylonJS\n- Auditoría Google Lighthouse > 90 en Accesibilidad y Buenas Prácticas",
     "Alta", 5, "Sprint 4", "Completado"),

    ("HU-21", "Navegación del Mapa", "Usuario",
     "Como usuario, quiero navegar la topología completa del Edificio G diferenciando el segundo piso del entrepiso, para acceder correctamente tanto a las salas de clases como a las oficinas docentes.",
     "- Piso 2 carga salas de clases (G201 a G206)\n- Botón de Entrepiso carga oficinas de profesores del Edificio G\n- Calibración de coordenadas 3D de Pisos 1, 2 y 3 en Firestore",
     "Alta", 5, "Sprint 4", "Completado"),

    ("HU-22", "Arquitectura y Backend", "Equipo de Desarrollo",
     "Como equipo de desarrollo, queremos proteger los endpoints administrativos contra inyecciones y asignación masiva, para asegurar la integridad de la base de datos institucional.",
     "- Validación de atributos permitidos (lista blanca estricta en POST/PUT)\n- Sanitización sintáctica de campos de texto mediante regex seguro\n- Suites de pruebas automatizadas test_auth_endpoints y test_hexagonal",
     "Alta", 5, "Sprint 4", "Completado")
]

# --- DATOS HOJA 2: RESUMEN POR SPRINT ---
# Sprint, Historias Incluidas, Puntos Totales
sprint_summary = [
    ("Sprint 1", "HU-01, HU-02, HU-07, HU-08, HU-15, HU-16", 42),
    ("Sprint 2", "HU-03, HU-04, HU-09, HU-10, HU-11", 25),
    ("Sprint 3", "HU-05, HU-06, HU-12, HU-13, HU-17, HU-18", 39),
    ("Sprint 4", "HU-14, HU-19, HU-20, HU-21, HU-22", 25)
]
total_sp = sum(s[2] for s in sprint_summary)

# --- DATOS HOJA 3: TAREAS DEL EQUIPO ---
# Tarea, Responsable, Fecha, Estado, HU Relacionada, Epica
team_tasks = [
    # Tareas originales de Septiembre (con estados actualizados tras su compleción)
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
    ("Comprobar y validar geometría, escalas métricas, colisiones y posicionamiento del modelo 3D de la sede en Babylon.js", "Valentina Alejandra Ríos Canas", "7/9", "Completado", "HU-03", "Gestión de Contenido"),
    ("Revisar especificaciones técnicas sobre exportado de modelos 3D en formato Wavefront OBJ/MTL, triangulación de mallas y optimización de materiales para WebGL", "Valentina Alejandra Ríos Canas", "7/9", "Completado", "HU-03", "Gestión de Contenido"),
    ("Modificar todo el piso 3 del edificio B: zoom, piso, nombres, paredes, etc.", "Janier Torres Riascos", "8/9", "Completado", "HU-14", "Navegación del Mapa"),
    ("Modelo primer piso edificio C", "Tomás Ignacio Palma Soto", "9/9", "Completado", "HU-03", "Gestión de Contenido"),
    ("Comenzar modelo de datos", "Valentina Alejandra Ríos Canas", "1/9", "Completado", "HU-15", "Arquitectura y Backend"),
    ("Revisar arquitectura hexagonal", "Valentina Alejandra Ríos Canas", "1/9", "Completado", "HU-15", "Arquitectura y Backend"),

    # Tareas ejecutadas en Octubre y Noviembre (Verificadas en commits y código fuente de GitHub)
    ("Sincronizar colecciones de edificios y locaciones en base de datos Firestore", "Vicente Jesús Chandía Rodríguez", "12/10", "Completado", "HU-01", "Gestión de Contenido"),
    ("Integrar modelo 3D y elevación del segundo piso del Edificio C", "Valentina Alejandra Ríos Canas", "13/10", "Completado", "HU-03", "Gestión de Contenido"),
    ("Desarrollar componente y vista del panel de administración en Angular (admin-panel)", "Janier Torres Riascos", "19/10", "Completado", "HU-18", "Configuración del Sistema"),
    ("Implementar endpoints CRUD de edificios y pruebas de integración en backend", "Janier Torres Riascos", "19/10", "Completado", "HU-03", "Arquitectura y Backend"),
    ("Actualizar y optimizar geometría del modelo general de la sede (INSTITUTO EN 3D.obj)", "Valentina Alejandra Ríos Canas", "23/10", "Completado", "HU-03", "Gestión de Contenido"),
    ("Implementar casos de uso de rutas y control de navegación lateral en el mapa", "Valentina Alejandra Ríos Canas", "23/10", "Completado", "HU-02", "Cálculo de Rutas"),
    ("Consolidar cálculo algorítmico de rutas con resolución de pisos y waypoints", "Valentina Alejandra Ríos Canas", "24/10", "Completado", "HU-12", "Cálculo de Rutas"),
    ("Configurar iluminación hemisférica y sombras en escena 3D BabylonJS", "Valentina Alejandra Ríos Canas", "25/10", "Completado", "HU-05", "Navegación del Mapa"),
    ("Modelar e integrar Pisos 1 y 2 del Edificio D con selector de niveles", "Janier Torres Riascos", "29/10", "Completado", "HU-03", "Gestión de Contenido"),
    ("Optimizar malla poligonal y texturas de la sede en Wavefront OBJ", "Valentina Alejandra Ríos Canas", "30/10", "Completado", "HU-20", "Gestión de Contenido"),
    ("Migrar e integrar modelo coloreado de la sede (Instituto3D-color.obj)", "Valentina Alejandra Ríos Canas", "02/11", "Completado", "HU-05", "Navegación del Mapa"),
    ("Revisión exhaustiva y refactorización de código limpio en frontend y backend", "Valentina Alejandra Ríos Canas", "03/11", "Completado", "HU-15", "Arquitectura y Backend"),
    ("Generar y posicionar etiquetas 3D de salas y recintos en el mapa", "Janier Torres Riascos", "04/11", "Completado", "HU-06", "Navegación del Mapa"),
    ("Aplicar diferenciación cromática de pisos en el modelo 3D (Pisos pintados)", "Valentina Alejandra Ríos Canas", "04/11", "Completado", "HU-05", "Navegación del Mapa"),
    ("Desarrollar servicio de guía interactiva y asistente virtual Inacapito", "Valentina Alejandra Ríos Canas", "17/11", "Completado", "HU-17", "Asistente Virtual"),
    ("Implementar navegación táctil horizontal y mejoras de ergonomía UX", "Valentina Alejandra Ríos Canas", "17/11", "Completado", "HU-07", "Interacción con el Tótem"),
    ("Suavizar animaciones de rotación orbital y transiciones cinemáticas", "Valentina Alejandra Ríos Canas", "18/11", "Completado", "HU-14", "Navegación del Mapa"),
    ("Diseñar e integrar componente Nav-Drawer para búsqueda y recintos", "Janier Torres Riascos", "19/11", "Completado", "HU-11", "Información Detallada"),
    ("Ajustar visualización de tarjetas de sala y corregir solapamiento de etiquetas", "Janier Torres Riascos", "19/11", "Completado", "HU-11", "Información Detallada"),
    ("Levantar, calibrar y registrar coordenadas 3D del Edificio G en Firestore", "Janier Torres Riascos", "20/11", "Completado", "HU-01", "Gestión de Contenido"),
    ("Integrar modelos 3D del Edificio G (Pisos 1 y 3) y actualizar catálogo", "Janier Torres Riascos", "23/11", "Completado", "HU-03", "Gestión de Contenido"),
    ("Ejecutar pruebas de fatiga, consumo de memoria y optimización en BabylonJS", "Docente / Área QA", "24/11", "Completado", "HU-20", "Arquitectura y Backend"),
    ("Estandarizar variables de entorno con plantilla segura .env.example", "Docente / Área QA", "24/11", "Completado", "HU-15", "Arquitectura y Backend"),
    ("Completar registro de coordenadas de salas del Edificio G (Pisos 1, 2 y 3)", "Janier Torres Riascos", "25/11", "Completado", "HU-01", "Gestión de Contenido"),
    ("Implementar FirestoreAdminController con autenticación de admin y rate limits", "Janier Torres Riascos", "25/11", "Completado", "HU-18", "Configuración del Sistema"),
    ("Construir panel de desarrolladores con fotos, roles, bios y catálogo de edificios", "Janier Torres Riascos", "25/11", "Completado", "HU-19", "Información Detallada"),
    ("Preparar fichas técnicas y modelos de edificios A a L para el panel de desarrolladores", "Tomás Ignacio Palma Soto", "25/11", "Completado", "HU-19", "Información Detallada"),
    ("Automatizar suites de pruebas de testing: test_hexagonal y test_auth", "Valentina Alejandra Ríos Canas", "26/11", "Completado", "HU-22", "Arquitectura y Backend")
]

# --- REGISTRO PREVIO DE STRINGS FIJOS DE CABECERAS PARA PRESERVAR IDS ---
get_str_id("InaGO — Product Backlog")
get_str_id("Mapa interactivo 3D del campus INACAP · Historias de usuario por épica y sprint")
get_str_id("ID")
get_str_id("Épica")
get_str_id("Actor")
get_str_id("Historia de Usuario")
get_str_id("Criterios de Aceptación")
get_str_id("Prioridad")
get_str_id("Story Points")
get_str_id("Sprint")
get_str_id("Estado")

get_str_id("InaGO — Resumen por Sprint")
get_str_id("Distribución de historias y story points por sprint")
get_str_id("Historias Incluidas")
get_str_id("Puntos Totales")
get_str_id("Total")

get_str_id("InaGO — Tareas del Equipo")
get_str_id("Sincronizado desde Microsoft Planner · vinculado a cada Historia de Usuario")
get_str_id("Tarea")
get_str_id("Responsable")
get_str_id("Fecha")
get_str_id("HU Relacionada")

# Registrar datos de backlog
for row in backlog_data:
    get_str_id(row[0]) # ID
    if row[1]:
        get_str_id(row[1]) # Epica
    get_str_id(row[2]) # Actor
    get_str_id(row[3]) # HU
    get_str_id(row[4]) # Criterios
    get_str_id(row[5]) # Prioridad
    get_str_id(row[7]) # Sprint
    get_str_id(row[8]) # Estado

# Registrar datos de resumen
for s in sprint_summary:
    get_str_id(s[0])
    get_str_id(s[1])

# Registrar datos de tareas
for t in team_tasks:
    get_str_id(t[0])
    get_str_id(t[1])
    get_str_id(t[2])
    get_str_id(t[3])
    get_str_id(t[4])
    get_str_id(t[5])

# --- GENERADOR DE XML DE SHEET 1 ---
def build_sheet1_xml():
    cols_xml = '''<cols>
  <col min="1" max="1" width="8.0" customWidth="1"/>
  <col min="2" max="2" width="24.0" customWidth="1"/>
  <col min="3" max="3" width="18.0" customWidth="1"/>
  <col min="4" max="4" width="45.0" customWidth="1"/>
  <col min="5" max="5" width="48.0" customWidth="1"/>
  <col min="6" max="6" width="12.0" customWidth="1"/>
  <col min="7" max="7" width="13.0" customWidth="1"/>
  <col min="8" max="8" width="12.0" customWidth="1"/>
  <col min="9" max="9" width="15.0" customWidth="1"/>
</cols>'''
    
    rows_xml = []
    # Row 1
    t_id_r1 = get_str_id("InaGO — Product Backlog")
    rows_xml.append(f'<row r="1" ht="26" customHeight="1">'
                    f'<c r="A1" s="5" t="s"><v>{t_id_r1}</v></c>'
                    f'<c r="B1" s="5"/><c r="C1" s="5"/><c r="D1" s="5"/><c r="E1" s="5"/>'
                    f'</row>')
    # Row 2
    t_id_r2 = get_str_id("Mapa interactivo 3D del campus INACAP · Historias de usuario por épica y sprint")
    rows_xml.append(f'<row r="2" ht="20" customHeight="1">'
                    f'<c r="A2" s="4" t="s"><v>{t_id_r2}</v></c>'
                    f'<c r="B2" s="4"/><c r="C2" s="4"/><c r="D2" s="4"/><c r="E2" s="4"/>'
                    f'</row>')
    # Row 3 (Headers)
    headers = ["ID", "Épica", "Actor", "Historia de Usuario", "Criterios de Aceptación", "Prioridad", "Story Points", "Sprint", "Estado"]
    h_cells = []
    for c_idx, h in enumerate(headers):
        col_letter = chr(65 + c_idx)
        h_id = get_str_id(h)
        h_cells.append(f'<c r="{col_letter}3" s="6" t="s"><v>{h_id}</v></c>')
    rows_xml.append(f'<row r="3" ht="24" customHeight="1">{"".join(h_cells)}</row>')
    
    # Rows 4+
    for idx, item in enumerate(backlog_data, 4):
        hu_id, epica, actor, hu_desc, crit, prior, sp, sprint, estado = item
        
        c_a = f'<c r="A{idx}" s="7" t="s"><v>{get_str_id(hu_id)}</v></c>'
        if epica:
            c_b = f'<c r="B{idx}" s="3" t="s"><v>{get_str_id(epica)}</v></c>'
        else:
            c_b = f'<c r="B{idx}" s="1"/>'
        c_c = f'<c r="C{idx}" s="9" t="s"><v>{get_str_id(actor)}</v></c>'
        c_d = f'<c r="D{idx}" s="10" t="s"><v>{get_str_id(hu_desc)}</v></c>'
        c_e = f'<c r="E{idx}" s="10" t="s"><v>{get_str_id(crit)}</v></c>'
        
        # Prioridad: Alta s=11, Media/Baja s=9
        s_prior = "11" if prior == "Alta" else "9"
        c_f = f'<c r="F{idx}" s="{s_prior}" t="s"><v>{get_str_id(prior)}</v></c>'
        
        # SP: numérico
        c_g = f'<c r="G{idx}" s="9"><v>{sp}</v></c>'
        
        # Sprint
        c_h = f'<c r="H{idx}" s="9" t="s"><v>{get_str_id(sprint)}</v></c>'
        
        # Estado: Completado s=20 (verde), Pendiente s=12 (azul), Pendiente (atrasada) s=11 (rojo)
        s_est = "20" if estado == "Completado" else ("11" if "atrasada" in estado else "12")
        c_i = f'<c r="I{idx}" s="{s_est}" t="s"><v>{get_str_id(estado)}</v></c>'
        
        rows_xml.append(f'<row r="{idx}">{"".join([c_a, c_b, c_c, c_d, c_e, c_f, c_g, c_h, c_i])}</row>')

    return f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  {cols_xml}
  <sheetData>
    {"".join(rows_xml)}
  </sheetData>
</worksheet>'''

# --- GENERADOR DE XML DE SHEET 2 ---
def build_sheet2_xml():
    cols_xml = '''<cols>
  <col min="1" max="1" width="16.0" customWidth="1"/>
  <col min="2" max="2" width="45.0" customWidth="1"/>
  <col min="3" max="3" width="18.0" customWidth="1"/>
</cols>'''
    
    rows_xml = []
    # Row 1
    t_id_r1 = get_str_id("InaGO — Resumen por Sprint")
    rows_xml.append(f'<row r="1" ht="26" customHeight="1">'
                    f'<c r="A1" s="5" t="s"><v>{t_id_r1}</v></c>'
                    f'<c r="B1" s="5"/><c r="C1" s="5"/>'
                    f'</row>')
    # Row 2
    t_id_r2 = get_str_id("Distribución de historias y story points por sprint")
    rows_xml.append(f'<row r="2" ht="20" customHeight="1">'
                    f'<c r="A2" s="4" t="s"><v>{t_id_r2}</v></c>'
                    f'<c r="B2" s="4"/><c r="C2" s="4"/>'
                    f'</row>')
    # Row 3 (Headers)
    headers = ["Sprint", "Historias Incluidas", "Puntos Totales"]
    h_cells = []
    for c_idx, h in enumerate(headers):
        col_letter = chr(65 + c_idx)
        h_id = get_str_id(h)
        h_cells.append(f'<c r="{col_letter}3" s="6" t="s"><v>{h_id}</v></c>')
    rows_xml.append(f'<row r="3" ht="24" customHeight="1">{"".join(h_cells)}</row>')
    
    # Rows 4 to 7
    for s_idx, (s_name, s_hus, s_pts) in enumerate(sprint_summary, 4):
        is_even = (s_idx % 2 == 0)
        s_a = "21" if is_even else "24"
        s_b = "22" if is_even else "25"
        s_c = "23" if is_even else "26"
        
        c_a = f'<c r="A{s_idx}" s="{s_a}" t="s"><v>{get_str_id(s_name)}</v></c>'
        c_b = f'<c r="B{s_idx}" s="{s_b}" t="s"><v>{get_str_id(s_hus)}</v></c>'
        c_c = f'<c r="C{s_idx}" s="{s_c}"><v>{s_pts}</v></c>'
        rows_xml.append(f'<row r="{s_idx}">{"".join([c_a, c_b, c_c])}</row>')
        
    # Row 8: Total
    tot_row = len(sprint_summary) + 4
    c_a_tot = f'<c r="A{tot_row}" s="27" t="s"><v>{get_str_id("Total")}</v></c>'
    c_b_tot = f'<c r="B{tot_row}" s="28"/>'
    c_c_tot = f'<c r="C{tot_row}" s="27"><v>{total_sp}</v></c>'
    rows_xml.append(f'<row r="{tot_row}" ht="22" customHeight="1">{"".join([c_a_tot, c_b_tot, c_c_tot])}</row>')

    return f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  {cols_xml}
  <sheetData>
    {"".join(rows_xml)}
  </sheetData>
</worksheet>'''

# --- GENERADOR DE XML DE SHEET 3 ---
def build_sheet3_xml():
    cols_xml = '''<cols>
  <col min="1" max="1" width="50.0" customWidth="1"/>
  <col min="2" max="2" width="28.0" customWidth="1"/>
  <col min="3" max="3" width="10.0" customWidth="1"/>
  <col min="4" max="4" width="16.0" customWidth="1"/>
  <col min="5" max="5" width="14.0" customWidth="1"/>
  <col min="6" max="6" width="24.0" customWidth="1"/>
</cols>'''
    
    rows_xml = []
    # Row 1
    t_id_r1 = get_str_id("InaGO — Tareas del Equipo")
    rows_xml.append(f'<row r="1" ht="26" customHeight="1">'
                    f'<c r="A1" s="5" t="s"><v>{t_id_r1}</v></c>'
                    f'<c r="B1" s="5"/><c r="C1" s="5"/><c r="D1" s="5"/><c r="E1" s="5"/><c r="F1" s="5"/>'
                    f'</row>')
    # Row 2
    t_id_r2 = get_str_id("Sincronizado desde Microsoft Planner · vinculado a cada Historia de Usuario")
    rows_xml.append(f'<row r="2" ht="20" customHeight="1">'
                    f'<c r="A2" s="4" t="s"><v>{t_id_r2}</v></c>'
                    f'<c r="B2" s="4"/><c r="C2" s="4"/><c r="D2" s="4"/><c r="E2" s="4"/><c r="F2" s="4"/>'
                    f'</row>')
    # Row 3 (Headers)
    headers = ["Tarea", "Responsable", "Fecha", "Estado", "HU Relacionada", "Épica"]
    h_cells = []
    for c_idx, h in enumerate(headers):
        col_letter = chr(65 + c_idx)
        h_id = get_str_id(h)
        h_cells.append(f'<c r="{col_letter}3" s="6" t="s"><v>{h_id}</v></c>')
    rows_xml.append(f'<row r="3" ht="24" customHeight="1">{"".join(h_cells)}</row>')
    
    # Rows 4+
    for idx, item in enumerate(team_tasks, 4):
        tarea, resp, fecha, estado, hu_rel, epica = item
        
        c_a = f'<c r="A{idx}" s="10" t="s"><v>{get_str_id(tarea)}</v></c>'
        
        # Responsable style:
        # Vicente -> s=29, Valentina -> s=31, Tomás -> s=32, Janier -> s=33, QA/Docente -> s=31
        if "Vicente" in resp:
            s_resp = "29"
        elif "Valentina" in resp:
            s_resp = "31"
        elif "Tomás" in resp:
            s_resp = "32"
        elif "Janier" in resp:
            s_resp = "33"
        else:
            s_resp = "35"
        c_b = f'<c r="B{idx}" s="{s_resp}" t="s"><v>{get_str_id(resp)}</v></c>'
        
        c_c = f'<c r="C{idx}" s="9" t="s"><v>{get_str_id(fecha)}</v></c>'
        
        # Estado: Completado s=20 (verde), Pendiente s=12 (azul), Pendiente (atrasada) s=11 (rojo)
        if estado == "Completado":
            s_est = "20"
        elif "atrasada" in estado:
            s_est = "11"
        else:
            s_est = "12"
        c_d = f'<c r="D{idx}" s="{s_est}" t="s"><v>{get_str_id(estado)}</v></c>'
        
        c_e = f'<c r="E{idx}" s="7" t="s"><v>{get_str_id(hu_rel)}</v></c>'
        
        # Epica style:
        # Gestión de Contenido -> 30, Navegación del Mapa -> 34, Arquitectura y Backend -> 35, Información Detallada -> 36, etc.
        if "Contenido" in epica:
            s_epi = "30"
        elif "Navegación" in epica:
            s_epi = "34"
        elif "Backend" in epica or "Arquitectura" in epica:
            s_epi = "35"
        elif "Información" in epica or "Búsqueda" in epica:
            s_epi = "36"
        elif "Rutas" in epica:
            s_epi = "34"
        elif "Virtual" in epica or "Tótem" in epica:
            s_epi = "30"
        else:
            s_epi = "30"
        c_f = f'<c r="F{idx}" s="{s_epi}" t="s"><v>{get_str_id(epica)}</v></c>'
        
        rows_xml.append(f'<row r="{idx}">{"".join([c_a, c_b, c_c, c_d, c_e, c_f])}</row>')

    return f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  {cols_xml}
  <sheetData>
    {"".join(rows_xml)}
  </sheetData>
</worksheet>'''

# --- GENERADOR DE XML DE SHARED STRINGS ---
def build_shared_strings_xml():
    si_elements = []
    for s in shared_strings:
        escaped = saxutils.escape(s)
        si_elements.append(f'<si><t xml:space="preserve">{escaped}</t></si>')
    
    return f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="{len(shared_strings)}" uniqueCount="{len(shared_strings)}">
  {"".join(si_elements)}
</sst>'''

# Construir XMLs
sheet1_xml = build_sheet1_xml()
sheet2_xml = build_sheet2_xml()
sheet3_xml = build_sheet3_xml()
shared_strings_xml = build_shared_strings_xml()

# Leer archivos originales para empaquetar
with zipfile.ZipFile(SRC_XLSX, "r") as src_zip:
    files_to_copy = {}
    for name in src_zip.namelist():
        if name not in ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml', 'xl/sharedStrings.xml']:
            files_to_copy[name] = src_zip.read(name)

# Escribir el nuevo archivo XLSX
with zipfile.ZipFile(OUT_XLSX, "w", zipfile.ZIP_DEFLATED) as out_zip:
    for name, data in files_to_copy.items():
        out_zip.writestr(name, data)
    out_zip.writestr('xl/worksheets/sheet1.xml', sheet1_xml.encode('utf-8'))
    out_zip.writestr('xl/worksheets/sheet2.xml', sheet2_xml.encode('utf-8'))
    out_zip.writestr('xl/worksheets/sheet3.xml', sheet3_xml.encode('utf-8'))
    out_zip.writestr('xl/sharedStrings.xml', shared_strings_xml.encode('utf-8'))

print(f"✓ Archivo Excel generado: {OUT_XLSX} ({os.path.getsize(OUT_XLSX):,} bytes)")

# --- GENERADOR CSV UNIFICADO ---
with open(OUT_CSV, "w", encoding="utf-8-sig") as f_csv:
    f_csv.write("InaGO — Product Backlog,,,,,,,,\n")
    f_csv.write("Mapa interactivo 3D del campus INACAP · Historias de usuario por épica y sprint,,,,,,,,\n")
    f_csv.write("ID,Épica,Actor,Historia de Usuario,Criterios de Aceptación,Prioridad,Story Points,Sprint,Estado\n")
    for row in backlog_data:
        escaped_hu = '"' + row[3].replace('"', '""') + '"'
        escaped_ca = '"' + row[4].replace('"', '""') + '"'
        f_csv.write(f'{row[0]},{row[1]},{row[2]},{escaped_hu},{escaped_ca},{row[5]},{row[6]},{row[7]},{row[8]}\n')
    
    f_csv.write("\n\nInaGO — Resumen por Sprint,,,\n")
    f_csv.write("Distribución de historias y story points por sprint,,,\n")
    f_csv.write("Sprint,Historias Incluidas,Puntos Totales\n")
    for r in sprint_summary:
        escaped_h = '"' + r[1].replace('"', '""') + '"'
        f_csv.write(f'{r[0]},{escaped_h},{r[2]}\n')
    f_csv.write(f'Total,,{total_sp}\n')
        
    f_csv.write("\n\nInaGO — Tareas del Equipo,,,,,\n")
    f_csv.write("Sincronizado desde Microsoft Planner · vinculado a cada Historia de Usuario,,,,,\n")
    f_csv.write("Tarea,Responsable,Fecha,Estado,HU Relacionada,Épica\n")
    for t in team_tasks:
        escaped_t = '"' + t[0].replace('"', '""') + '"'
        f_csv.write(f'{escaped_t},{t[1]},{t[2]},{t[3]},{t[4]},{t[5]}\n')

print(f"✓ Archivo CSV generado: {OUT_CSV} ({os.path.getsize(OUT_CSV):,} bytes)")
