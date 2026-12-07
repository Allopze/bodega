# UIUX-180 — Configuración del sistema: «Vista en OC» no cambia mientras se escribe y los placeholders parecen datos reales

Severidad: Low · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6288-6309._

---

#### UIUX-180 — Configuración del sistema: «Vista en OC» no cambia mientras se escribe y los placeholders parecen datos reales

**Severidad:** Low

**Regla incumplida:** Checklist: 5-second comprehension (un dato que no se corresponde con la acción); A4

**Rutas afectadas:** /admin/configuracion

**Archivo y líneas:**
app/(app)/admin/configuracion/config-form.tsx:185 (`<OcHeaderPreview profile={initialCompanyProfile} />`, los campos son no controlados desde 53), 232 («Vista en OC»), 85 (`placeholder="252086"`), 131 (`placeholder="Pedro Aguirre Cerda 1156 Block 4to, Concepción"`)

**Evidencia:** [ejecución] Captura `qa/reports/uiux-2026-12-03/ADM-configuracion-reset-tras-rechazo-desktop.png`: «N° de adherente» muestra «252086» en gris de placeholder (se confunde con un valor guardado) y la tarjeta «Vista en OC» refleja los datos guardados aunque se esté editando.

**Impacto concreto:** el administrador cree comprobar el encabezado de la OC al teclear y el cuadro no se mueve hasta guardar; un placeholder con un número de mutualidad creíble puede tomarse por el valor vigente.

**Corrección:** controlar los campos de la empresa y alimentar la vista previa con el borrador; placeholders genéricos («Ej: 123456»).

**Novedad:** Nuevo

**Origen:** ADM-28
