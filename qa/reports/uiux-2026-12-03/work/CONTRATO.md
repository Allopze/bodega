# Contrato de ejecución — correcciones de AUDITORIA_UI_UX_2026-12-03

Este archivo lo leen **todos** los subagentes antes de tocar código. No es opcional.

## 0. Regla de oro: propiedad de archivos

Varios agentes trabajan **en paralelo sobre el mismo árbol de trabajo**. Por eso:

- Sólo puedes modificar archivos que aparezcan en tu asignación (`Ownership`).
- Si un cambio necesita un archivo compartido que **no** te pertenece (p. ej. `app/globals.css`,
  `components/ui/data-table.tsx`, `lib/hooks/use-operation.ts`), **no lo edites**: deja una
  nota en tu reporte final bajo `## Cambios requeridos en capa compartida`, con archivo,
  línea, cambio exacto y por qué. El agente dueño de la capa compartida lo aplica.
- Nunca hagas `git checkout`, `git reset`, `git stash`, `git clean` ni `git add`/`commit`:
  borrarías el trabajo de otro agente.
- Nunca corras formateadores sobre todo el repo (`prettier --write .`, `eslint --fix .`).
  Sólo sobre tus archivos.

## 1. Antes de editar

1. Lee el hallazgo completo en `qa/reports/uiux-2026-12-03/work/findings/<ID>.md`.
2. **Verifica que el defecto siga vivo en HEAD.** Si ya está corregido, no toques nada y
   reporta `YA CORREGIDO` con la evidencia (línea que lo demuestra).
3. Lee el archivo citado y sus vecinos; busca el primitivo compartido antes de crear código
   nuevo (`components/ui/`, `lib/hooks/`, `lib/utils`).
4. Si el hallazgo depende de datos que el repo no tiene («verificar con datos», «sólo
   estático»), implementa igual la corrección de código si es inequívoca; si exige una
   decisión de producto o de datos, **no inventes**: reporta `REQUIERE DECISIÓN` con la
   pregunta concreta.

## 2. Reglas de implementación

- **Corrección mínima y correcta.** El alcance es el hallazgo, no el módulo. No refactorices
  de paso, no renombres, no reformatees líneas vecinas.
- **Cero comentarios nuevos** salvo que el hallazgo los pida (el contrato del repo los prohíbe).
- **Reutiliza primitivos**: `Field`, `Button`, `EmptyState`, `DataTable`, `ConfirmDialog`,
  `RowActions` (si existe), `useOperation`, `formatDate`/`formatDateTime`, `todayInChile`.
- **Español** en todo texto de usuario. Sin jerga interna, sin enums crudos.
- **No rompas la autorización**: ocultar en la UI no es autorización. Si el hallazgo es de
  permisos, el cambio va en el servidor (acción/servicio) y la UI sólo refleja.
- **Accesibilidad**: `role="alert"` para errores, `aria-describedby` para ayudas, ≥44 px de
  blanco táctil en móvil, foco visible, foco atrapado en modales.
- **Fechas**: `formatDate`/`formatDateTime` de `@/lib/utils`. Nunca `toLocaleDateString()`.
  El día de hoy sale de `todayInChile()`; prohibido `new Date().toISOString().slice(0,10)`
  y `getUTCFullYear()` para «hoy» (rompe la regla ESLint).
- **Exportaciones**: Excel, nunca CSV.
- **Faena de un equipo**: sólo cambia por `transferVehiclesTx`. Nunca escribas
  `fuel_vehicles.worksite_id` directamente.
- **Migraciones**: si el hallazgo exigiera cambio de esquema, **detente** y reporta
  `REQUIERE MIGRACIÓN`; no crees migraciones en esta tanda.

## 3. Después de editar — verificación obligatoria

**Obligatorio: prefija los tests con `NODE_ENV=test`.** Este shell arranca con
`NODE_ENV=production`, y en ese modo `react-dom` resuelve su build de producción y toda prueba
de componente falla con `React.act is not a function` (falso negativo, no es tu cambio).

Ejecuta, como mínimo, sobre lo que tocaste:

```
NODE_ENV=test npx vitest run <archivo-de-test-relacionado> --config vitest.non-pglite.config.ts
npm run typecheck
npm run lint
```

- Si agregas comportamiento corregible por test, **agrega o actualiza un test** que falle
  antes del cambio y pase después. Los tests de primitivos viven en `components/__tests__/`.
- Los scripts pasan por `scripts/run-resource-guard.sh`, que toma un lock por usuario: si
  otro agente lo tiene, tu comando **espera**. No lo esquives ni lo mates.
- Nunca dejes el árbol roto: si typecheck o lint fallan por tu cambio, arréglalo antes de
  terminar. Si fallan por algo ajeno, dilo explícitamente y cita el error.

## 4. Reporte final (obligatorio)

Devuelve exactamente este formato, en español, sin relleno:

```
## <ID o IDs>

Estado: CORREGIDO | YA CORREGIDO | REQUIERE DECISIÓN | REQUIERE MIGRACIÓN | PARCIAL

### Qué cambié
- <archivo:línea> — <qué y por qué, una línea>

### Verificación
- <comando> → <resultado real: verde / número de fallos / salida citada>

### Test agregado
- <ruta> — <qué asegura>  (o «no aplica: <razón>»)

### Cambios requeridos en capa compartida
- <archivo:línea> — <cambio exacto>  (o «ninguno»)

### Riesgo o hueco
- <lo que no pude verificar y por qué>  (o «ninguno»)
```

No declares `CORREGIDO` si no corriste la verificación. Un `PARCIAL` honesto vale más que un
verde inventado.
