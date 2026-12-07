# UIUX-245 — Plantillas PDTP: la descripción expone un hash SHA-256 completo, el nombre de un .xlsx y jerga («planificación P»)

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7845-7866._

---

#### UIUX-245 — Plantillas PDTP: la descripción expone un hash SHA-256 completo, el nombre de un .xlsx y jerga («planificación P»)

**Severidad:** Low

**Regla incumplida:** A4 («qué significa… sin jerga de modelo de datos»), DESIGN.md (lenguaje de usuario)

**Rutas afectadas:** /prevencion/pdtp/plantillas

**Archivo y líneas:**
app/(app)/prevencion/pdtp/plantillas/page.tsx (tarjeta «Base preventiva 2026»; descripción de la plantilla viene de la fila de catálogo)

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__plantillas.jpg: «Revisión inmutable normalizada desde PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx. SHA-256: 8ad52fe16ba12a1514d6af2bb6601bb44627f4020bb95907b93e6a162ad46fd2. Contiene solo planificación P y cero ejecuciones.»; la fila «Versión 1» repite «Huella 978c50295758…» en mono; debajo «0 programas fijados a esta versión» aunque existe el programa 2026 (en borrador) y la cabecera ofrece «Crear programa».

**Impacto concreto:** el texto no dice qué es la plantilla ni qué hacer con ella; el hash completo y el nombre de archivo son ruido para un prevencionista.

**Corrección:** título/descripción en lenguaje de usuario («Base oficial 2026, publicada el 30-07-2026, 87 actividades»); el hash en un `title`/detalle «Ver huella».

**Novedad:** Nuevo

**Origen:** PV1-29
