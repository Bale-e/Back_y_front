const fs = require('fs');
const { execSync } = require('child_process');

let mermaid_code = `flowchart TB
    %% TÍTULO / UNIVERSO DEL SISTEMA
    subgraph Universo["Universo del Sistema: Arquitectura Física y Red InaGo — Diagrama de Despliegue"]

        %% NODO 1: CLIENTES DE NAVEGACIÓN Y ACCESO PÚBLICO
        subgraph RedCampus["Red Local Campus INACAP / Internet Móvil"]
            
            subgraph Dev_Totem["&laquo;device&raquo; Tótem de Autoservicio (Sede INACAP)"]
                subgraph Env_Totem["&laquo;execution environment&raquo; Chrome OS / Windows Kiosk"]
                    Art_Totem["&laquo;artifact&raquo; <b>InaGo Web App</b><br/>Angular 18 SPA + BabylonJS WebGL<br/>(Modo Pantalla Completa / Touch)"]
                end
            end

            subgraph Dev_Mobile["&laquo;device&raquo; Smartphone / Tablet (Estudiantes y Visitas)"]
                subgraph Env_Mobile["&laquo;execution environment&raquo; Navegador Web Móvil"]
                    Art_Mobile["&laquo;artifact&raquo; <b>InaGo Responsive Client</b><br/>PWA Web Responsive<br/>(Chrome, Safari, Edge)"]
                end
            end

            subgraph Dev_PC["&laquo;device&raquo; Estación de Trabajo (Administradores / Operadores)"]
                subgraph Env_PC["&laquo;execution environment&raquo; Navegador Web Escritorio"]
                    Art_Admin["&laquo;artifact&raquo; <b>Admin &amp; Dev Portals</b><br/>Panel Gestión Edificios (HU-18)<br/>Panel Desarrolladores (HU-19)"]
                end
            end

        end

        %% NODO 2: SERVIDOR DE APLICACIÓN Y ASSETS (NODE.JS)
        subgraph ServidorHost["&laquo;device&raquo; Servidor de Aplicaciones y Web (Host Node.js)"]
            
            subgraph Env_Node["&laquo;execution environment&raquo; Node.js v24.15.0 Runtime (Linux / Windows Server)"]
                
                subgraph App_Core["Proceso Backend Express (Puerto 3000)"]
                    Art_Server["&laquo;artifact&raquo; <b>server.js / app.js</b><br/>Enrutador REST &amp; Middlewares<br/>(RateLimit, Compression, TimingSafeAuth)"]
                    Art_Cache["&laquo;artifact&raquo; <b>MemoryCacheAdapter</b><br/>Almacén Local en Memoria RAM<br/>(TTL 300s / Latencia inf 2ms)"]
                    Art_Motor["&laquo;artifact&raquo; <b>Motor A* 3D &amp; Bézier</b><br/>Algoritmo Heurístico Desniveles<br/>Generador Geometría Visualización"]
                    Art_SdkAdmin["&laquo;artifact&raquo; <b>Firebase Admin SDK v13.10.0</b><br/>Pasarela Única Credenciales SA"]
                end

                subgraph Static_Store["Almacén de Archivos Estáticos"]
                    Art_Models["&laquo;artifact&raquo; <b>Assets 3D Comprimidos (Gzip)</b><br/>Modelos Wavefront (.obj / .mtl)<br/>Texturas &amp; Calibración Edificio G"]
                end

            end

        end

        %% NODO 3: CLOUD BACKEND (GOOGLE CLOUD PLATFORM)
        subgraph GCP_Cloud["&laquo;cloud-platform&raquo; Google Cloud Platform (Región us-central1)"]
            
            subgraph Cloud_Firestore["&laquo;database system&raquo; Google Cloud Firestore (NoSQL Distribuido)"]
                Col_Edif["&laquo;collection&raquo; <b>edificios</b><br/>Metadata, pisos, elevaciones"]
                Col_Loc["&laquo;collection&raquo; <b>locaciones</b><br/>Aulas, laboratorios, coords 3D"]
                Col_Nav["&laquo;collection&raquo; <b>navigation-paths</b><br/>Grafo topológico, nodos, aristas"]
                Col_Rut["&laquo;collection&raquo; <b>rutas-legacy</b><br/>Trazas de contingencia"]
            end

            subgraph Cloud_IAM["&laquo;service&raquo; Cloud IAM &amp; Security"]
                Art_IAM["Service Account JSON Key<br/>Roles de lectura/escritura acotados"]
            end

        end

        %% CONEXIONES FÍSICAS Y PROTOCOLOS DE RED
        Art_Totem -- "HTTPS / TLS 1.3 (Puerto 3000 / 443)<br/>[REST JSON &amp; Assets 3D Gzip]" --> Art_Server
        Art_Mobile -- "HTTPS / TLS 1.3 (Puerto 3000 / 443)<br/>[REST JSON &amp; Assets 3D Gzip]" --> Art_Server
        Art_Admin -- "HTTPS Seguro con Token Admin<br/>[REST JSON Mutaciones]" --> Art_Server

        Art_Server --> Art_Cache
        Art_Server --> Art_Motor
        Art_Server --> Art_Models
        Art_Server --> Art_SdkAdmin

        Art_SdkAdmin -- "gRPC sobre HTTP/2 (TLS)<br/>[SDK Admin Autenticado / Canal Seguro]" --> Cloud_Firestore
        Art_SdkAdmin -. "Validación de Permisos" .-> Cloud_IAM

    end

    %% ESTILOS VISUALES
    style Universo fill:#f8fafc,stroke:#334155,stroke-width:2px;
    style RedCampus fill:#f1f5f9,stroke:#64748b,stroke-width:2px;
    style Dev_Totem fill:#ffffff,stroke:#0284c7,stroke-width:1.5px;
    style Dev_Mobile fill:#ffffff,stroke:#0284c7,stroke-width:1.5px;
    style Dev_PC fill:#ffffff,stroke:#0284c7,stroke-width:1.5px;
    style ServidorHost fill:#f0fdf4,stroke:#16a34a,stroke-width:2px;
    style Env_Node fill:#ffffff,stroke:#22c55e,stroke-width:1.5px;
    style GCP_Cloud fill:#fefce8,stroke:#ca8a04,stroke-width:2px;
    style Cloud_Firestore fill:#ffffff,stroke:#eab308,stroke-width:1.5px;
`;

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><script src="mermaid.min.js"></script></head><body><div id="diagram" class="mermaid">${mermaid_code}</div><script>mermaid.initialize({ startOnLoad: true });</script></body></html>`;
fs.writeFileSync('test_deploy.html', html);
const cwd = process.cwd().replace(/\\/g, '/');
const out = execSync(`"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --headless=new --disable-gpu --dump-dom "file:///${cwd}/test_deploy.html"`, { encoding: 'utf8' });
console.log('Any syntax error?', out.includes('Syntax error in text'));
console.log('Rendered SVG?', out.includes('<svg'));
