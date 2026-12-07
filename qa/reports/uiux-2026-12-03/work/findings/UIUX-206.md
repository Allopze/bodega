# UIUX-206 — «Descargar PDF» (guía de despacho y acta de TI) muestra «Error 500» o «Failed to fetch» entre paréntesis

Severidad: Low · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6886-6912._

---

#### UIUX-206 — «Descargar PDF» (guía de despacho y acta de TI) muestra «Error 500» o «Failed to fetch» entre paréntesis

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Estados de UI» (error = causa + reintentar, en lenguaje de usuario); punto 8 del encargo (lenguaje claro)

**Rutas afectadas:** `/bodega/guias/[id]/print`, `/ti/actas/[assignmentId]/print`

**Archivo y líneas:**
`app/(print)/bodega/guias/[id]/print/print-trigger.tsx:33,50`; `app/(print)/ti/actas/[assignmentId]/print/print-trigger.tsx:41,56`

**Evidencia:** [sólo estático]
```
throw new Error(`Error ${response.status}`)  …  setError(cause instanceof Error ? cause.message : "No se pudo generar el PDF")
… No se pudo generar el PDF ({error}). Intenta nuevamente.
```
Sin red el `fetch` lanza `TypeError: Failed to fetch` y la barra dice «No se pudo generar el PDF (Failed to fetch)».

**Impacto concreto:** quien imprime el acta de entrega o la guía en faena ve un texto técnico en inglés y ningún botón de reintento (debe volver a pulsar «Descargar PDF», que sí sigue activo).

**Corrección:** mapear a «Sin conexión: no se pudo generar el PDF. Revisa la señal y vuelve a intentarlo» / «El servidor no pudo generar el PDF (código 500)» y dejar el botón con rótulo «Reintentar»; compartir el detector `isOfflineFailure` de `use-operation.ts`.

**Novedad:** Nuevo

**Origen:** OPE-28
