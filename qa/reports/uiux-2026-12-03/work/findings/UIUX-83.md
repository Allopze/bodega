# UIUX-83 — «Registrar movimiento» muestra el error crudo del navegador («Failed to fetch») y no ofrece reintentar al cargar los productos de la faena

Severidad: Medium · Área: Bodega, TI, Flota y Control operacional

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3851-3878._

---

#### UIUX-83 — «Registrar movimiento» muestra el error crudo del navegador («Failed to fetch») y no ofrece reintentar al cargar los productos de la faena

**Severidad:** Medium

**Regla incumplida:** punto 8 del encargo (mala conectividad; lenguaje claro); DESIGN.md «Estados de UI» (Error = causa + reintentar)

**Rutas afectadas:** `/bodega`

**Archivo y líneas:**
`app/(app)/bodega/movement-sheet.tsx:144-164,320-324`

**Evidencia:** [sólo estático]
```
.catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "No se pudieron cargar las opciones") })
…
{error && ( <p …><Warning size={14} aria-hidden /> {error}</p> )}
```
Sin red, `fetch` rechaza con `TypeError: Failed to fetch` y ese texto en inglés es lo que se pinta; no hay botón «Reintentar» (hay que volver atrás y elegir otra vez la tarea, o cerrar y reabrir la hoja). Hoy `err.message` también deja pasar el mensaje del servidor tal cual.

**Impacto concreto:** el bodeguero no entiende qué falló ni qué hacer; sin señal, abre y cierra la hoja repetidamente.

**Corrección:** mapear el rechazo de red a «Sin conexión: no se pudieron cargar los productos de {faena}. Revisa la señal e inténtalo de nuevo.» con un botón `Reintentar` (que repita el `fetch` sin cambiar de tarea); reutilizar el detector `isOfflineFailure` de `use-operation.ts`.

**Novedad:** Nuevo

**Origen:** OPE-04
