# UIUX-183 — Migas de pan inconsistentes entre pantallas de administración

Severidad: Low · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6357-6378._

---

#### UIUX-183 — Migas de pan inconsistentes entre pantallas de administración

**Severidad:** Low

**Regla incumplida:** DESIGN.md «TopBar» (breadcrumb por `PageHeader.breadcrumb`); Checklist: terminology consistency

**Rutas afectadas:** /admin/suplencias (sin migas), /admin/contenedores/[id] («Inicio / Contenedores», sin «Administración»), /admin/flota-catalogos/estanques-combustible («Administración / Flota y catálogos / Estanques», sin «Inicio»), /admin/flota-catalogos/* (resto: «Catálogos de flota»)

**Archivo y líneas:**
app/(app)/admin/suplencias/suplencias-client.tsx:136-146 (sin `breadcrumb`); app/(app)/admin/contenedores/[id]/page.tsx:41-43; app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:38

**Evidencia:** [sólo estático] Las otras 40 pantallas de `/admin` usan «Inicio / Administración / <pantalla>» y «Catálogos de flota».

**Impacto concreto:** pérdida del camino de vuelta a `/admin` y dos nombres para el mismo catálogo («Flota y catálogos» / «Catálogos de flota»).

**Corrección:** helper `adminBreadcrumb(label, parent?)` en `components/ui/page-header` y usarlo en todas.

**Novedad:** Nuevo

**Origen:** ADM-34
