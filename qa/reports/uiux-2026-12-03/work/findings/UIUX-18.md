# UIUX-18 — `DataTable`: una columna `sortable` cuya `key` no es un campo de la fila ordena al azar y anuncia `aria-sort` falso (Roles, Productos, Trabajadores)

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1503-1552._

---

#### UIUX-18 — `DataTable`: una columna `sortable` cuya `key` no es un campo de la fila ordena al azar y anuncia `aria-sort` falso (Roles, Productos, Trabajadores)

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Accesibilidad (`aria-sort` en cabeceras ordenables); WCAG 2.2 4.1.2; Checklist: console errors

· Checklist «keyboard accessibility» / A6 (controles que hacen lo que dicen); WCAG 2.2 4.1.2; contrato propio de `components/ui/data-table.types.ts:6-15` (`sortValue`)

· Checklist: console errors; accesibilidad (`aria-sort`); A6

**Rutas afectadas:** `/admin/roles` («Alcance» `scope`, verificada en ejecución), `/admin/productos` («Referencia» `referencePrice`, «Activo» `isActive`), `/admin/trabajadores` («Nombre» `name`) — avisos de consola del rastreo (`crawl.ndjson`, admin escritorio); sólo se había recorrido `/admin/*` al cierre de esta auditoría, el patrón vale para las demás tablas (248 columnas `sortable: true` en el repo, 193 sin `sortValue` en la misma línea)

Además (SCN-35): `/admin/productos`, `/admin/roles`, `/admin/trabajadores`

Además (ADM-18): /admin/roles (Alcance), /admin/productos (Precio ref., Estado), /admin/trabajadores (Trabajador)

**Archivo y líneas:**
components/ui/data-table.tsx:163-176 (la advertencia sólo existe fuera de producción), 229-245 (orden por `row[sortKey]`), 398 y 401-417 (el botón y `aria-sort` se pintan igual); ejemplo: app/(app)/admin/roles/role-list.tsx:15

Además (SCN-35): `app/(app)/admin/productos/catalog-contract.ts:6-7` (`referencePrice`, `isActive`); `app/(app)/admin/roles/role-list.tsx:15` (`scope`, pero `RoleRow` sólo tiene `isGlobal`, `role-form.tsx:25-34`); `app/(app)/admin/trabajadores/catalog-contract.ts:2` (`name`) y `:6` (`isActive`)

Además (ADM-18): app/(app)/admin/roles/role-list.tsx:15 (`{ key: "scope", sortable: true }` —la fila trae `isGlobal`, no `scope`); app/(app)/admin/productos/catalog-contract.ts:6-7 (`referencePrice`, `isActive`); app/(app)/admin/trabajadores/catalog-contract.ts:2 (`name`)

**Evidencia:** [ejecución] `/admin/roles`, clic en «Ordenar por Alcance»: columna «Alcance» antes `Global,Faena,Faena,Faena,Global,Global,Global,Faena,Global,Faena,Faena,Global`; tras «ascendente» `Global,Faena,Faena,Faena,Global,Faena,Global,Faena,Faena,Global,Faena,Global` (no queda agrupada) con `th[aria-sort]="ascending"` y nombre «Ordenar por Alcance (ascendente)»; tras «descendente» vuelve exactamente al orden original con `aria-sort="descending"`. Consola: `[DataTable] "Roles": la columna ordenable "scope" no existe en la fila. Declara `sortValue` o usa como `key` el campo real: si no, el orden es arbitrario y `aria-sort` miente.` (y el equivalente para productos y trabajadores en `crawl.ndjson`).
```
col.sortable ? <button aria-label={`Ordenar por ${col.label}...`}>...  // se muestra aunque row[col.key] sea undefined
const cmp = av == null ? -1 : bv == null ? 1 : ...   // dos undefined: orden inestable
```

Evidencia adicional (SCN-35): [ejecución] Advertencias de `DataTable` (`components/ui/data-table.tsx:163-172`) en consola: `[DataTable] "Productos activos": la columna ordenable "referencePrice" no existe en la fila…` (repetida), `"isActive"`, `[DataTable] "Roles": … "scope"`, `[DataTable] "Trabajadores activos": … "name"`; el propio mensaje dice «el orden es arbitrario y `aria-sort` miente».

Evidencia adicional (ADM-18): [ejecución] Consola de `crawl.ndjson`: `[DataTable] "Roles": la columna ordenable "scope" no existe en la fila. Declara sortValue o usa como key el campo real: si no, el orden es arbitrario y aria-sort miente.`; lo mismo para `"Productos activos"` (`referencePrice`, `isActive`) y `"Trabajadores activos"` (`name`), 2 veces cada una.

**Impacto concreto:** la persona pulsa «Ordenar por Alcance» y las filas no se ordenan (o se reordenan sin criterio) mientras el lector anuncia «orden ascendente»; el aviso sólo lo ve quien tiene la consola abierta en desarrollo.

También (SCN-35): el administrador pulsa «Alcance» en Roles o «Precio ref.» en Productos y la lista no se ordena por ese criterio, mientras el lector de pantalla anuncia «orden ascendente»; el encabezado «Trabajador» ordena por un campo inexistente.

También (ADM-18): al ordenar «Trabajador» por nombre en la lista principal de personas o «Precio ref.» en productos, el resultado no sigue el criterio y el lector de pantalla anuncia un orden que no es el real.

**Corrección:** en `data-table.types.ts` tipar `ColumnDef` para que `sortable: true` exija `sortValue` salvo que `key` sea `keyof T`, y en `data-table.tsx` no pintar el botón de orden (ni `aria-sort`) cuando `!col.sortValue && !(col.key in rows[0])`; corregir las 4 columnas citadas (`sortValue: (r) => …`).

Variante (SCN-35): declarar `sortValue` en cada columna (`sortValue: (r) => r.isGlobal ? "Global" : "Faena"`, `r.fullName`, `r.referencePrice ?? -1`, `r.isActive ? 1 : 0`) o usar la clave real; que la advertencia de `DataTable` sea un error de prueba (`vitest` ya monta cada contrato) en vez de sólo `console.warn`.

Variante (ADM-18): declarar `sortValue` en cada columna o usar el campo real (`isGlobal`, `price`, `lastName`); test que monte cada `DataTable` de admin con filas de muestra y falle ante este `console.warn`.

**Novedad:** Nuevo

**Origen:** PRI-06, SCN-35, ADM-18
