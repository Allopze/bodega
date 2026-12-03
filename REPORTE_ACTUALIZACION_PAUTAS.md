# Reporte: actualización de pautas a la planilla consolidada

**Fecha:** 2026-12-03.
**Estado:** fase 3 (ensayo) terminada. A la espera del OK para la fase 4 (producción). En producción no se escribió nada.

## Fuente y código

- **Planilla:** `Pautas de mantención consolidadas.xlsx`, con SHA-256 `41da7a5a34b674cd77c87abc03558b1b0e4d823004afaae5d29258558e017e6b`. No va a git.
- **Validación previa (`--prepare`):** sin errores.
  - Totales: 12 pautas, 775 ítems (676 de mantención y 99 de lubricación) y 155 asignaciones.
  - Niveles: A 525 · B 69 · C 43 · S 39 · L0 19 · L1 55 · L2 20 · L3 5. Coinciden con la hoja `Resumen`.
- **Código:** rama `feat/pautas-consolidadas-2026-12`, commit `325ea9247` sobre main `c3f72abba`. Sin merge ni push.
  - Servicio: `lib/services/mantencion/matrices-2026/consolidada-*.ts`.
  - Script: `scripts/update-pautas-consolidadas-2026-12.ts`.
- **Pruebas de la rama:**
  - `npm run typecheck` y lint de lo tocado: OK.
  - Unitarias de `matrices-2026`: 62 pasan.
  - PGlite: 65 pasan, en 4 suites. Dos son nuevas y prueban con estado y en secuencia (sección «Pruebas»).
  - La suite completa no se corrió: por acuerdo previo con Alejandro se verifica solo lo tocado, y la suite completa la corre el CI antes del deploy.

## Ensayo

- **Base:** copia del respaldo de producción `~/backups-prod/prod-2026-12-03-ensayo-consolidada.dump`, del 2026-12-03 15:27, de 42 MB, restaurada en una base desechable.
  - Queda con 413 migraciones, igual que producción.
  - La rama trae además la 0413, de VisionLink, que no toca Mantención. No se aplicó, para que el ensayo fuera fiel a producción.
- **Fuente:** el JSON validado de la planilla, que es la misma vía que se usará en producción.

| Paso | Resultado |
|---|---|
| Simulación | 22 cambios pendientes, **0 diferencias no esperadas**, 905 puntos sin diferencia, 74 filas L0/L1 no cargadas por decisión (N4) |
| Aplicación | 22 cambios escritos. Camiones y tractos (horas), camiones y tractos (km) y camión pluma quedan en la versión 2 |
| Segunda corrida | «producción ya tiene la planilla»: 0 cambios |
| Reversión (`--revert --apply`) | Restituyó los 22 cambios y publicó la versión 3. H-4 y H-17 volvieron a no tener características |
| Reaplicación | 22 cambios y versión 4. El ciclo completo funciona |

La base de ensayo se borró al terminar.

### Creado, modificado, desactivado y desasignado, contra el plan

| Plan | Ensayo |
|---|---|
| E1: desactivar `cam-15.3` y `cam-15.6` en 3 pautas (6) | 6 desactivados (`is_active = false`), con los mismos IDs |
| E2: condición `[aljibe, recolector]` en 6.5, 15.1, 15.2, 15.4 y 15.5 (5 + 5 + 4 = 14) | 14 modificados; antes `[ampliroll, pluma, aljibe, recolector]`. Detalle: «Solo aljibe / recolector (ampliroll y pluma: en su propia pauta)» |
| N5: gas y diésel en H-4 y H-17 | 2 equipos quedan con «gas, diesel» |
| Crear ítems o pautas | 0 |
| Desasignar | 0. Se mantienen los ampliroll (N2) y las unidades (N1) |
| Borrar | 0 |

### Totales resultantes (ítems activos por pauta)

| Pauta | Versión | Activos antes | Activos después |
|---|---|---|---|
| Camiones y tractos (horas) | 2 | 176 | 174 |
| Camiones y tractos (km) | 2 | 176 | 174 |
| Camión pluma (horas) | 2 | 114 | 112 |
| Cargador, excavadora, bulldozer, retroexcavadora, minicargador, tractor agrícola, grúa horquilla | 1 | 64 / 71 / 64 / 64 / 60 / 65 / 71 | Sin cambio |

Contra los totales de control de la planilla:
- Los 676 ítems de mantención y los 25 de lubricación L2/L3 están representados.
- Los 74 L0/L1 quedan fuera por decisión (N4).
- La diferencia en el conteo se explica por la estructura que se mantiene (N3): ampliroll, batea y carro viven como grupos dentro de camiones y tractos (horas y km), y la pauta de pluma incluye los puntos del camión.

### OTs, registros y calendario, verificados sin cambios

Comparé el estado antes y después en la base de ensayo:

- **Calendario:** el estado de Mantención de los 151 equipos es idéntico antes y después: estado, lectura actual, próxima mantención, faltante, intervalo que toca y última preventiva, según `loadFleet` al 2026-12-03.
- **Fichas:** unidad, lectura inicial, hito y servicio de la preventiva declarada, y pauta asignada, todos idénticos.
- **OTs:** `mant_work_orders` y sus ítems son idénticos. Hay 1 OT, anulada, y no hay OTs abiertas.
- **Registros:** `mant_record_items` tiene 0 filas, porque producción no tiene registros firmados.

### Auditoría generada

- 20 filas `mant_schedule` · `update`: una por ítem, con el valor anterior y el nuevo.
- 2 filas `mant_equipment` · `update` (H-4 y H-17).
- 1 fila de resumen `mant_schedule_consolidada`, con el actor, la fecha, el SHA-256 de la planilla y los conteos.
- Una versión nueva en `mant_schedule_versions` por cada pauta tocada. La versión 1 queda intacta.

## Pruebas con estado (PGlite, en secuencia)

Sobre una base con las pautas originales cargadas por `applyMatrices`:
1. La actualización deja 15.3 y 15.6 fuera de las 3 pautas, en la versión 2. Las preventivas firmadas antes (KA-91, que vio el 15.3, y KPL-133, que vio el 15.6) conservan esos puntos y su versión.
2. Un camión aljibe ve 6.5 y 15.1 a 15.5. Un camión con ampliroll ya no los ve en su pauta de camión, pero sí ve `amp-*`.
3. Una OT abierta antes conserva sus ítems.
4. La próxima mantención no cambia: el estado de `loadFleet` es igual antes y después, y `serviceOfPoint` da 300→300, 600→600, 900→900 (solo A), 1.200→1.200 y 1.500→300, que es el caso atrasado y el ciclo.
5. Reejecutar no produce cambios.

Además se prueba:
- la simulación no escribe nada;
- una planilla inválida aborta antes de escribir;
- un texto distinto bloquea la aplicación como diferencia no esperada;
- la reversión simulada y la real funcionan;
- se puede reaplicar después de revertir.

## Advertencias que siguen abiertas

- **Efecto funcional aprobado que conviene avisar a jefatura:**
  - Los 3 camiones pluma (sin aljibe ni recolector) dejan de ver 6.5, 15.2, 15.4 y 15.5 en su pauta. Esos puntos los cubren los de la grúa pluma.
  - Los camiones con ampliroll dejan de ver 6.5 y 15.1 a 15.5. Los cubre el grupo «Equipo ampliroll».
- **N5:** H-4 y H-17 ven los puntos de gas y de diésel hasta que jefatura confirme el combustible. Entonces se quita la característica que no corresponde en «Editar plan de mantención».
- **De la hoja `Advertencias`,** que no se aplican y solo se listan:
  - intervalos de 250 h en CAT antiguos (D6H, D6R, 924F, 930G, 950G) y en grúas horquilla;
  - lubricantes e intervalos B, C y L3 como propuesta;
  - patentes dudosas de H-4 y KCH-130;
  - modelo de KA-124;
  - equipos que no están en la base de noviembre (CR-20, H-10, KRR-005 y bateas o carros sin código);
  - marca y modelo faltantes de ampliroll y plumas.
- **Brechas de modelo** que se mantienen por decisión (N3 y N4): no hay doble pauta, bateas y carros no son equipos en Mantención, y la lubricación L0/L1 no se carga.

## Fase 4: cómo se hará en producción (pendiente de OK)

1. Respaldo nuevo de la base (`pg_dump -Fc` en `/srv/plataforma/backups/`).
2. Bundle CJS del script, sin exceljs, con el JSON de la planilla embebido, por stdin en el servicio `seed-mantencion`. Primero la simulación, que debe dar exactamente los 22 cambios de este ensayo y 0 no esperadas. Si difiere, me detengo.
3. `--apply`.
4. Verificación de solo lectura: versiones, ítems activos y características de H-4 y H-17, y una segunda simulación con 0 cambios.
5. Agregar el resultado a este reporte.

Reversión, si hiciera falta: el mismo bundle con `--revert --apply`, o el respaldo del paso 1.

## Fase 4: producción (2026-12-03, con OK de Alejandro)

1. **Respaldo:** `/srv/plataforma/backups/prod-2026-12-03-1534-pre-pautas-consolidadas.dump`, de 42 MB y con 447 tablas con datos.
2. **Simulación en producción:** idéntica, línea por línea, a la del ensayo. 22 cambios pendientes y 0 diferencias no esperadas.
3. **Aplicación:** 22 cambios escritos. Camiones y tractos (horas), camiones y tractos (km) y camión pluma quedan publicados como versión 2.
4. **Verificación de solo lectura:**
   - Ítems activos: 174, 174 y 112 en las pautas tocadas. Las otras 7 siguen en versión 1, sin cambio.
   - `cam-15.3` y `cam-15.6` quedan inactivos en las 3 pautas.
   - `cam-6.5` y `cam-15.1` (y los demás de E2) quedan con `requires = aljibe, recolector` y el detalle «Solo aljibe / recolector…».
   - H-4 y H-17 quedan con «gas, diesel».
   - Auditoría: 20 filas `mant_schedule`, 2 `mant_equipment` y 1 de resumen `mant_schedule_consolidada`.
   - Registros: 0. OTs: 1, anulada, sin cambio.
5. **Segunda simulación:** «producción ya tiene la planilla», con 0 cambios.

Los informes de simulación, aplicación, segunda corrida y verificación quedan en `~/backups-prod/prod-2026-12-03-consolidada-*.txt`.
