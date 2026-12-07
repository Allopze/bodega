# UIUX-126 — CAPA: el buscador filtra sólo las 50 filas de la página y «vencida» se dice sólo con color

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4882-4903._

---

#### UIUX-126 — CAPA: el buscador filtra sólo las 50 filas de la página y «vencida» se dice sólo con color

**Severidad:** Medium

**Regla incumplida:** app/AGENTS.md «Search architecture» (listas con paginación de servidor: input propio + `disableInternalSearch`); WCAG 2.2 1.4.1 (uso del color); TB3 (la alerta dice qué hacer)

**Rutas afectadas:** /prevencion/capa

**Archivo y líneas:**
app/(app)/prevencion/capa/capa-list.tsx:70,87,97 (filtro local por `searchQuery`) y :237 (`overdue ? "font-semibold text-[var(--color-danger)]" : "tabular-nums"`); app/(app)/prevencion/capa/page.tsx:29-34,47-48 (`pageSize = 50`, `listCapaActionsPage`)

**Evidencia:** [ejecución] `/prevencion/capa` (mock): `table.rows = 50` con 155 CAPA en base (65 pendientes, 54 cerradas, 14 en curso…) → más de una página (50 por página); el input de la barra superior recorta sólo esas 50 filas. El plazo vencido difiere de uno vigente únicamente en color y peso, sin texto («Vencida hace N días») ni acción.

**Impacto concreto:** quien busca «CAPA-2026-0127» o una faena que cae en la página 2–4 ve «No hay acciones con estos filtros» y concluye que no existe; quien no distingue el rojo del gris (o imprime) no ve cuáles vencieron.

**Corrección:** agregar `/prevencion/capa` a `ROUTES_WITH_OWN_SEARCH` y un buscador propio rotulado que viaje por `?q=` al servicio (como `documentacion`), o paginar en cliente; mostrar «Vencida · 12 d» como texto + `Badge` y en móvil usar tarjeta.

**Novedad:** Nuevo

**Origen:** PV2-10
