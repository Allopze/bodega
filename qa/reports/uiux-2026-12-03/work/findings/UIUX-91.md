# UIUX-91 — Revisión de Copec: lista truncada a 25 sin decirlo (hay 92 abiertas), sin agrupar y de a una con diálogo y motivo obligatorio

Severidad: Medium · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4041-4062._

---

#### UIUX-91 — Revisión de Copec: lista truncada a 25 sin decirlo (hay 92 abiertas), sin agrupar y de a una con diálogo y motivo obligatorio

**Severidad:** Medium

**Regla incumplida:** A4/A2 (lista sin contador ni paginación); Checklist: «loading/empty states… discoverability»; Prioridad: negocio (el barrido de Copec no avanza hasta decidir)

**Rutas afectadas:** `/combustibles/fuentes`

**Archivo y líneas:**
`lib/combustibles/copec-sync.ts:164` (`listOpenCopecRejections({ limit: 25 })`), `app/(app)/combustibles/fuentes/copec-period-review.tsx:96-122` (una tarjeta por fila, sin total, sin «ver más»), `:126-190` (dos `ConfirmDialog` con motivo obligatorio, uno por cada fila decidida)

**Evidencia:** [ejecución] base mock: `select count(*) from fuel_provider_rejections where status='open'` = 92; la captura `shots/admin-desktop/combustibles__fuentes.jpg` muestra ~25 tarjetas casi idénticas («La tarjeta TAE 1-242269-00258-9-8 no tiene estanque activo para Diésel» repetida 9 veces para una misma tarjeta) cada una con «Marcar revisada». Nada dice «25 de 92».

**Impacto concreto:** quien revisa no sabe que hay 67 filas más ni que 9 de las 25 son el mismo problema (una sola tarjeta sin estanque); decide una por una, cada vez con un motivo escrito, y la lista se rellena sola al cerrar.

**Corrección:** encabezar con el total («92 filas por revisar») y paginar; agrupar por causa y tarjeta/patente («Tarjeta 1-242269-00258-9-8 · 9 cargas · sin estanque activo») con una sola decisión y un solo motivo para el grupo; enlazar a la corrección real (asignar la tarjeta a un estanque).

**Novedad:** Nuevo

**Origen:** CMB1-09
