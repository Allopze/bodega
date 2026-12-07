# UIUX-63 — `SectionCard`: la descripción no parte palabras y un nombre de archivo largo desborda la página 55 px (`/mantencion/registros/historicos/[id]`)

Severidad: Medium · Área: Medición de ejecución del agente principal

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3387-3408._

---

#### UIUX-63 — `SectionCard`: la descripción no parte palabras y un nombre de archivo largo desborda la página 55 px (`/mantencion/registros/historicos/[id]`)

**Severidad:** Medium

**Regla incumplida:** WCAG 1.4.10 Reflow (AA); AGENTS.md §3 (UI-visible: sin defectos en el recorrido del usuario)

**Rutas afectadas:** `/mantencion/registros/historicos/[id]` (todo detalle del Historial anterior: cada registro importado trae `sourceFile`)

**Archivo y líneas:**
`components/mantencion/jefatura/shared/section-card.tsx:25-27` (`<div className="min-w-0"><h2 …/>{description && <p className="mt-0.5 text-sub">{description}</p>}`, sin `break-words` ni `overflow-wrap`); `app/(app)/mantencion/registros/historicos/[id]/page.tsx:162` (`description={`Archivo «${row.sourceFile}»`}`)

**Evidencia:** [ejecución] sonda a 390×844 como administrador: `main.scrollWidth = 445` sobre `clientWidth = 390`; el `p.mt-0.5.text-sub` con «Archivo «CONSOLIDADO_CHOME_COMBUSTIBLE_MANTENCION_INSPECCION.xlsx»» mide `scrollWidth = 408` en `clientWidth = 316`: es una sola palabra de 63 caracteres con guiones bajos, sin puntos de corte. El rastreo lo midió como `wellOverflowX = 55`.

**Impacto concreto:** en el teléfono la ficha de un trabajo histórico se desplaza 55 px hacia un lado: el título y los botones de la cabecera quedan parcialmente fuera de la pantalla y el usuario cree que la página está rota. Ocurre en todas las fichas del historial importado, no sólo en ésta.

**Corrección:** en `SectionCard` aplicar `break-words [overflow-wrap:anywhere]` a la descripción (capa compartida: cierra el caso para cualquier folio o nombre largo que alguien ponga ahí) y mostrar «Origen» como un dato con etiqueta, no como una bajada de tarjeta.

**Novedad:** Nuevo

**Origen:** PRC-04
