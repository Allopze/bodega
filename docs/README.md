# Documentación del proyecto

Punto de entrada a `docs/`. La documentación viva de arquitectura y diseño está en la raíz
(`ARCHITECTURE.md`, `DESIGN.md`, `STYLING.md`) y en `README.md`; todo lo demás —auditorías,
planes, ADR, manuales y referencias por dominio— vive aquí.

## Cómo se organiza

- **Una carpeta por dominio** cuando el material es de un solo módulo: `mantencion/`,
  `prevencion/`, `facturacion/`, `combustibles/`, `compras/`, `ti/`, `flota/`.
- **`audits/`** para auditorías puntuales, aunque toquen un dominio. Se nombran
  `AUDITORIA_<TEMA>_<AAAA-MM-DD>.md` y conviven con la serie histórica.
- **`decisions/`** para ADR transversales (`ADR-NNN-<tema>.md`). Los ADR de un dominio
  viven en `<dominio>/adr/` (por ejemplo `mantencion/adr/`).
- **`deploy/`** para runbook, respaldos y procedimientos de despliegue.
- **`archive/`** para planes y TODO cerrados que se conservan como historial.
- **`<dominio>/referencias/`** para planillas, PDF, mockups y capturas que respaldan un
  documento. Son material de trabajo: no se versionan (ver abajo).

## Índice

| Ruta | Contenido |
|---|---|
| `auditoria-componentes.md` | Auditoría transversal de componentes de UI |
| `audits/` | Auditorías puntuales (operacional, UI/UX, prevención, mantención, TI, PDTP) |
| `archive/` | Planes y TODO históricos ya cerrados (`archive/planificacion/`) |
| `combustibles/` | Integración COPEC/Aramco, gaps y remediaciones del módulo |
| `compras/` | Conciliador Odoo/ERPNext y auditorías de compras |
| `decisions/` | ADR transversales |
| `demos/` | Mockups y prototipos HTML (no versionados) |
| `deploy/` | Runbook, respaldos/restauración, baseline de migraciones, despliegue |
| `facturacion/` | Arquitectura, integraciones DTE, operación y rollback de facturación |
| `flota/` | Referencias de flota y equipos (`flota/referencias/`) |
| `peajes.md` | Peajes por faena: pantallas, consulta a los portales, servicio y tarifas |
| `investigacion/` | Investigaciones puntuales (por ejemplo VisionLink) |
| `mandantes/` | Portal de mandantes: decisiones, qué se muestra, cómo se aísla una cuenta externa e informes pendientes |
| `mantencion/` | Especificación, planes, ADR, matrices 2026-12 y referencias del módulo |
| `manual-prevencion/` | Manual y guía de facilitación para usuarios |
| `planificacion/` | Planes de mejora transversales (UI/UX de Miper y TI) |
| `prevencion/` | Programa preventivo, PDTP, acreditación, auditorías y anexos SST del dominio |
| `qa/` | Protocolos de prueba de comprensión e integridad operacional |
| `seguridad/` | Notas de seguridad y Strix |
| `superpowers/` | Specs y planes generados por el flujo de trabajo asistido |
| `ti/` | Documentación del módulo TI |
| `VisionLink/` | Guías y colecciones de la API de VisionLink |
| `archivo-prevencion/`, `Prevención Biodiversa/`, `Prevención Grúas/` | Archivo documental crudo de la operación preventiva (datos personales; no versionado) |
| `facturas_apro_treck_kupfer/` | Documentos de facturación de proveedor (no versionado) |

## Qué se versiona

`.gitignore` declara `docs/` como **lista blanca**: solo se versionan `.md` y `.svg`
(`/docs/**` con excepciones `*.md` y `*.svg`). Todo lo demás —`.xlsx`, `.pdf`, `.html`,
`.heic`, `.docx`— permanece local, aunque esté dentro de `docs/`, para no cargar al
historial datos personales ni binarios grandes. Si un binario debe viajar en la imagen de
producción, necesita una excepción explícita en `.gitignore` y una razón escrita ahí mismo.

## Material local fuera de `docs/`

Estas carpetas siguen en la raíz del repo porque son caché/evidencia de ejecución y están
ignoradas por git. No son documentación de referencia: si un hallazgo importa, se resume en
un `.md` de `docs/`.

| Ruta | Qué es |
|---|---|
| `audit/` | Capturas y evidencia de auditorías UI |
| `auditoria/` | Auditoría modular navegable (histórica) |
| `reports/` | Reportes PDF generados por la operación |
| `referencia/`, `dashboards-referencia/`, `referencia-resolver-onway/` | Material de referencia copiado |
| `Flota y mantención Chome/` | Archivo documental crudo de flota y mantención (~198 MB, datos de operación) |
| `strix_runs/`, `plataforma-portalchome-vulnerabilidades/` | Evidencia de escaneos de seguridad |
| `importar-miper/` | Planillas MIPER de entrada para importadores |
