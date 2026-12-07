# UIUX-145 — Los atajos de una sola tecla (`/` y `n`) no se pueden apagar y `n` sólo existe en la rama «lista vacía» de Solicitudes

Severidad: Low · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5415-5441._

---

#### UIUX-145 — Los atajos de una sola tecla (`/` y `n`) no se pueden apagar y `n` sólo existe en la rama «lista vacía» de Solicitudes

**Severidad:** Low

**Regla incumplida:** WCAG 2.2 2.1.4 Atajos de teclado de un carácter (A)

**Rutas afectadas:** todas (`/` en `TopBar`); `n`: `/solicitudes` y `/compras`

**Archivo y líneas:**
components/layout/top-bar.tsx:144-156 (`/` enfoca el filtro); components/ui/page-header.tsx:40-53 (`n` navega a `newShortcutHref`); app/(app)/solicitudes/page.tsx:203-204 (único `newShortcutHref`, dentro de `if (pageRequests.length === 0)`) frente a la cabecera de la lista con filas en :285-296 (sin `newShortcutHref`); app/(app)/compras/page.tsx:354

**Evidencia:** [sólo estático]
```
if (event.key !== "n" || event.metaKey || event.ctrlKey || event.altKey) return   // page-header.tsx:44
if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return            // no cubre button/combobox/[role=dialog]
```
Los dos listeners son de `window`, no se activan «sólo con foco en el componente» ni hay forma de desactivarlos o reasignarlos. La guarda sólo excluye `INPUT/TEXTAREA/SELECT`: con el foco en un `button` (p. ej. un `Select` de Radix, que es `button[role=combobox]`) o dentro de un diálogo, la tecla `n` sigue navegando (no se logró reproducir el choque con el typeahead de Radix en ejecución por la saturación del servidor).

**Impacto concreto:** quien usa dictado por voz o tiene un teclado accesible dispara navegación sin querer al decir/teclear «n» o «/»; además el atajo `n` de Solicitudes desaparece justo cuando hay solicitudes (el caso normal), por lo que el documento de la regla M-13 no se cumple.

**Corrección:** en `page-header.tsx`/`top-bar.tsx` exigir foco dentro de `main`/`body` y excluir `[role=dialog]`, `button`, `[role=combobox]` y `[contenteditable]`; ofrecer un interruptor «Atajos de teclado» en el menú de usuario (WCAG 2.1.4) y, en `solicitudes/page.tsx`, pasar `newShortcutHref` también en la cabecera de la lista con filas.

**Novedad:** Nuevo

**Origen:** PRI-17
