# UIUX-142 — Colores literales (`oklch()`, hex) y peso 700 en íconos de archivo, mapa GPS y pantallas públicas

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5316-5354._

---

#### UIUX-142 — Colores literales (`oklch()`, hex) y peso 700 en íconos de archivo, mapa GPS y pantallas públicas

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Reglas de uso («Nunca hardcodear `oklch()` en componentes»); DESIGN.md §Gráficos («No hay hex»)

· DESIGN.md § Color («nunca hardcodear oklch()/slate-*») y § Tipografía (pesos 400–600; 700 sólo para la marca)

**Rutas afectadas:** `/prevencion/documentacion` (vista de lista, cuadrícula, papelera), `/flota/monitoreo`

Además (PV2-21): /ppa (módulo apagado), /reportar-incidente, /prevencion/documentacion, …/papelera, …/[id]

**Archivo y líneas:**
`lib/prevention/file-icon.ts:38-204` (30 literales; consumido por `components/prevention/document-tile.tsx:112`, `app/(app)/prevencion/documentacion/documentacion-view-table-row.tsx:60`, `app/(app)/prevencion/documentacion/papelera/papelera-view.tsx:166`); `app/(app)/flota/monitoreo/fleet-gps-map.tsx:27-30`, `:167`, `:173` (hex `#005c3f`, `#475569`, `#64748b`, `#ffffff`)

Además (PV2-21): app/(public)/ppa/layout.tsx:30-32 (`border-slate-200 bg-white text-slate-950 text-slate-600`); app/(public)/reportar-incidente/page.tsx:31 (`font-bold`); lib/prevention/file-icon.ts:38-100 (27 literales `color: "oklch(0.55 0.18 27)"` etc., usados en document-tile.tsx:57 y papelera-view.tsx:254 con `style={{ color: meta.color }}`)

**Evidencia:** [sólo estático]
```
file-icon.ts:38  return { Icon: FilePdf, label: "PDF", color: "oklch(0.55 0.18 27)" }
file-icon.ts:71  return { Icon: FileTs,  label: "TypeScript", color: "oklch(0.55 0.13 240)" }
fleet-gps-map.tsx:28  const POINT_OFF = "#475569"
```

Evidencia adicional (PV2-21): [código] `ppa/layout.tsx` es la pantalla «PPA Digital no disponible»; el h1 de /reportar-incidente mide `font-weight: 700` (ejecución en PV2-publico-reportar-mobile.png).

**Impacto concreto:** un arcoíris de íconos por tipo de archivo (incluidos TypeScript/CSS/JS que un documento de prevención nunca es) fuera de la paleta; los colores del mapa (MapLibre pide literales) no pasan por `lib/chart-palette.ts`.

También (PV2-21): bajo; son los únicos literales de color de Prevención y no se ven afectados por un cambio de tokens.

**Corrección:** `file-icon.ts` devuelve token (`var(--color-danger)`, `var(--color-info)`, `var(--color-text-muted)`…) con 4 familias (documento, hoja, imagen, otro); el mapa lee los tokens con `getComputedStyle` una vez al montar.

Variante (PV2-21): tokens `--color-*` (y `chart-*` para los íconos de tipo de archivo), `font-semibold`.

**Novedad:** Nuevo

**Origen:** SCN-11, PV2-21
