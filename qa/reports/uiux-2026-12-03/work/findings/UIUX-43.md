# UIUX-43 — Acciones que escriben sin `recordAudit` (TB3)

Severidad: Medium · Área: Autorización visible

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2841-2869._

---

#### UIUX-43 — Acciones que escriben sin `recordAudit` (TB3)

**Severidad:** Medium

**Regla incumplida:** app/(app)/AGENTS.md TB3 («Toda acción que escribe lleva `recordAudit`»); AGENTS.md prioridad 1 (integridad de datos).

**Rutas afectadas:** `/combustibles/ajustes/puntos` (punto de carga TAE), `/prevencion/campanas`.

**Archivo y líneas:**
- `app/(app)/combustibles/tae/actions.ts:81-113` `createTaeLoadingPointAction` (`tx.insert(fuelTaeLoadingPoints)` en `:102`, sin auditoría; la hermana `setTaeLoadingPointStorageAction` sí audita en `:129`)
- `app/(app)/prevencion/campanas/actions.ts:93-117` → `lib/services/prevention-campaigns.ts:113-131` (`setCampaignPdtpActivities`, sin ninguna traza) y `:160-225` (`closeCampaign`: sólo `recordPdtpTriggerEventSafe`, evento del conector PDTP, no `audit_logs`)

**Evidencia:** [sólo estático]
```
// tae/actions.ts:102  (alta del punto, sin recordAudit en todo el bloque 81-113)
await tx.insert(fuelTaeLoadingPoints).values({ id: nanoid(), worksiteId: input.worksiteId, name, type: input.type, storageLocationId: input.storageLocationId || null })
// tae/actions.ts:129  (la reasignación del mismo registro sí audita)
await recordAudit({ ... entityType: "fuel_tae_loading_point", ... })
```

**Impacto concreto:** un punto de carga define dónde se generan los enlaces públicos TAE y de qué estanque se descuenta el saldo; no queda quién lo creó ni cuándo (sólo `created_at`). Cerrar una campaña o cambiar la actividad PDTP que acredita altera cumplimiento sin rastro en `audit_logs`.

**Corrección:** `recordAudit(..., tx)` dentro de la transacción en `createTaeLoadingPointAction`, y en `setCampaignPdtpActivities`/`closeCampaign` (en el servicio, con `before/after`).

**Novedad:** Nuevo.

**Origen:** AUT-08
