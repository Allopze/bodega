# UIUX-192 — Ficha de OC eliminada: `<h1>` propio sin `PageHeader`, de modo que la TopBar queda sin título

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6564-6585._

---

#### UIUX-192 — Ficha de OC eliminada: `<h1>` propio sin `PageHeader`, de modo que la TopBar queda sin título

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md regla 2 («Do NOT add a visible `<h1>` outside `PageHeader`… Do NOT skip `PageHeader` — the TopBar will appear empty on desktop») · TB3 (sin salida clara)

**Rutas afectadas:** `/compras/[id]` (OC con `deletedAt`)

**Archivo y líneas:**
`app/(app)/compras/[id]/page.tsx:93-116` (rama «Orden eliminada»: `<p className="text-eyebrow">`, `<h1 className="mt-1 text-h1 …">{originalCode}</h1>` y un `Button` «Volver a Compras/Recepción»; no renderiza `PageHeader`).

**Evidencia:** [sólo estático] Con `PageHeader`, el shell publica título y miga en la TopBar (`components/layout/top-bar.tsx:222-250`); en esta rama la cabecera de escritorio queda vacía y el `<h1>` visible va en el cuerpo en un contenedor `form` de 896 px. El resto de la ficha (`:595-611`) sí usa `PageHeader`.

**Impacto concreto:** bajo; quien abre un enlace antiguo ve una pantalla distinta al resto de la plataforma (sin miga ni título arriba) y sin `breadcrumb` para volver.

**Corrección:** `PageHeader title={originalCode} description="Orden eliminada"` con `breadcrumb` y dejar sólo el aviso y el botón en el cuerpo.

**Novedad:** Nuevo

**Origen:** ADQ-30
