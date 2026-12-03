# Plan: actualizar las pautas preventivas de producción a la planilla consolidada

**Fecha:** 2026-12-03.
**Estado:** fase 1, a la espera de la aprobación de Alejandro. Nada se escribió en producción.

## Fuente

- **Archivo:** `Pautas de mantención consolidadas.xlsx`, en la raíz del checkout. No va a git: lo excluye la regla `/*.xlsx` de `.gitignore:189`.
- **SHA-256:** `41da7a5a34b674cd77c87abc03558b1b0e4d823004afaae5d29258558e017e6b`.
- **Hojas leídas:** `Resumen`, `Advertencias` (26 filas, leídas enteras), `Ítems de pauta` (775 filas), `Flota` (154 filas) y `Especificación camiones` (81 filas).
- **Totales de control:** coinciden con los del encargo (12 pautas, 155 asignaciones, 676 ítems de mantención, 99 de lubricación, 775 en total).

## Resumen

1. **El contenido de producción ya es el de la planilla, salvo los cambios esperados 1 y 2.**
   - Producción se cargó el 2026-12-03 desde las mismas cuatro matrices, en versión 1, y no se ha editado.
   - Comparé ítem por ítem por pauta, número en la matriz y matriz de origen. No hay diferencias de texto, nivel ni condición fuera de los cambios esperados.
   - La especificación por marca coincide: 104 notas en los dos lados.
2. **La granularidad no calza (regla 9).**
   - **Producción tiene 10 pautas y la planilla, 12.**
     - Ampliroll, Batea y Carro de arrastre no son pautas propias: sus puntos van dentro de la pauta de camiones y tractos, condicionados por característica.
     - Grúa pluma va combinada con el camión en una sola pauta.
     - Esto responde a decisiones del 2026-12-02: los remolques van en la preventiva del tracto y cada equipo tiene una sola pauta.
   - **No es un error de la carga: es una diferencia de modelo.** La sección 5 la explica y propone opciones.
3. **El historial no se ve afectado.**
   - Producción tiene 0 registros de mantención y 1 OT, anulada.
   - Los registros guardan una copia del ítem, no una referencia.
   - Las pautas versionan con una foto inmutable.

## Fase 0: reconocimiento

### Modelo (código)

- **Pauta** (`db/schema/mantencion-schedules.ts`):
  - `mant_schedules`: tiene `version` y `cyclic`.
  - `mant_schedule_intervals`, `l.41`.
  - `mant_schedule_groups`.
  - `mant_schedule_items`, `l.75`: `item_key` estable, `detail` en `l.86`, `requires` en `l.91` (condición «cualquiera de estas características»), `is_active` en `l.93`.
  - `mant_schedule_item_intervals`: celda ítem × hito.
  - `mant_schedule_brand_rules`: con `note`.
  - `mant_schedule_versions`, `l.140`: foto inmutable por versión, en `snapshot`, `l.143`.
- **Asignación:** `mant_equipment_profiles.schedule_id` (`db/schema/mantencion-catalogs.ts:107`) es una sola pauta por equipo. Las características van en `features` (`l.136`).
- **Registro e historial (copia, no referencia):**
  - `mant_records.schedule_version` (`db/schema/mantencion-records.ts:77`) y `checklist_features` (`l.87`).
  - `mant_record_items` (`l.136`) copia el nombre (`item_name`, `l.141`) y el detalle (`item_detail`, `l.147`).
  - El servidor valida cada registro contra la versión de la pauta con que se armó.
- **Desactivación:** existe. `setScheduleItemActive` (`lib/services/mantencion/schedule-editor.ts:224`), «Quitar = inactivar (regla 15)», deja el ítem en borrador. `publishSchedule` (`l.75`) publica la versión nueva.
- **Checklist:** `checklistFor` (`lib/mantencion/schedule.ts:78`) filtra por hito, marca y características (`l.97`).
- **Calendario:**
  - `serviceOfPoint` (`lib/mantencion/schedule.ts:23`) da la posición cíclica sobre el mayor intervalo.
  - El hito de cada preventiva queda guardado en `mant_record_milestones` y `prior_preventive_milestone`.
  - Las fotos de filtros y sticker son obligatorias (`lib/services/mantencion/records-create-validate.ts:134-141`).
- **Auditoría:** `recordAudit` (`lib/audit.ts:71`). Cada edición de pauta deja fila en `audit_log` e historia del equipo (`mant_equipment_history`).
- **Mecanismo de la carga original:**
  - Servicio: `lib/services/mantencion/matrices-2026/apply.ts`, con `applyMatrices` en `l.938` y `createMatrixPauta` en `l.751`.
  - Script: `scripts/apply-matrices-pautas-2026-12.ts`. Simula por defecto, es idempotente, exige `--force` si ya se aplicó y deja un resumen `mant_schedule_matrices` en la auditoría.
  - En producción se corrió como bundle CJS por stdin en el servicio `seed-mantencion` de docker-compose.
- **Remolques fuera de Mantención:** los tipos Batea y Carro no tienen medidor, y `listIncorporationCandidates` los descarta (`lib/services/mantencion/fleet-incorporation.ts:96-97`).

### Estado de producción (consultas de solo lectura del 2026-12-03, `BEGIN READ ONLY … ROLLBACK`)

- **Pautas:** 10 vivas, todas en versión 1, actualizadas el 2026-12-03 16:52 UTC.
  | Pauta                      | Equipos |
  | -------------------------- | ------- |
  | Camiones y tractos (horas) | 47      |
  | Camiones y tractos (km)    | 20      |
  | Camión pluma              | 3       |
  | Cargador                   | 18      |
  | Excavadora                 | 11      |
  | Bulldozer                  | 9       |
  | Retroexcavadora            | 5       |
  | Minicargador               | 3       |
  | Tractor agrícola          | 3       |
  | Grúa horquilla            | 8       |
- **Registros:** `mant_records` tiene 0 filas.
- **OTs:** `mant_work_orders` tiene 1, anulada, con 2 ítems. No hay OTs abiertas.

## 1. Estado actual contra objetivo, por pauta

Clave de emparejamiento: el código del punto de producción, `item_key`, se forma con un prefijo por matriz y el `N° en matriz` como texto. Por ejemplo `cam-1.10` ≠ `cam-1.1`, `amp-3.3`, `rem-1.3b` (batea) o `rem-1.3c` (carro). No hubo emparejamientos aproximados.

| Pauta objetivo                                     | Dónde está en producción                                                                            | Crear | Modificar                | Desactivar                | Sin cambio                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----- | ------------------------ | ------------------------- | ------------------------------------------- |
| Camión / tracto (81)                              | Ítems `cam-*` de camiones y tractos (horas) y (km)                                                  | 0     | 5 por pauta (condición) | 2 por pauta (15.3 y 15.6) | 76 por pauta                                |
| Camión / tracto, dentro de la pauta de pluma      | `cam-*` de camión pluma (horas)                                                                     | 0     | 4 (condición)           | 2 (15.3 y 15.6)           | el resto                                    |
| Ampliroll (30 + 9)                                 | Grupos «Equipo ampliroll» (`amp-*`) y su lubricación (`alub-*`) en camiones y tractos           | 0     | 0                        | 0                         | 30 de mantención y 2 de lubricación L2/L3 |
| Batea (49 + 15) y Carro de arrastre (39 + 15)      | Grupos «Remolque arrastrado» (`rem-*`) y «Lubricación de remolques» (`rlub-*`)                | 0     | 0                        | 0                         | Toda la mantención y la lubricación L2/L3 |
| Grúa horquilla, Grúa pluma y las 6 de maquinaria | Pautas por tipo (`grh`, `grp`, `crg`, `exc`, `bul`, `rtx`, `mic`, `tra`, más `lub`) | 0     | 0                        | 0                         | Toda la mantención y la lubricación L2/L3 |

Las 74 filas de lubricación L0 y L1 de la planilla no existen en producción. Es una brecha de modelo: ver la sección 5.

**Modificaciones de condición (cambio esperado 2).** Hoy `requires` vale `[ampliroll, pluma, aljibe, recolector]`; queda en `[aljibe, recolector]`. El detalle pasa a «Solo aljibe / recolector (ampliroll y pluma: en su propia pauta)».

| Pauta                      | Puntos                                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| Camiones y tractos (horas) | 6.5, 15.1, 15.2, 15.4, 15.5                                                                          |
| Camiones y tractos (km)    | 6.5, 15.1, 15.2, 15.4, 15.5                                                                          |
| Camión pluma (horas)      | 6.5, 15.2, 15.4, 15.5 (el 15.1 ya se había quitado en la carga por estar duplicado con `grp-6.1`) |

**Desactivaciones (cambio esperado 1):** `cam-15.3` y `cam-15.6` en las 3 pautas que llevan puntos de camión: horas, km y pluma. En la de pluma, los puntos `grp-8.x` y `grp-9.x` ya cubren el 15.6.

## 2. Asignaciones

- **Camión / tracto (51 filas):**
  - Coinciden la pauta y la unidad, salvo KA-127, KA-135 y KA-137. La planilla los pone en `HORAS`; producción los tiene en km.
  - Es una corrección hecha a propósito el 2026-12-02 (diferencia no esperada N1).
- **Ampliroll (37 filas):** en producción no es una pauta sino la característica `ampliroll` en la ficha del camión. Estado actual:
  - **Los 8 confirmados** (KA-91, KA-108, KA-125, KA-138, KA-63, KA-120, KA-119, KA-121) la tienen.
  - **De los 29 «Si tiene ampliroll», 21 la tienen:** KA-81, KA-111, KA-112, KA-115, KA-128, KA-139, KA-79, KA-82, KA-123, KA-140, KA-141, KA-142, KA-143, KA-80, KA-75, KA-110, KA-124, KA-136, KA-86, KA-107, KA-122.
    - Se marcó el 2026-12-02 con la evidencia de los formularios de mantención e inspección del repositorio: trabajos al «equipo ampliroll» y la sección «Sistema ampliroll». Siete de ellos (KA-111, 115, 79, 82, 81, 128 y 139) eran «muy probables» y se incluyeron por decisión de Alejandro.
  - **No la tienen 8:** KA-114, KA-62, KA-137, KA-135, KA-106, KA-54, KA-146, KA-127.
  - **Fuera de la planilla:** producción también marca ampliroll en KA-13 y KA-145, que la planilla no lista como ampliroll.
  - **Cambio esperado 3:** se quitaría la característica a esos 21 (diferencia no esperada N2, porque contradice una decisión registrada).
- **Batea (9) y Carro de arrastre (11):** no tienen ficha de Mantención (ver sección 5).
  - Existen en la flota todos menos KRR-005. KRR-006, KRR-008 y KRR-009 están en la flota como KRR-06, KRR-08 y KRR-09.
  - Sus puntos llegan al tracto o camión que los arrastra mediante las características de remolque.
- **Grúas y maquinaria:** coinciden.
  - H-16 está dada de baja y sin pauta desde el 2026-12-03, a pedido de Alejandro.
  - No existen en producción **H-10** ni **CR-20**. No se crean (regla 8).
- **Equipos con pauta en producción que no están en la planilla:** son 35, por ejemplo CPSG-30, KA-109, KA-13, KA-134, KA-144, KA-145, KCH-119, KCH-126, KCH-129, KCH-131, CR-50, RR-03 a RR-05 y TO-23/26/27/33.
  - Recibieron la pauta de su tipo por la decisión 4 del 2026-12-02.
  - La planilla no dice nada de ellos, así que no se tocan.

## 3. Clasificación

**Esperadas.** Se aplican con la aprobación de este plan.

- **E1:** desactivar `cam-15.3` y `cam-15.6` en las 3 pautas con puntos de camión (6 ítems).
- **E2:** condición «Solo aljibe / recolector» en 6.5, 15.1, 15.2, 15.4 y 15.5. Son 14 ítems en total: 5 + 5 + 4.
- **E3:** ampliroll solo en los 8 confirmados. Queda supeditado a la decisión N2.

**No esperadas.** Cada una necesita decisión.

| #  | Diferencia                                                                                                                                     | Opciones                                                                                                 | Recomendación                                                                                                                          |
| -- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| N1 | KA-127, KA-135 y KA-137: la planilla dice HORAS y producción km                                                                               | (a) dejar km; (b) pasar a horas                                                                          | (a). Todas sus lecturas son km, la matriz la había «asumido» y se decidió así el 02-12                                             |
| N2 | Ampliroll en 21 de los 29 «por confirmar», más KA-13 y KA-145                                                                               | (a) mantener los 23; (b) quitarlos y dejar solo los 8 (E3 literal)                                       | (a). Hay evidencia en los formularios y fue decisión del 02-12; quitarlo oculta los puntos del ampliroll en camiones que sí lo tienen |
| N3 | Granularidad: 10 pautas contra 12                                                                                                              | Sección 5                                                                                               | Mantener 10                                                                                                                             |
| N4 | Lubricación L0 y L1: 74 ítems de la planilla no cargados                                                                                     | Sección 5                                                                                               | No cargar por ahora                                                                                                                     |
| N5 | H-4 y H-17 sin combustible marcado: hoy no ven los puntos de GAS ni de DIESEL. La planilla pide mostrar ambos mientras esté «por confirmar» | (a) marcar `gas` y `diesel` en ambas hasta que jefatura confirme (dato, sin código); (b) dejar así | (a)                                                                                                                                     |

## 4. Impacto

- **OTs abiertas:** ninguna. La única OT está anulada y no se toca.
- **Historial:**
  - No hay registros firmados.
  - Aunque los hubiera, conservan su copia del ítem (`item_name` e `item_detail`) y su `schedule_version`.
  - Los cambios entran como versión 2 de cada pauta afectada (camiones horas, camiones km y pluma). La versión 1 queda intacta en `mant_schedule_versions`.
- **Calendario:**
  - No cambian intervalos, ciclos ni niveles: ni el 300/600/900/1.200 ni el 40/80/120/160 mil.
  - Desactivar ítems y condicionar puntos no mueve ningún hito, porque los hitos dependen de los intervalos de la pauta y no de sus ítems.
  - No se recalcula ninguna lectura ni próxima mantención.
- **App del mecánico:** recibe la versión nueva en el próximo sync. Un borrador abierto con la versión 1 se valida contra la versión 1.

## 5. Brechas de modelo

| Brecha                                                              | Situación                                                                                                                                                                | Propuesta mínima                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 12 pautas en vez de 10, y doble pauta (camión + ampliroll o pluma) | Una pauta por equipo (`schedule_id`). Ampliroll y remolques van como grupos condicionados dentro de camiones y tractos, y pluma combinada con camión                   | **Mantener.** El checklist que ve cada equipo es el mismo que daría la doble pauta: los puntos del camión más los de su equipo, por característica. Pasar a doble pauta exige una tabla de asignaciones múltiples y cambios en el estado, los hitos, la app, el Panel y la validación. Es un proyecto aparte |
| Batea y carro como equipos con unidad heredada                      | Fuera de Mantención (sin medidor), por la decisión del 02-12                                                                                                            | **Mantener.** Sus puntos se hacen en la preventiva del tracto o camión que los arrastra                                                                                                                                                                                                                           |
| Lubricación L0 y L1 (cada 10 h, 50 h, semanal)                     | Una pauta se programa por lectura con hitos múltiplos de la base (300 h o 40.000 km); no hay intervalos menores ni por calendario. L2 y L3 ya están cargados como A y C | **No cargar.** Siguen en la hoja impresa «Check Lubricación». Si se quieren en la plataforma, requieren una rutina de lubricación aparte (proyecto propio)                                                                                                                                                     |
| Condición aljibe/recolector                                        | Ya representable: aljibe y recolector son características y `requires` acepta cualquier combinación                                                                   | Sin cambio de modelo                                                                                                                                                                                                                                                                                                     |
| Aplicabilidad (columna G)                                           | Ver la tabla siguiente                                                                                                                                                    | Sin cambio de modelo                                                                                                                                                                                                                                                                                                     |
| Nivel S                                                             | Se carga como A, con el detalle «Revisar nivel; cambiar según…»                                                                                                       | Sin cambio                                                                                                                                                                                                                                                                                                               |
| Especificación por marca                                           | Cargada: 104 notas iguales a la planilla                                                                                                                                  | Sin cambio                                                                                                                                                                                                                                                                                                               |

**Clasificación de los valores de la columna G (Aplica)** y cómo los representa producción:

| Clase                              | Valores                                                                                                                                                                                                                             | En producción                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Siempre aplica                     | `Sí` y los textos de detalle: `Chasis y contrapeso`, `S·O·S`, `Laboratorio`, `Subchasis y bastidor del equipo`, `Tolva: piso y paredes`, `ISO VG 46 (o según fabricante)`, `Según fabricante del equipo`, etc. | Sin condición; el texto queda como `detail`                    |
| Según configuración del equipo   | `Si equipa`, `Si tiene cabina`, `Si tiene compuertas`, `Si tiene barandas o compuertas`, `Si arrastra carro`, `Desplazador: si equipa`, `Luz peatonal: si equipa`, `Radiocontrol: si equipa`                        | Sin condición, con el texto como detalle; el mecánico marca N/A |
| Por palabra en la descripción     | `Solo GAS/DIESEL/SEMIRREMOLQUE/ACOPLADO/VOLTEO/CONTENEDOR/FORESTAL/RUEDAS/ORUGAS`, y `Solo PALABRA · detalle`                                                                                                                  | `requires` con la característica; el resto queda como detalle  |
| Por equipamiento o tipo de camión | `Solo aljibe / recolector (…)`, `Solo tracto`                                                                                                                                                                                  | `requires [aljibe, recolector]` y `[tracto]`                  |

Todos los valores de la planilla caen en una de estas clases.

## 6. Mecanismo y reversión

- **Servicio nuevo:** `lib/services/mantencion/matrices-2026/update-consolidada.ts`, bajo 300 líneas, con un script `scripts/update-pautas-consolidadas-2026-12.ts`.

  - Se ejecuta igual que la carga original: bundle CJS por stdin en `seed-mantencion`, con `--dry-run` por defecto, `--apply` y `--actor`.
  - Va en una sola transacción, con `pg_advisory_xact_lock`.
- **Validación previa:**

  - encabezados de las 5 hojas;
  - totales de `Resumen` contra las filas;
  - niveles dentro de A/B/C/S/L0–L3;
  - unidades HORAS o KM.

  Si algo falla, aborta antes de escribir.
- **Lo que escribe:** sobre los mismos IDs.

  - E1: `is_active = false`, igual que `setScheduleItemActive`.
  - E2: `requires` y `detail`.
  - E3 y N5, según tu decisión: características con `setEquipmentFeaturesTx`, que deja historia y auditoría.
  - Después publica la versión 2 de cada pauta afectada con `publishScheduleVersion`.
- **Auditoría:** una fila por ítem y por equipo, con el valor anterior y el nuevo, más una fila de resumen `mant_schedule_consolidada` con el actor, la fecha y el SHA-256 del archivo.
- **Idempotencia:** compara contra la versión publicada. Una segunda corrida no cambia nada.
- **Reversión:**

  - El mismo script con `--revert` reactiva los ítems, restaura `requires` y `detail` desde la versión 1 y publica la versión 3.
  - Como respaldo final, el dump previo de producción.
- **Pruebas E2E con estado** sobre una base con las pautas originales cargadas:

  1. 15.3 y 15.6 fuera; una preventiva firmada antes los conserva en su detalle.
  2. Un aljibe ve 6.5 y 15.1 a 15.5. Un camión con ampliroll no los ve, pero sí ve los `amp-*`.
  3. Una OT abierta antes conserva sus ítems.
  4. La próxima mantención no cambia: 300 → A, 600 → A+B, 900 → A, 1.200 → A+B+C, 1.500 → A, y el caso atrasado.
  5. Reejecutar no cambia nada.

## Decisiones que necesito R: Aplica lo recomendado en todas

1. **N1 (unidades de KA-127, 135 y 137):** (a) dejar km, recomendado; o (b) pasar a horas. R: Aplica lo recomendado
2. **N2 / E3 (ampliroll):** (a) mantener los 23 con evidencia, recomendado; o (b) dejar solo los 8. R: Aplicar lo recomendado
3. **N3 (granularidad):** confirmar que se mantienen 10 pautas, con ampliroll, remolques y pluma por característica.
4. **N4 (lubricación L0 y L1):** confirmar que no se cargan.
5. **N5 (H-4 y H-17):** (a) marcar gas y diésel hasta confirmar, recomendado; o (b) dejar así.

Con estas respuestas el cambio queda en E1 y E2 (20 ítems en 3 pautas, versión 2), más lo que decidas en N2 y N5.

## Decisiones de Alejandro (2026-12-03)

Aprobó las recomendaciones:

- **N1 (a):** KA-127, KA-135 y KA-137 siguen en km.
- **N2 (a):** se mantienen los ampliroll con evidencia, así que E3 no se aplica.
- **N3:** se mantienen las 10 pautas.
- **N4:** la lubricación L0 y L1 no se carga.
- **N5 (a):** H-4 y H-17 se marcan con gas y diésel hasta que jefatura confirme el combustible.

Con eso, el cambio es E1 + E2 (20 ítems en 3 pautas) más N5 (2 equipos).
