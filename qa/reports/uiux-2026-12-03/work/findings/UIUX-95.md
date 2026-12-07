# UIUX-95 — PWA de terreno: el conductor (y el supervisor) de la carga anterior reaparecen como «Verificado» en la carga siguiente

Severidad: Medium · Área: Combustibles (ajustes, fuentes, TAE)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4133-4154._

---

#### UIUX-95 — PWA de terreno: el conductor (y el supervisor) de la carga anterior reaparecen como «Verificado» en la carga siguiente

**Severidad:** Medium

**Regla incumplida:** Prioridad: integridad de datos (atribución de la carga); interfaces de terreno (que el dato no se arrastre sin que la persona lo note)

**Rutas afectadas:** `/tae`

**Archivo y líneas:**
`components/combustibles/field-load/use-field-identity.ts:40-56` (`loadCached` lee `getTaeIdentity(scopeKey, role)` y `onMatched` guarda la última verificación), `lib/hooks/use-rut-identity.ts:47-53` (al montar, `loadMatched()` fija `matched`), `components/combustibles/field-load/payload.ts:36-40` (`driverWorkerId: driver.matched?.id`, `manualIdentity: !driver.matched || !supervisor.matched`), `components/combustibles/field-load/field-load-wizard.tsx:205-221` (`startOver` limpia el estado en memoria, no el caché de IndexedDB)

**Evidencia:** [sólo estático — el servidor de pruebas se cayó antes de ejecutar la reproducción] la clave del caché es `identity:<faena>:<punto>:<rol>`: cada vez que se abre la PWA (nueva carga) el paso «Personas» parte con el conductor y el supervisor de la última verificación hecha en ese teléfono, y la carga viaja con su `workerId` y **sin** la marca `manualIdentity`, es decir, sin el aviso de revisión que sí genera escribir el nombre a mano.

**Impacto concreto:** en un surtidor donde cada equipo trae un conductor distinto, un operador apurado toca «Siguiente» y la carga queda atribuida, como verificada, al conductor anterior; el supervisor de la revisión no ve ninguna alerta.

**Corrección:** restaurar del caché sólo cuando no hay red (que es lo que dice el comentario del hook: «reutilizable offline»), o mostrarlo como sugerencia («¿Es Juan Pérez? Sí / Cambiar») en vez de «Verificado»; no restaurar el conductor y sí, con confirmación, el supervisor del turno.

**Novedad:** Nuevo

**Origen:** CMB1-17
