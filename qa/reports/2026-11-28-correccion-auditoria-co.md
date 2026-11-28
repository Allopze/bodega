# Corrección de la auditoría de Control operacional (2026-11-28)

- **Informe auditado:** `AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md` (sobre `7ca313355`).
- **Rama:** `fix/auditoria-co-2026-11-28`. Las ocho líneas `fix/co-l1-ot` … `fix/co-l8-panel` están fusionadas, junto con los arreglos de integración.
- **Alcance:** High, Medium y Low. Los Informational y TRV-10 (partir archivos de más de 500 líneas) quedan fuera.

## Verificación

| Puerta | Resultado |
|---|---|
| `npm run typecheck` | Pasa. |
| `npm run lint` | Pasa. |
| `npm run db:verify-migrations` | Pasa: 407 entradas, hasta `0406_open_manta`. |
| vitest no-PGlite del área | 553 archivos y 5.852 tests. Los 11 fallos de `operational-control-export-columns` se corrigieron y el archivo pasa. |
| vitest PGlite del área | 166 archivos y 2.381 tests. El fallo de `fuel-tae-security-integration` se corrigió y pasa. |
| Concurrencia en Postgres real | `co-l6-concurrencia-postgres` (CMB-1 y CMB-3): 3 de 3 pasan. Fallan sin el arreglo. |
| E2E focalizada | 21 specs de Mantención, notas de pedido, bodega, Combustible, Panel, Flota y TAE, sobre build de producción: 152 pasan y 1 se omite. El fallo de `notas-pedido-ciclo-consumo` era el texto viejo que NP-13 quitó; se actualizó el spec y ahora pasa (4 de 4). |

**No se ejecutaron** `test`, `test:pglite` ni `test:e2e` completos, ni una pasada manual en navegador por rol. Las suites completas las corre el CI en cada push; la pasada en navegador queda pendiente.

## Producción, consulta de sólo lectura (2026-11-28, autorizada)

- **Migración 0406:** había un saldo de 0,999997 y un ajuste de 0,00000286 que lo compensaba. Con ellos, la migración original abortaba. Se ajustó para redondear el ruido de float4 sin dejar de abortar ante un tercer decimal real, y para recrear el check de ajuste distinto de cero como `NOT VALID`. Las tablas son chicas (el kárdex pesa 528 kB).
- **CMB-16:** los 4 estanques activos tienen saldo positivo y no hubo movimientos manuales en 90 días. Por eso el rechazo por saldo insuficiente queda activo.

## Estado por hallazgo

**Corregidos:**
- **High:** EQ-1, OT-2, PAN-1, CMB-1, CMB-2, REG-1.
- **Medium:** OT-3, FLO-1, APP-1, NP-1, NP-2, NP-3, NP-4, CMB-3, CMB-4, CMB-5, CMB-6, CMB-7, CMB-8, CMB-9, CMB-10, TRV-1, TRV-2, TRV-3, TRV-4, TRV-5, TRV-6, PAN-2, PAN-3, PAN-4, PAN-5, APP-3, APP-4, APP-5, OT-4, OT-5 (sólo en el teléfono), OT-6, OT-7, REG-2, FLO-3.
- **Low:** EQ-4, EQ-5, EQ-6, EQ-7, EQ-8, OT-8, OT-9, OT-10, OT-11, OT-12, OT-13, OT-14, OT-15, REG-3, REG-4, REG-6, REG-7, NP-5, NP-6, NP-7, NP-8, NP-9, NP-10, NP-11, NP-12, NP-13, APP-6, APP-7, APP-8, APP-10, CMB-11, CMB-12, CMB-13, CMB-14, CMB-15, CMB-16, PAN-6, PAN-7, PAN-8, PAN-9, PAN-10, PAN-11, PAN-12, PAN-13, PAN-14, FLO-4, FLO-5, FLO-6, TRV-7, TRV-8, TRV-9, TRV-14, TRV-15.

**Aceptado por decisión del usuario:** OT-1. La jefatura puede recepcionar su propia OT.

**Parciales:**

| Hallazgo | Qué queda |
|---|---|
| EQ-2 | El servidor rechaza el retroceso de la lectura de ingreso. El teléfono todavía no puede confirmar un salto, porque el contrato no trae `readingJumpConfirmed`: el salto se acepta y queda registrado en el evento. Además, `loadVehicleHistory` no incluye los ingresos de otras OT. |
| EQ-3 | La parte del cambio de unidad está hecha. `updateEquipmentPlanTx` lo corrigió otra sesión en el checkout principal. Falta la prueba con dos conexiones. |
| REG-5 | El GC no borra un archivo que otra fila nombra. Queda abierta la ventana entre esa comprobación y el `unlink`. |
| APP-2 | El EXIF se lee del archivo, pero el teléfono recomprime la foto en un canvas, así que casi ninguna llega con EXIF real. |
| APP-9 | Las miniaturas se cachean en la ruta, pero no se pregeneran al guardar. |
| APP-11 | Están corregidos APP-4, APP-6, APPN-7, APP4-3, APP4-7 y UI4-1 (prefijos). Quedan abiertos APP-12 (revocada y vencida dan el mismo mensaje), APPN-8 y el enlace de `step-lectura.tsx`. APP4-6 se cubrió con OT-15. |
| FLO-2 | Se purgan las posiciones viejas, pero el sync vuelve a escribir la de un dispositivo excluido mientras siga llegando. |

**Abiertos:**
- **OT-16:** el check `mant_parts_note_items_resolved_valid` exige `resolved_by_user_id`. Cerrarlo pide una migración más y un indicador de rechazo automático.
- **CMB-12:** al revertir operaciones, las evidencias en disco no se borran, porque el lote revertido las conserva.

## Pendientes para el deploy

- Migración `0406_open_manta`. No requiere `db:sync-rbac`, porque no cambia ningún grant.
- **EQ-1:** las cargas ya hechas con punto de miles en producción no se corrigen solas. Hace falta un reproceso controlado, que debe decidir el usuario.
- **REG-1:** los teléfonos con el reloj adelantado más de 5 minutos reciben 422 al firmar.
- **PAN-1:** las cifras de los meses ya cerrados del Panel pueden moverse un poco.
