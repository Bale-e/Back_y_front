const fs = require('fs');
const { execSync } = require('child_process');

let mermaid_code = `graph TB
    %% Título / Universo del Sistema
    subgraph Universo["Universo del Sistema: Arquitectura de Software InaGo — Diagrama de Componentes"]
        
        %% SUB-SISTEMA CLIENTE / FRONTEND
        subgraph FE["&laquo;subsystem&raquo; Frontend: Aplicación Web SPA (Angular 18 + BabylonJS)"]
            subgraph FE_UI["Capa de Componentes de Presentación (UI)"]
                C_Map["&laquo;component&raquo;<br/><b>Map3dContainerComponent</b><br/>(Canvas WebGL, Shaders &amp; GlowLayer)"]
                C_Search["&laquo;component&raquo;<br/><b>SearchAndNavDrawerComponent</b><br/>(Buscador, Autocompletado &amp; Catálogo)"]
                C_Detail["&laquo;component&raquo;<br/><b>LocationDetailComponent</b><br/>(Ficha Recinto &amp; Botón Cómo Llegar)"]
                C_AdminUI["&laquo;component&raquo;<br/><b>AdminPanelComponent</b><br/>(Gestión de Edificios &amp; Autenticación)"]
                C_Dev["&laquo;component&raquo;<br/><b>DeveloperPanelComponent</b><br/>(Fichas Equipo, Modal Lightbox &amp; Signals)"]
            end

            subgraph FE_Services["Capa de Servicios y Dominio Frontend"]
                S_Guide["&laquo;service&raquo;<br/><b>InacapitoGuideService</b><br/>(Asistente Virtual &amp; Guía)"]
                S_Build["&laquo;service&raquo;<br/><b>BuildingRegistryService</b><br/>(Catálogo 3D &amp; Calibración Edif. G)"]
                S_Api["&laquo;service&raquo;<br/><b>NavigationApiService</b><br/>(Cliente HTTP / RxJS)"]
            end

            C_Map --> S_Build
            C_Search --> S_Api
            C_Detail --> S_Api
            C_AdminUI --> S_Api
            C_Dev --> S_Guide
            S_Api --> C_Map
        end

        %% SUB-SISTEMA SERVIDOR / BACKEND
        subgraph BE["&laquo;subsystem&raquo; Backend: API REST (Node.js v24 + Express)"]
            
            subgraph BE_Boot["Arranque y Configuración"]
                B_Server["&laquo;component&raquo;<br/><b>server.js</b><br/>(Listener HTTP / Puerto 3000)"]
                B_App["&laquo;component&raquo;<br/><b>app.js</b><br/>(Ensamblador de Middlewares)"]
                B_Env["&laquo;component&raquo;<br/><b>EnvConfig</b><br/>(dotenv absolute path - BUG 01/02)"]
                B_Server --> B_App
                B_App --> B_Env
            end

            subgraph BE_Mid["Middlewares de Seguridad y Rendimiento"]
                M_Rate["&laquo;middleware&raquo;<br/><b>rateLimits</b><br/>(express-rate-limit)"]
                M_Comp["&laquo;middleware&raquo;<br/><b>compression</b><br/>(Gzip 7.33MB &rarr; 1.15MB)"]
                M_Auth["&laquo;middleware&raquo;<br/><b>authMiddleware</b><br/>(requireAdmin / timingSafeEqual)"]
                M_Val["&laquo;middleware&raquo;<br/><b>validateEdificio</b><br/>(Whitelist &amp; Sanitización Regex)"]
            end

            subgraph BE_Ctrl["Controladores REST"]
                CT_Edif["&laquo;controller&raquo;<br/><b>EdificiosController</b><br/>(GET /api/v1/edificios)"]
                CT_Loc["&laquo;controller&raquo;<br/><b>LocacionesController</b><br/>(GET /api/v1/locaciones)"]
                CT_Nav["&laquo;controller&raquo;<br/><b>NavegacionController</b><br/>(GET /api/v1/navegacion/ruta)"]
                CT_Admin["&laquo;controller&raquo;<br/><b>FirestoreAdminController</b><br/>(POST/PUT/DELETE /api/admin)"]
            end

            subgraph BE_Domain["Casos de Uso y Dominio"]
                UC_Ruta["&laquo;use-case&raquo;<br/><b>CalcularRutaUseCase</b><br/>(Orquestador de Ruteo)"]
                DM_AStar["&laquo;domain-service&raquo;<br/><b>AStarAlgorithm</b><br/>(Heurística 3D &amp; Desnivel)"]
                UC_Viz["&laquo;use-case&raquo;<br/><b>GenerarVisualizacionRutaUseCase</b><br/>(Waypoints, Flechas &amp; Curva Bézier)"]
                UC_Ruta --> DM_AStar
                UC_Ruta --> UC_Viz
            end

            subgraph BE_Infra["Infraestructura y Persistencia"]
                INF_Cache["&laquo;cache-adapter&raquo;<br/><b>MemoryCacheAdapter</b><br/>(RAM Store / TTL 300s / &lt;2ms)"]
                RP_Nav["&laquo;repository&raquo;<br/><b>FirestoreNavegacionRepo</b>"]
                RP_Loc["&laquo;repository&raquo;<br/><b>FirestoreLocacionRepo</b>"]
                RP_Edif["&laquo;repository&raquo;<br/><b>FirestoreEdificioRepo</b>"]
                INF_Sdk["&laquo;cloud-adapter&raquo;<br/><b>FirebaseAdminSDK</b><br/>(firebase-admin v13.10.0)"]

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
        subgraph ASSETS["&laquo;storage&raquo; Repositorio Assets 3D"]
            AST_Models["Modelos 3D (.obj / .mtl)<br/>Texturas &amp; Calibración Edif. G"]
        end

        %% CLOUD GOOGLE
        subgraph CLOUD["&laquo;cloud-platform&raquo; Google Cloud Platform"]
            DB_Firestore[("<b>Google Cloud Firestore</b><br/>Colecciones: edificios, locaciones,<br/>navigation-paths, rutas-legacy")]
        end

        %% INTERCONEXIÓN EXTERNA
        S_Api -- "HTTPS / REST JSON" --> B_Server
        C_Map -- "HTTP GET Assets 3D" --> AST_Models
        INF_Sdk -- "gRPC / HTTPS Admin API" --> DB_Firestore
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
`;

fs.writeFileSync('verify_component.js', mermaid_code_test);
