const fs = require('fs');
const { execSync } = require('child_process');

let mermaid_code = `graph TB
    %% Título / Universo del Sistema
    subgraph Universo["Universo del Sistema: Arquitectura de Software InaGo — Diagrama de Componentes"]
        
        %% SUB-SISTEMA CLIENTE / FRONTEND
        subgraph FE["Frontend - Aplicacion Web SPA (Angular 18 + BabylonJS)"]
            subgraph FE_UI["Capa de Presentacion (UI Components)"]
                C_Map["Map3dContainerComponent<br/>Canvas WebGL, Shaders y GlowLayer"]
                C_Search["SearchAndNavDrawerComponent<br/>Buscador, Autocompletado y Catalogo"]
                C_Detail["LocationDetailComponent<br/>Ficha Recinto y Boton Como Llegar"]
                C_AdminUI["AdminPanelComponent<br/>Gestion de Edificios y Autenticacion"]
                C_Dev["DeveloperPanelComponent<br/>Fichas Equipo, Modal Lightbox y Signals"]
            end

            subgraph FE_Services["Capa de Servicios y Logica de Cliente"]
                S_Guide["InacapitoGuideService<br/>Asistente Virtual y Orientacion Guiada"]
                S_Build["BuildingRegistryService<br/>Catalogo 3D y Calibracion Edif. G"]
                S_Api["NavigationApiService<br/>Cliente HTTP REST y RxJS"]
            end

            C_Map --> S_Build
            C_Search --> S_Api
            C_Detail --> S_Api
            C_AdminUI --> S_Api
            C_Dev --> S_Guide
            S_Api --> C_Map
        end

        %% SUB-SISTEMA SERVIDOR / BACKEND
        subgraph BE["Backend - API REST (Node.js v24 + Express)"]
            
            subgraph BE_Boot["Arranque y Configuracion"]
                B_Server["server.js<br/>Listener HTTP - Puerto 3000"]
                B_App["app.js<br/>Ensamblador de Middlewares y Rutas"]
                B_Env["EnvConfig<br/>dotenv absolute path - Correccion BUG 01/02"]
                B_Server --> B_App
                B_App --> B_Env
            end

            subgraph BE_Mid["Middlewares de Seguridad y Rendimiento"]
                M_Rate["rateLimits<br/>express-rate-limit por IP"]
                M_Comp["compression<br/>Gzip 7.33MB a 1.15MB"]
                M_Auth["authMiddleware<br/>requireAdmin con timingSafeEqual"]
                M_Val["validateEdificio<br/>Whitelist y Sanitizacion Regex"]
            end

            subgraph BE_Ctrl["Controladores REST"]
                CT_Edif["EdificiosController<br/>GET /api/v1/edificios"]
                CT_Loc["LocacionesController<br/>GET /api/v1/locaciones"]
                CT_Nav["NavegacionController<br/>GET /api/v1/navegacion/ruta"]
                CT_Admin["FirestoreAdminController<br/>POST, PUT, DELETE /api/admin"]
            end

            subgraph BE_Domain["Casos de Uso y Dominio"]
                UC_Ruta["CalcularRutaUseCase<br/>Orquestador de Ruteo"]
                DM_AStar["AStarAlgorithm<br/>Heuristica Euclidiana 3D y Desnivel"]
                UC_Viz["GenerarVisualizacionRutaUseCase<br/>Waypoints, Flechas y Curva Bezier"]
                UC_Ruta --> DM_AStar
                UC_Ruta --> UC_Viz
            end

            subgraph BE_Infra["Infraestructura y Persistencia"]
                INF_Cache["MemoryCacheAdapter<br/>Almacen RAM - TTL 300s - Latencia inf 2ms"]
                RP_Nav["FirestoreNavegacionRepo"]
                RP_Loc["FirestoreLocacionRepo"]
                RP_Edif["FirestoreEdificioRepo"]
                INF_Sdk["FirebaseAdminSDK<br/>firebase-admin v13.10.0"]

                RP_Nav --> INF_Cache
                RP_Nav --> INF_Sdk
                RP_Loc --> INF_Sdk
                RP_Edif --> INF_Sdk
            end

            %% Enlaces internos Backend
            B_App --> M_Rate
            B_App --> M_Comp
            M_Rate --> CT_Edif
            M_Rate --> CT_Loc
            M_Rate --> CT_Nav
            M_Auth --> CT_Admin
            M_Val --> CT_Admin

            CT_Nav --> UC_Ruta
            UC_Ruta --> RP_Nav
            UC_Ruta --> RP_Loc
            CT_Edif --> RP_Edif
            CT_Loc --> RP_Loc
            CT_Admin --> RP_Edif
            CT_Admin --> RP_Loc
            CT_Admin --> RP_Nav
        end

        %% STORAGE DE ASSETS ESTÁTICOS
        subgraph ASSETS["Repositorio de Assets 3D"]
            AST_Models["Modelos 3D (.obj / .mtl)<br/>Texturas y Calibracion Edificio G"]
        end

        %% CLOUD GOOGLE
        subgraph CLOUD["Google Cloud Platform"]
            DB_Firestore[("Google Cloud Firestore<br/>Colecciones: edificios, locaciones,<br/>navigation-paths, rutas-legacy")]
        end

        %% INTERCONEXIÓN EXTERNA
        S_Api -- "Peticiones HTTPS REST (JSON)" --> B_Server
        C_Map -- "Carga de Modelos 3D" --> AST_Models
        INF_Sdk -- "gRPC / HTTPS Admin SDK" --> DB_Firestore
    end

    %% Estilos
    style Universo fill:#f8fafc,stroke:#334155,stroke-width:2px;
    style FE fill:#eff6ff,stroke:#2563eb,stroke-width:2px;
    style BE fill:#f0fdf4,stroke:#16a34a,stroke-width:2px;
    style CLOUD fill:#fef3c7,stroke:#d97706,stroke-width:2px;
    style ASSETS fill:#faf5ff,stroke:#9333ea,stroke-width:2px;
    style DB_Firestore fill:#fef3c7,stroke:#d97706,stroke-width:2px;
`;

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><script src="mermaid.min.js"></script></head><body><div id="diagram" class="mermaid">${mermaid_code}</div><script>mermaid.initialize({ startOnLoad: true });</script></body></html>`;
fs.writeFileSync('test_component.html', html);
const cwd = process.cwd().replace(/\\/g, '/');
const out = execSync(`"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --headless=new --disable-gpu --dump-dom "file:///${cwd}/test_component.html"`, { encoding: 'utf8' });
console.log('Any syntax error?', out.includes('Syntax error in text'));
console.log('Rendered SVG?', out.includes('<svg'));
