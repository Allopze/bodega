# ADR 0002 · Hitos de la preventiva: la pendiente se hace siempre

- **Estado:** aceptada (2026-11-30). Implementa el hallazgo UI-PAN-6 de `AUDITORIA_UI_MANTENCION_2026-11-28.md` con las decisiones del usuario del 2026-11-30 (1A, 2A, 3A, 4A, 5B, 6A y 7).
- **Plan:** `PLAN_HITOS_PREVENTIVA_2026-11-29.md`.
- **Reemplaza:** la forma de deducir qué intervalo toca de la regla 4 de `ESPECIFICACION.md` (el punto redondeado de la lectura).

## Contexto

La app y el Panel deducían qué hito se había hecho redondeando la lectura al múltiplo más cercano de la base de la pauta (`suggestInterval`). Se equivoca en las dos direcciones: una mantención hecha con más de medio intervalo de atraso (80.000 hecha a los 101.000) se contaba como la siguiente (120.000), la pendiente desaparecía y el Panel la mostraba «19.000 km antes» en verde; una adelantada más de medio intervalo bajaba un hito y volvía a tocar. Mientras el hito no se guarde, ningún cambio de fórmula lo arregla: recalcularlo desde la lectura de la anterior aplica el mismo redondeo.

## Decisión

1. **El hito es un dato guardado.** Tabla hija 1:1 `mant_record_milestones` (migración 0407), no columnas de `mant_records`: un registro firmado nunca se edita, y el backfill y la confirmación de jefatura escriben el hito después de la firma sin tocar el documento ni su PDF. La declarada anterior a la plataforma guarda el suyo en `mant_equipment_profiles.prior_preventive_milestone`.
2. **Una sola regla**, en `lib/mantencion/milestones.ts` (pura: la usan la app del mecánico, el PC, el servidor y el backfill). La cadena de un equipo se calcula sobre las preventivas vigentes de la unidad efectiva actual; `suggestInterval` pasa a `legacyPointForReading` y sólo la usan el ancla, los payloads antiguos y el estado marcado «por confirmar» (regla `no-restricted-syntax` de ESLint y una prueba arquitectónica).
3. **La pendiente se hace siempre; el mecánico no elige otro intervalo** (decisión 7). Sólo el ancla (primera preventiva sin anterior ni declarada) confirma cuál toca, con motivo (decisión 2A). Rehacer una mal hecha es anular y volver a registrar: el máximo se calcula sobre las vigentes.
4. **El salto lo decide quien tiene `mant:schedules:manage`** (decisión 3A, sin permiso nuevo ni cambios en `modules/*`), con motivo de 10+ caracteres, en una entrada de auditoría atómica con el registro. «Tocaba a los» del Panel sigue mostrando lo que tocaba, con la marca «Salto» (decisión 1A).
5. **Nada se adivina.** El backfill sólo escribe lo que los datos determinan; un servicio que no es el pendiente ni el siguiente, un salto que nadie decidió, una lectura a más de dos bases del hito (decisión 5B), una versión de pauta perdida o una declarada que no calza van a «por confirmar» con su código, y una duda jamás se propaga a los registros siguientes (`cadena_interrumpida`). Mientras un equipo tiene el hito de su última preventiva por confirmar, su estado sigue con la regla anterior, marcado (decisión 4A), y «Tocaba a los» dice «Por confirmar», nunca un número de la regla vieja.
6. **Un payload de la app anterior nunca se rechaza:** el trabajo ya se hizo. Sin `milestone` el servidor deriva el hito con la cadena; lo que no es el pendiente queda por confirmar y deja `MANT_MILESTONE_LEGACY_PAYLOAD` en el log (base del retiro del camino, siete días en cero).
7. **Catálogo de la app:** `CATALOG_FORMAT` 9 → 10 y `mant_record_milestones` entra a la huella, porque la próxima de cada equipo cambia sin que se toque ninguna fila de `mant_records`. `STEPS_VERSION` no cambia: no se agrega ni reordena ningún paso.

## Consecuencias

- Las cifras de Indicadores, el Panel, «Le toca mantención» y los estados de equipos **se mueven el día del deploy**, y hay equipos que quedan «vencida» en el acto (hecha la pendiente a los 125.000, el 120.000 ya pasó). El informe antes/después del ensayo (`npm run db:backfill-mant-milestones:dry-run -- --report ./hitos.xlsx`) es el insumo para avisar a jefatura.
- Producción migra con el servicio `migrate` de docker-compose: corre `backfill-mant-milestones.mjs --apply` después de la 0407, sin `db:sync-rbac` (no hay permisos nuevos) ni seed.
- Un registro con la preventiva anterior por confirmar entra como `por_confirmar('cadena_interrumpida')`: jefatura confirma el hito desde el registro («Confirmar hito», con `mant:schedules:manage`) o, si es la declarada, en «Editar plan de mantención»; la cadena se retoma con la misma función del backfill.
