# UIUX-54 — `Combobox` (48 usos) dibuja su campo con el borde de hairline (1,25:1) y 32 px, distinto de `Input` y `Select`

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3149-3174._

---

#### UIUX-54 — `Combobox` (48 usos) dibuja su campo con el borde de hairline (1,25:1) y 32 px, distinto de `Input` y `Select`

**Severidad:** Medium

**Regla incumplida:** WCAG 2.2 1.4.11 Contraste no textual (borde de control ≥ 3:1); DESIGN.md § Input/Select («Borde `--color-border-control` (no `--color-border`, reservado a hairlines decorativas)»; alturas 34/36 px)

**Rutas afectadas:** todo formulario con `Combobox`: `/solicitudes/nueva` (editor de ítems), `/bodega/guias/*`, `/combustibles/pagos` y `pagos/nueva`, `/ti/tickets`, `/prevencion/documentacion`, `/prevencion/inspecciones/plantillas`… (48 usos en `grep -rn "<Combobox"`)

**Archivo y líneas:**
components/ui/combobox.tsx:143 (`border border-(--color-border)`, `sm:h-8`, `rounded-(--radius-sm)`)

**Evidencia:** [sólo estático; contraste calculado con los tokens de `globals.css`] `--color-border` oklch(0.925) sobre blanco = 1,25:1; `--color-border-control` = 3,37:1; `Input` = `sm:h-[34px]`, `SelectTrigger` = `sm:h-9`, `Combobox` = `sm:h-8`.
```
"h-11 sm:h-8 w-full rounded-(--radius-sm) border border-(--color-border) bg-(--color-surface) pl-7 pr-7 text-[1rem] sm:text-sm",
```
(el comentario de las líneas 141-142 dice «igual que Input/Select»: en móvil —44 px y 16 px— sí, desde `sm` no).

**Impacto concreto:** el selector de trabajador o equipo —el control más usado en los formularios de terreno— casi no se distingue del fondo blanco (el límite del campo no cumple 3:1) y desalinea la fila de controles (32 vs 34 vs 36 px).

**Corrección:** `combobox.tsx:143` → `border-(--color-border-control) hover:border-(--color-border-control-hover) sm:h-[34px] rounded-(--radius-md)` y comprobar el borde de error (`aria-invalid` del `Field` ya no se aplica: agregar `error` como `Input`).

**Novedad:** Nuevo

**Origen:** PRI-18
