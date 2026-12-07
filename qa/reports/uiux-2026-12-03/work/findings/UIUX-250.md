# UIUX-250 — Esqueletos de carga con otro título (hasta «Evaluaciones SST») y migas incoherentes en Prevención

Severidad: Low · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7960-7982._

---

#### UIUX-250 — Esqueletos de carga con otro título (hasta «Evaluaciones SST») y migas incoherentes en Prevención

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 2 (PageHeader/breadcrumb) y DESIGN.md § TopBar; Checklist «loading feedback»

**Rutas afectadas:** /prevencion, /prevencion/coordinacion (+ [id]), /prevencion/faenas (+ [worksiteId]), /prevencion/privacidad, /prevencion/cgrd/mapa (sin `loading.tsx` propio), /prevencion/documentacion, /prevencion/emergencias, /prevencion/indicadores-material-ambiental, /prevencion/privacidad/auditoria, /prevencion/documentacion/regularizacion (título del esqueleto distinto del de la página); migas: /prevencion/capa, /prevencion/incidentes, /prevencion/higiene, /prevencion/cphs, /prevencion/faenas, /prevencion/privacidad/solicitudes/[id]

**Archivo y líneas:**
app/(app)/prevencion/documentacion/loading.tsx:5-13 (y [id]/loading.tsx, papelera/loading.tsx: sin `PageContainer`); app/(app)/prevencion/loading.tsx:9 (`title="Evaluaciones SST"` mientras la página es «Inicio de prevención», prevention-home.tsx:112); breadcrumb «Prevención» sin enlace en capa/page.tsx:63, incidentes/page.tsx:81, higiene/page.tsx:81, cphs/page.tsx:98, faenas/page.tsx:30 pero con `href: "/prevencion"` en cgrd/cgrd-workbench.tsx:153, coordinacion/page.tsx:46, requisitos-legales/page.tsx:24, indicadores y privacidad; app/(app)/prevencion/privacidad/solicitudes/[id]/page.tsx:37 (`Datos personales` → `/prevencion/privacidad/auditoria`, mientras privacidad/solicitudes/page.tsx lo manda a `/prevencion/privacidad`) y :39 (último crumb = id crudo `dev-privacy-request-00001`)

**Evidencia:** [ejecución + código] Al visitar `/prevencion/cphs` con el servidor ocupado, el `h1` capturado fue «Evaluaciones SST» (el esqueleto del padre), no «CPHS y gobernanza». Rutas sin `loading.tsx` propio: cgrd/mapa, coordinacion, coordinacion/[id], faenas, faenas/[worksiteId], privacidad (+ programa y certificacion de CPHS, que heredan «Comité paritario»); esas heredan `app/(app)/prevencion/loading.tsx:9` («Evaluaciones SST», migas Inicio › Evaluaciones SST). Otros esqueletos difieren de la página: documentacion/loading.tsx «Documentación» vs «Registro documental», emergencias «Planes de emergencia» vs «Emergencias y simulacros», indicadores-material-ambiental «Indicadores material y ambiental» vs «Daño material y ambiental», privacidad/auditoria «Auditoría sensible de prevención» vs «Auditoría de accesos sensibles».
[ejecución] Además, `documentacion/loading.tsx`, `documentacion/[id]/loading.tsx` y `documentacion/papelera/loading.tsx` no envuelven el esqueleto en `PageContainer`: a 390 px el título «Documentación» y las filas del esqueleto nacen pegados al borde izquierdo (x = 0) mientras que el esqueleto de CPHS sí tiene 16 px de margen (`qa/reports/uiux-2026-12-03/PV2-documentacion-mobile.png` frente a `PV2-cphs-mobile.png`), de modo que la página salta al cargar.

**Impacto concreto:** al abrir `/prevencion` el título parpadea «Evaluaciones SST» → «Inicio de prevención»; el crumb «Prevención» es un enlace en unas pantallas y texto muerto en otras, y en el detalle de una solicitud la miga «Datos personales» lleva a otra pantalla.

**Corrección:** `loading.tsx` propio en las rutas que faltan y con el mismo título que la página (idealmente exportando una constante de título compartida entre `page.tsx` y `loading.tsx`); un helper de migas de módulo (`preventionCrumbs(...)`) que siempre enlace `/prevencion`.

**Novedad:** Nuevo

**Origen:** PV2-22
