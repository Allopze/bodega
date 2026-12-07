# UIUX-11 — «Registrar pago» no dice su consecuencia y no hay forma de anularlo; método de pago en texto libre

Severidad: High · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1000-1021._

---

#### UIUX-11 — «Registrar pago» no dice su consecuencia y no hay forma de anularlo; método de pago en texto libre

**Severidad:** High

**Regla incumplida:** Prioridad 1 (integridad de datos: un pago erróneo no se puede corregir desde la plataforma) / Checklist «destructive-action confirmation» (acción con consecuencia dicha en palabras) / A6 (vocabulario consistente)

**Rutas afectadas:** `/combustibles/pagos/estados/[id]`

**Archivo y líneas:**
`app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:208-232`; `app/(app)/combustibles/actions-module/statements.ts:132-217`

**Evidencia:** el diálogo dice sólo «Por pagar: $X» (`DialogDescription`) y su botón «Registrar pago» inserta en `fuel_payments`, recalcula `paidAmount` y pasa el estado a `paid`/`partial` (statements.ts:171-198). No existe acción para eliminar o anular un pago (búsqueda `deletePayment|voidPayment|removePayment` sin resultados en `app/`, `lib/`, `components/`). `paymentMethod` es `<Input>` libre con la pista «Transferencia, cheque…» (:226-228) y `amount` admite centavos (`step="0.01"`) para pesos chilenos.

**Impacto concreto:** un monto o comprobante mal digitado queda para siempre en el estado de cuenta y el saldo; con un pago que lo salda el estado queda «Pagado» sin que el diálogo lo avise. Métodos escritos distinto («Transf.», «transferencia») impiden agrupar pagos.

**Corrección:** en el diálogo, mostrar el efecto antes de enviar («Quedan $Y por pagar» / «El estado quedará Pagado») y dejarlo como segundo paso de confirmación; `OptionSelect` para el método (transferencia, cheque, efectivo…); `step="1"`; y una acción de anulación con motivo y `recordAudit` (o decir en el diálogo que el pago no se puede deshacer).

**Novedad:** Nuevo

**Origen:** CMB2-13
