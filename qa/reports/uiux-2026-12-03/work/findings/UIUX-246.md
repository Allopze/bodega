# UIUX-246 — Descripciones de página que pasan de 100 caracteres y se cortan con «…» en el TopBar

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7868-7889._

---

#### UIUX-246 — Descripciones de página que pasan de 100 caracteres y se cortan con «…» en el TopBar

**Severidad:** Low

**Regla incumplida:** DESIGN.md TopBar («la descripción… conviene que no pase de ~90 caracteres», `line-clamp-2`)

**Rutas afectadas:** /prevencion/pdtp/[programId]/cierres (206 caracteres), /prevencion/constancias (140), /prevencion/epp-preventivo (140), /prevencion/permisos (111), /prevencion/pdtp/obligaciones (106)

**Archivo y líneas:**
app/(app)/prevencion/pdtp/[programId]/cierres/page.tsx:75 (`description="Cada cierre guarda una copia del programa tal como estaba al terminar el mes: el documento RE-36, los indicadores, los desvíos y el avance por objetivo. Esa copia no cambia aunque después cambien los datos."`); app/(app)/prevencion/constancias/constancias-workbench.tsx:58; app/(app)/prevencion/epp-preventivo/page.tsx:52; app/(app)/prevencion/permisos/page.tsx:65; app/(app)/prevencion/pdtp/obligaciones/pdtp-obligations-workbench.tsx:90

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__cierres.jpg: la descripción termina en «…Esa copia…» (la frase que explica la garantía del cierre queda cortada). Longitudes medidas sobre las cadenas del código.

**Impacto concreto:** la línea que responde «qué es esto» se trunca justo en lo importante; en móvil la descripción ocupa el bloque de cabecera completo.

**Corrección:** ≤ ~90 caracteres en la descripción y el resto en un `EmptyState`/texto de ayuda de la propia pantalla.

**Novedad:** Nuevo

**Origen:** PV1-30
