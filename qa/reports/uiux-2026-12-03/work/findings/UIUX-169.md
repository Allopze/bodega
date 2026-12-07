# UIUX-169 — Paleta Tailwind por defecto, `bg-white` y variantes `dark:` en pantallas de la app

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6028-6049._

---

#### UIUX-169 — Paleta Tailwind por defecto, `bg-white` y variantes `dark:` en pantallas de la app

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Navegación («Sin paleta `slate-*` ni colores literales»); regla 8 de app/AGENTS.md; DESIGN.md §Dirección visual («no hay dark mode»)

**Rutas afectadas:** `/admin/inventario-faena`, `/admin/inventario-faena/[id]`, `/admin/contenedores/[id]`, `/modulo-inactivo`, `/combustibles` (diálogo de importación), rutas públicas `/tae` y `/ppa` (pantalla «no disponible»)

**Archivo y líneas:**
`app/(app)/admin/inventario-faena/inventory-list.tsx:96` (incluye `hover:border-slate-300`), `:177`, `:196`; `app/(app)/admin/inventario-faena/[id]/page.tsx:140`, `:193`, `:241`; `app/(app)/admin/contenedores/[id]/page.tsx:48`, `:80`; `app/(app)/modulo-inactivo/page.tsx:18`; `app/(app)/combustibles/import-fuel-modal-upload.tsx:68` (`bg-blue-50 text-blue-800 dark:bg-blue-900/20 dark:text-blue-300`); `app/(public)/tae/layout.tsx:18-20`; `app/(public)/ppa/layout.tsx:30-32`

**Evidencia:** [sólo estático] 20 clases de paleta por defecto (`rg '\b(bg|text|border)-(slate|gray|red|amber|blue|emerald|rose…)-\d{2,3}\b'`); `border-slate-200/70 bg-white shadow-xs` aparece en 9 superficies de `(app)`. Origen: `app/AGENTS.md:132` prescribe literalmente «`bg-[#f8fafc]` … `bg-white border border-slate-200/70 rounded-2xl p-6 shadow-xs`», contradiciendo a DESIGN.md y a `components/__tests__/ui-primitives-no-literal-colors.test.ts`.

**Impacto concreto:** esas pantallas no siguen el borde/superficie del resto (`--color-border`, `--color-surface`) y las clases `dark:` no hacen nada (no hay dark mode); la guía interna manda copiar el literal.

**Corrección:** reemplazar por `<Card>` (o `border-[var(--color-border)] bg-[var(--color-surface)]`), quitar las variantes `dark:`, y corregir la frase de `app/AGENTS.md:132` para que cite `Card`/tokens (si no, el próximo agente la repite).

**Novedad:** Nuevo

**Origen:** SCN-10
