# UIUX-191 — Solicitudes: el atajo `n` y el CTA vacío no respetan el permiso, y «Columnas» aparece en móvil sin efecto sobre las tarjetas

Severidad: Low · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6541-6562._

---

#### UIUX-191 — Solicitudes: el atajo `n` y el CTA vacío no respetan el permiso, y «Columnas» aparece en móvil sin efecto sobre las tarjetas

**Severidad:** Low

**Regla incumplida:** TB3 («si la acción no corresponde al usuario, se muestra el estado sin botón») · app/AGENTS.md regla 5 · A6 (consistencia de controles)

**Rutas afectadas:** `/solicitudes` (y `/compras` para «Columnas»)

**Archivo y líneas:**
`app/(app)/solicitudes/page.tsx:204` (`newShortcutHref="/solicitudes/nueva"` sólo en la rama «lista vacía»; la rama con filas, `:285-296`, no lo pasa, así que `n` deja de funcionar en cuanto hay una solicitud) y `app/(app)/solicitudes/request-list.tsx:168-185` (el CTA «Nueva solicitud» del estado vacío no mira `requests:create`: `RequestList` no recibe `canCreate`, a diferencia de `SolicitudesActions`); `app/(app)/solicitudes/nueva/page.tsx:47-50` (quien no puede crear termina en `/forbidden`); `components/ui/data-table.tsx:300,340-346` (`enableColumnToggle` pinta «Columnas» también en móvil, donde `renderMobileCard` ignora las columnas visibles) usado en `request-list.tsx:157` y `compras/oc-list.tsx:70`.

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/ADQ-02-solicitudes-mobile.png` muestra «Columnas» sobre la lista de tarjetas (el menú sólo alterna columnas de una tabla que a 390 px no se dibuja). [sólo estático] el atajo y el CTA según el código citado.

**Impacto concreto:** quien sólo puede ver solicitudes (Compras, Aprobador) y filtra a cero resultados recibe un botón que lo manda a «acceso denegado»; el atajo `n` funciona en la lista vacía y no en la llena; en teléfono hay un control que no hace nada.

**Corrección:** `canCreate` a `RequestList` (CTA sólo con permiso y faena) y `newShortcutHref` también en la rama con filas y sólo si `can(session, "requests:create")`; en `DataTable`, ocultar «Columnas» bajo `md` cuando hay `renderMobileCard` (`max-md:hidden`).

**Novedad:** Nuevo

**Origen:** ADQ-28
