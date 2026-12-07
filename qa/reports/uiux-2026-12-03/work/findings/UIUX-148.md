# UIUX-148 — La campana de notificaciones muestra «Sin notificaciones» cuando la consulta falla y revierte en silencio «Marcar todas leídas»

Severidad: Low · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5497-5523._

---

#### UIUX-148 — La campana de notificaciones muestra «Sin notificaciones» cuando la consulta falla y revierte en silencio «Marcar todas leídas»

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Estados de UI (Error: «causa + reintentar»); interfaces de faena: mala conectividad (estados pendiente/error/reintento); Checklist: mutation success/error feedback

**Rutas afectadas:** todas las del shell `(app)` (la campana está en la `TopBar`)

**Archivo y líneas:**
components/layout/notification-bell.tsx:13 (`const { data, isLoading } = useNotifications()`, sin `isError`) y 139-143 (`isLoading ? "Cargando..." : "Sin notificaciones"`); lib/hooks/use-notifications.ts:25-29 (`throw new Error("Error al cargar notificaciones")`), 70-74 y 104-108 (`onError` sólo restaura el caché)

**Evidencia:** [sólo estático]
```
{!data || data.items.length === 0 ? ( ... <p>{isLoading ? "Cargando..." : "Sin notificaciones"}</p>
onError: (_err, _vars, context) => { if (context?.prev) queryClient.setQueryData([NOTIFICATIONS_KEY], context.prev) }   // sin toast
```
Con `/api/notifications` caído (`!res.ok` o sin red) `data` es `undefined` y el panel afirma que no hay notificaciones; «Marcar todas leídas» baja el contador a 0 de inmediato y, si la acción falla, lo devuelve sin ningún aviso.

**Impacto concreto:** en una faena con señal intermitente la persona lee «Sin notificaciones» en vez de «No se pudo cargar», y puede creer que marcó como leídas notificaciones que siguen pendientes (aprobaciones, avisos de recepción).

**Corrección:** en `notification-bell.tsx` leer `isError` y mostrar «No se pudieron cargar las notificaciones» con un botón «Reintentar» (`refetch`); en `use-notifications.ts` llamar a `toast.error` en los dos `onError`. El panel (desktop y móvil) comparte `NotificationPanel`, así que se arregla una vez.

**Novedad:** Nuevo

**Origen:** PRI-22
