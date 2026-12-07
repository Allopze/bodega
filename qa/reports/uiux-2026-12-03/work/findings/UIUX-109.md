# UIUX-109 — Una foto de respaldo que no carga se trata mal: sin respaldo en el detalle del registro (texto desbordado y visor roto) y como «Sin foto» en alerta en el Panel, contra la cifra de su propia tira

Severidad: Medium · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4479-4505._

---

#### UIUX-109 — Una foto de respaldo que no carga se trata mal: sin respaldo en el detalle del registro (texto desbordado y visor roto) y como «Sin foto» en alerta en el Panel, contra la cifra de su propia tira

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Estados de UI («Error: causa + reintentar») · Checklist: console errors, failed network requests · primitivo ya resuelto en el Panel (`work-photo.tsx`)

**Rutas afectadas:** `/mantencion/registros/[id]` (galería «Fotos de respaldo» y visor); `/mantencion/panel?pestana=correctivo` (columna «Respaldo»); el mismo `<img>` sin respaldo está en `matrix-photos.tsx:50` y `check-evidence.tsx:56` (Preventivo)

**Archivo y líneas:**
`components/mantencion/jefatura/registros/photo-gallery.tsx:36`; `components/mantencion/jefatura/registros/photo-lightbox.tsx:124`; el patrón con respaldo pero con el rótulo equivocado: `components/mantencion/panel/looker/work-photo.tsx:41-60,71,85` (usado por `corrective-table.tsx:31-40`)

**Evidencia:** [ejecución] `/mantencion/registros/mock-mant-rec-00020` (admin): dos `GET /api/mantencion/fotos/<id>` → 404 (consola: `Failed to load resource … 404` ×2). Captura: `qa/reports/uiux-2026-12-03/MAN-registro-detalle-desktop.png`: dentro de cada miniatura de 4:3 se pinta el `alt` completo («Filtros usados del equipo KCH-92; el sello dibujado en la foto trae la fecha, la hora, el equipo y la patente») cortado y encima de «Ampliar».
```
<img src={`/api/mantencion/fotos/${photo.id}`} alt={photo.alt} loading="lazy" className="aspect-[4/3] w-full object-cover" />   // photo-gallery.tsx:36 (sin onError)
onError={() => setFailed(true)} ... <span className="text-2xs ...">Sin foto</span>                                                 // work-photo.tsx:71 (el Panel sí lo resuelve)
```
Y en el Panel: `/mantencion/panel?pestana=correctivo` muestra «Sin foto» en naranja con ícono de aviso en las 6 OT del período (`MAN-panel-correctivo-tabla-desktop.png`) mientras la tira de arriba dice «Sin foto de respaldo 0 · 0 % de las OT y registros» (`loadCorrectiveStats`, `corrective-summary.ts:57-60`, cuenta sólo `photoId`/`photoUrl` nulos): las OT sí tienen foto, el archivo es el que no cargó, y `WorkPhoto` convierte el `onError` en «Sin foto».

**Impacto concreto:** la revisión de un registro (la tarea de «Marcar revisado») se apoya en esas dos fotos; si el archivo falta o el servidor tarda, quien revisa ve un cuadro con texto cortado en vez de «No se pudo cargar la foto», no sabe si es la foto o su conexión, y «Ampliar» abre una imagen rota sin salida. La base mock tiene las filas de fotos sin archivo, pero el mismo estado ocurre en producción ante un 5xx o un archivo faltante.

**Corrección:** extraer el estado de error de `WorkPhoto` a un `PhotoThumb` compartido (miniatura + `onError` → caja `bg-surface-2` con «No se pudo cargar la foto» —distinto de «Sin foto», que sólo debe decir la base— y botón «Reintentar» que cambia un `?v=`), y usarlo en `PhotoGallery`, `PhotoLightbox`, `matrix-photos`, `check-evidence` y `WorkPhoto`. Además acortar el `alt` de la galería (`registros/[id]/page.tsx:54`: «…; el sello dibujado en la foto trae la fecha, la hora, el código y la patente» en cada foto) a «Filtros usados · KCH-92»: la explicación del sello va una vez en el pie.

**Novedad:** Nuevo

**Origen:** MAN-17
