"use client"

import * as React from "react"
import { useActionState } from "react"
import Link from "next/link"
import { toast } from "@/lib/toast"
import { ArrowLeft, ArrowRight, X } from "@phosphor-icons/react"
import { Sheet, SheetContent, SheetHeader, SheetBody, SheetFooter, SheetTitle, SheetDescription, SheetCloseButton } from "@/components/admin/sheet"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { SubmitButton } from "@/components/ui/submit-button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { createProduct, updateProduct, createProductVariantBatch, prepareAddVariantForProduct, type ProductVariantBatchInput } from "./actions"
import { StepIndicator, WIZARD_STEP_LABELS } from "./epp-wizard-steps"
import { VariantGenerator } from "./epp-variant-generator"
import { requiresLogo } from "@/lib/products/epp-logo"
import { VariantPreview } from "./epp-variant-preview"
import {
  parseOptionsText, buildSingleVariantAttributes, generateVariantCombos, wizardStepErrors, shouldShowConfirmClose, getStepAnimationClass,
  pickPrimarySupplier, otherSuppliers, buildSuppliersForSubmit, mergeEditAttributes, filterNewVariantCombos, withLogoAxis,
  ADVANCED_ATTRIBUTE_TYPES, blankAdvancedAttribute, setQuantityDriver, duplicateAttributeNames,
  normalizeProductAttributeName, NEW_PRODUCT_DESCRIPTION, variantComboKey, splitEditColors, buildExtraColorVariants, extraColorAxes, type AdvancedAttributeType,
} from "./product-form.helpers"
import type { ProductFormProps, ProductFormMode, WizardStep, WizardGeneralState, WizardSupplierState, AttributeMultiValues, VariantCombo, SupplierRow, AttributeRow, SizeFamilyOption, ProductUnitOption, ProductFamilyFicha, ProductForEdit } from "./product-form.types"
import { PRODUCT_UNITS } from "@/lib/products/units"
import { isSizeAttributeName } from "@/lib/products/product-size"
import { defaultScaleCodes, suggestSizeScale } from "./size-scale.helpers"

const ADVANCED_TYPE_LABELS: Record<string, string> = {
  text: "Texto",
  number: "Número",
  integer: "Conteo",
}

/** Máximo de variantes que se pueden generar de una sola vez. */
const VARIANT_LIMIT = 500
/** Cantidad a partir de la cual se muestra una advertencia visual. */
const VARIANT_WARN_AT = 400

export function ProductForm({ open, onClose, categories, allSuppliers, sizeFamilies, editProduct, addVariantToFamily, variant = "sheet" }: ProductFormProps) {
  // Un formulario hace una sola operación a la vez. El modo se deriva de las
  // props: si viene una familia para "añadir variante" ese modo gana (un
  // producto en edición nunca trae familia), si no, edición cuando hay
  // producto y alta en el resto.
  const mode: ProductFormMode = addVariantToFamily ? "addVariant" : editProduct ? "edit" : "create"
  const isEdit = mode === "edit"
  const isAddVariant = mode === "addVariant"
  const family = addVariantToFamily ?? null
  /** La ficha común del EPP, si el producto ya tiene familia (o se le suma una variante). */
  const familyFicha: ProductFamilyFicha | null = editProduct?.family ?? family ?? null
  const action = isEdit ? updateProduct : createProduct

  // ─── Dirty state tracking ────────────────────────────────────────────────
  const [isDirty, setIsDirty] = React.useState(false)
  const [confirmClose, setConfirmClose] = React.useState(false)

  /** Ref to prevent infinite loop when ConfirmDialog's 'Descartar' calls onClose().
   *  In React 18+, state updates are batched, so setIsDirty(false) hasn't taken
   *  effect when Radix fires onOpenChange(false) → handleClose() synchronously.
   *  A ref is synchronous and prevents the re-trigger immediately. */
  const closingRef = React.useRef(false)

  /** Mark the form as dirty on first interaction. */
  function markDirty() {
    if (!isDirty) setIsDirty(true)
  }

  function handleClose() {
    // En edición se cierra directo (los cambios no confirmados en un guardado
    // de ítem existente son menos destructivos); en alta y en añadir-variante,
    // si hay cambios sin guardar, se pregunta antes de descartar.
    const action = shouldShowConfirmClose(isDirty, isEdit, closingRef.current)
    if (action === "already-closing") {
      closingRef.current = false
      onClose()
      return
    }
    if (action === "show-confirm") {
      setConfirmClose(true)
    } else {
      onClose()
    }
  }

  // ─── Batch creation state ─────────────────────────────────────────────────
  const [batchPending, setBatchPending] = React.useState(false)

  // ── Wizard state ──────────────────────────────────────────────────────────
  const [stepDirection, setStepDirection] = React.useState<"forward" | "backward">("forward")
  const [step, setStep] = React.useState<WizardStep>(1)
  const [general, setGeneral] = React.useState<WizardGeneralState>({
    categoryId: editProduct?.categoryId ?? family?.categoryId ?? "",
    name: editProduct?.name ?? family?.canonicalName ?? "",
    description: editProduct?.description ?? "",
    unitOfMeasure: editProduct?.unitOfMeasure ?? family?.unitOfMeasure ?? "unidad",
    referencePrice: editProduct?.referencePrice != null ? String(editProduct.referencePrice) : family?.referencePrice != null ? String(family.referencePrice) : "",
    notes: editProduct?.notes ?? "",
    isEpp: editProduct?.isEpp ?? family?.isEpp ?? false,
    requiresPrevencion: editProduct?.requiresPrevencion ?? family?.requiresPrevencion ?? false,
    isService: editProduct?.isService ?? false,
    requiresWorker: editProduct?.requiresWorker ?? false,
    equipmentKind: editProduct?.equipmentKind ?? "",
    isActive: editProduct?.isActive ?? family?.isActive ?? true,
    familyCertification: family?.certification ?? "",
    familyLifespanMonths: family?.lifespanMonths != null ? String(family.lifespanMonths) : "",
    familyLifespanNotApplicable: family?.lifespanNotApplicable ?? false,
  })
  const [wizAttrsState, setWizAttrs] = React.useState<AttributeMultiValues[]>(() => {
    if (editProduct) {
      return editProduct.attributes
        .filter((a) => a.type === "select")
        .map((a) => ({ name: a.name, type: "select" as const, values: parseOptionsText(a.options), sizeFamily: a.sizeFamily }))
    }
    if (family) {
      // En añadir-variante los ejes vienen de la familia. La talla llega vacía:
      // es lo que se viene a agregar. Un eje que la familia usa con un solo
      // valor (Color: Amarillo, Modelo: Con logo) llega marcado: si no, había
      // que elegirlo a mano para agregar una talla, y como se mostraba
      // deshabilitado por «existe», no había forma de hacerlo.
      return family.attributes.map((a) => ({
        name: a.name, type: "select" as const, sizeFamily: a.sizeFamily,
        values: !isSizeAttributeName(a.name) && a.values.length === 1 ? [...a.values] : [],
      }))
    }
    return []
  })
  // Ejes tal como se ven y se guardan: al estado se le suma el eje `Logo` si la
  // prenda lo lleva (ver `withLogoAxis`). Todo lo que lee ejes usa esto; los
  // setters sólo tocan `wizAttrsState`, que nunca contiene el Logo agregado.
  const wizAttrs = React.useMemo(
    () => withLogoAxis(wizAttrsState, { name: general.name, isEpp: general.isEpp }),
    [wizAttrsState, general.name, general.isEpp],
  )
  const logoLocked = requiresLogo({ name: general.name, isEpp: general.isEpp })
  // Atributos que NO son ejes de variante: `text`/`number`/`integer`, incluido
  // el que gobierna la cantidad. El paso 2 es dueño de los `select`; este
  // estado es dueño del resto, así que los dos editores nunca tocan la misma
  // fila (ver `mergeEditAttributes`).
  const [advAttrs, setAdvAttrs] = React.useState<AttributeRow[]>(() => {
    if (editProduct) return editProduct.attributes.filter((a) => a.type !== "select")
    if (family) return family.advancedAttributes.map((a) => ({ ...a }))
    return []
  })
  const [editVariants] = React.useState<VariantCombo[]>(() => {
    if (editProduct) {
      // On edit, reconstruct a single variant from the product's attributes
      const attrs = editProduct.attributes.map((a) => ({ name: a.name, value: parseOptionsText(a.options).join(", ") }))
      return [{ sku: editProduct.sku, name: editProduct.name, attributes: attrs }]
    }
    return []
  })
  // The wizard's "Proveedor" step edits a single slot — the preferred
  // supplier if there is one, else the first. Every other supplier the
  // product already has is preserved untouched in `otherSuppliersState` and
  // merged back in on submit (see `buildSuppliersForSubmit`), so saving an
  // edit doesn't silently drop suppliers this UI can't show.
  const [otherSuppliersState] = React.useState<SupplierRow[]>(() => {
    const initial = editProduct?.suppliers ?? []
    return otherSuppliers(initial, pickPrimarySupplier(initial))
  })
  const [supplier, setSupplier] = React.useState<WizardSupplierState>(() => {
    const primary = pickPrimarySupplier(editProduct?.suppliers ?? []) ?? family?.supplier ?? null
    return {
      supplierId: primary?.supplierId ?? "",
      unitPrice: primary?.unitPrice ?? "",
      notes: primary?.notes ?? "",
      hasSupplier: !!primary,
    }
  })

  // ── Precio para toda la familia ───────────────────────────────────────────
  // Editar el precio de una talla lo aplica también a las demás (casilla
  // marcada por defecto). Sólo se ofrece si el precio cambió: lo que se
  // propaga es el cambio, así una talla con precio propio no se pisa al
  // guardar otra cosa.
  const familyVariants = editProduct?.familyVariants ?? []
  const [applyReferenceToFamily, setApplyReferenceToFamily] = React.useState(true)
  const [applySupplierToFamily, setApplySupplierToFamily] = React.useState(true)
  const referencePriceChanged = isEdit && familyVariants.length > 0
    && priceFromInput(general.referencePrice) !== (editProduct!.referencePrice ?? null)
  const supplierPriceChanged = isEdit && supplier.hasSupplier && !!supplier.supplierId
    && priceFromInput(supplier.unitPrice) !== null
    && priceFromInput(supplier.unitPrice) !== savedSupplierPrice(editProduct!, supplier.supplierId)
  const variantsWithSupplier = supplierPriceChanged
    ? familyVariants.filter((v) => v.supplierIds.includes(supplier.supplierId))
    : []

  // ── Derived: unit options ─────────────────────────────────────────────────
  // Un producto con un código histórico fuera de la lista lo conserva visible.
  const unitOptions = React.useMemo<ProductUnitOption[]>(() => {
    const units: ProductUnitOption[] = PRODUCT_UNITS.map((unit) => ({ code: unit.code, label: unit.label, isActive: true }))
    if (!general.unitOfMeasure || units.some((unit) => unit.code === general.unitOfMeasure)) return units
    return [{ code: general.unitOfMeasure, label: `${general.unitOfMeasure} (heredada)`, isActive: false }, ...units]
  }, [general.unitOfMeasure])

  /** Valores por eje que ya existen en la familia (modo añadir-variante): el
   *  generador los pinta deshabilitados para que no se intente recrearlos. */
  const existingValuesByAttr = React.useMemo(() => {
    if (!family) return undefined
    const map: Record<string, string[]> = {}
    for (const attr of family.attributes) {
      map[normalizeProductAttributeName(attr.name)] = attr.values
    }
    return map
  }, [family])
  /** Valores que no se pueden volver a crear. Sólo en el eje de talla, y sólo
   *  si los otros ejes tienen un único valor: ahí una talla existente sí es la
   *  combinación entera. Con más ejes variables (una L en un color nuevo es
   *  válida) no se bloquea nada y el filtro por combinación omite las repetidas. */
  const blockedValuesByAttr = React.useMemo(() => {
    if (!family) return undefined
    const sizeAxis = family.attributes.find((attr) => isSizeAttributeName(attr.name))
    const othersFixed = family.attributes.every((attr) => attr === sizeAxis || attr.values.length <= 1)
    if (!sizeAxis || !othersFixed) return {}
    return { [normalizeProductAttributeName(sizeAxis.name)]: sizeAxis.values }
  }, [family])

  // ── Category change auto-detects EPP flags (only for new products) ────────
  function handleCategoryChange(id: string) {
    setGeneral((prev) => ({ ...prev, categoryId: id }))
    // En "añadir variante" la categoría viene fija de la familia, y al editar
    // las marcas EPP/Prevención ya son las del producto: no se re-deducen.
    if (isEdit || isAddVariant) return
    const category = categories.find((c) => c.id === id)
    if (!category) return
    setGeneral((prev) => ({ ...prev, isEpp: category.isEpp ?? false, requiresPrevencion: category.requiresPrevencion ?? false }))
  }

  // ── Attribute management ──────────────────────────────────────────────────
  // No fuerza `isEpp`: la categoría ya gobierna ese flag en
  // `handleCategoryChange`, y agregar un atributo de talla a un producto que no
  // es EPP no debería convertirlo en uno.
  function toggleAttrPreset(preset: { name: string; options: string[]; sizeFamily?: string }) {
    setWizAttrs((prev) => {
      if (prev.some((a) => normalizeProductAttributeName(a.name) === normalizeProductAttributeName(preset.name))) {
        return prev.filter((a) => normalizeProductAttributeName(a.name) !== normalizeProductAttributeName(preset.name))
      }
      return [...prev, { name: preset.name, type: "select", values: [], sizeFamily: preset.sizeFamily }]
    })
  }

  /**
   * Un producto tiene a lo sumo un eje de talla: elegir otra escala lo
   * reemplaza (en su misma posición) con las tallas típicas ya marcadas, y
   * `null` lo quita. En edición se guarda una sola variante, así que la escala
   * nueva llega sin marcar.
   */
  function setSizeScale(scale: SizeFamilyOption | null) {
    setWizAttrs((prev) => {
      const index = prev.findIndex((a) => isSizeAttributeName(a.name))
      const rest = prev.filter((_, i) => i !== index)
      if (!scale) return rest
      const next: AttributeMultiValues = {
        name: scale.attributeName, type: "select",
        values: isEdit ? [] : defaultScaleCodes(scale),
        sizeFamily: scale.family,
      }
      // La talla va primero cuando es nueva: es el eje por el que se busca.
      return index === -1 ? [next, ...rest] : [...prev.slice(0, index), next, ...prev.slice(index + 1)]
    })
  }

  function updateAttrValues(name: string, values: string[]) {
    setWizAttrs((prev) => prev.map((a) => (a.name === name ? { ...a, values } : a)))
  }

  // Quitar un atributo cualquiera, sea preset o venido de una plantilla de
  // categoría.
  function removeAttr(name: string) {
    setWizAttrs((prev) => prev.filter((a) => a.name !== name))
  }

  // ── Advanced (non-select) attribute management ────────────────────────────
  const duplicateNames = React.useMemo(
    () => duplicateAttributeNames(wizAttrs, advAttrs),
    [wizAttrs, advAttrs],
  )
  // Una fila recién agregada y nunca completada no debe convertirse en atributo:
  // `name` vacío haría fallar la validación del servidor sin que el usuario
  // entienda por qué.
  // El `type !== "select"` es a la vez estrechamiento de tipo y red de
  // seguridad: los `select` son del paso 2, y si alguno se colara acá los dos
  // editores serían dueños de la misma fila.
  const submittableAdvAttrs = React.useMemo(
    () => advAttrs.filter(
      (a): a is AttributeRow & { type: AdvancedAttributeType } =>
        a.name.trim().length > 0 && a.type !== "select",
    ),
    [advAttrs],
  )

  // Al editar, el color admite varios valores: el primero es el del producto y
  // los demás se crean como variantes nuevas al guardar (ver `splitEditColors`).
  const editColors = isEdit ? splitEditColors(wizAttrs) : { own: wizAttrs, extraColors: [] as string[] }

  /** Crea en la familia del producto una variante por cada color extra. Corre
   *  después de guardar el producto, así que la familia ya lo ve con su color. */
  async function createExtraColorVariants(productId: string): Promise<ActionState> {
    try {
      const target = await prepareAddVariantForProduct(productId)
      if (!target) {
        return { ok: false, message: "El producto se guardó, pero no pertenece a una familia de variantes: crea los otros colores con «Nuevo producto»." }
      }
      const combos = buildExtraColorVariants(target.canonicalName, editColors.own, editColors.extraColors)
      const { kept, removed } = filterNewVariantCombos(combos, target.existingVariantKeys)
      const skipped = removed.length > 0
        ? `${removed.length} color${removed.length === 1 ? " ya existía" : "es ya existían"} en la familia`
        : null
      if (kept.length === 0) return { ok: true, message: skipped ?? undefined }
      const created = await createProductVariantBatch({
        categoryId: general.categoryId,
        familyName: target.canonicalName,
        description: general.description || undefined,
        unitOfMeasure: general.unitOfMeasure,
        isEpp: general.isEpp,
        requiresPrevencion: general.requiresPrevencion,
        isService: general.isService,
        requiresWorker: general.requiresWorker,
        equipmentKind: general.isService ? general.equipmentKind : "",
        referencePrice: general.referencePrice ? parseFloat(general.referencePrice) : null,
        notes: general.notes || undefined,
        isActive: general.isActive,
        attributes: extraColorAxes(editColors.own, editColors.extraColors).map((a, i) => ({
          name: a.name, type: "select", options: JSON.stringify(a.values), sizeFamily: a.sizeFamily, sortOrder: i,
        })),
        advancedAttributes: submittableAdvAttrs.map((a, i) => ({
          name: a.name, type: a.type, isRequired: a.isRequired,
          drivesQuantity: a.drivesQuantity ?? false,
          sortOrder: editColors.own.length + i,
        })),
        variants: kept.map((v) => ({ name: v.name, attributes: v.attributes })),
        supplier: supplier.hasSupplier && supplier.supplierId
          ? { supplierId: supplier.supplierId, unitPrice: supplier.unitPrice ? parseFloat(supplier.unitPrice) : null, notes: supplier.notes || undefined }
          : undefined,
        familyId: target.id,
        existingVariantKeys: target.existingVariantKeys,
      })
      if (!created.ok) {
        const detail = created.message ?? Object.values(created.fieldErrors ?? {}).flat().join(". ")
        return { ok: false, message: `El producto se guardó, pero no se crearon los colores nuevos${detail ? `: ${detail}` : "."}` }
      }
      return { ok: true, message: [created.message, skipped].filter(Boolean).join("; ") }
    } catch {
      return { ok: false, message: "El producto se guardó, pero no se pudieron crear los colores nuevos. Revisa la conexión e inténtalo nuevamente." }
    }
  }

  // ── Common form action state (for edit / single create) ────────────────────
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await action(prev, formData)
      if (result.ok) {
        // Colores extra marcados al editar: el producto ya quedó guardado con el
        // primero, y los demás nacen como variantes de su familia.
        const extra = isEdit && editColors.extraColors.length > 0 ? await createExtraColorVariants(editProduct!.id) : null
        if (extra && !extra.ok) {
          toast.error(extra.message ?? "No se pudieron crear los colores nuevos")
          return extra
        }
        toast.success([result.message ?? (isEdit ? "Producto actualizado" : "Producto creado"), extra?.message].filter(Boolean).join(". "))
        onClose()
      } else if (result.message && !result.fieldErrors) {
        toast.error(result.message)
      }
      return result
    },
    INITIAL_STATE,
  )

  function updateAdvAttr(index: number, patch: Partial<AttributeRow>) {
    markDirty()
    setAdvAttrs((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  function toggleAdvDriver(index: number, checked: boolean) {
    markDirty()
    setAdvAttrs((prev) => setQuantityDriver(prev, index, checked))
  }

  function addAdvAttr() {
    markDirty()
    setAdvAttrs((prev) => [...prev, blankAdvancedAttribute(prev.length)])
  }

  function removeAdvAttr(index: number) {
    markDirty()
    setAdvAttrs((prev) => prev.filter((_, i) => i !== index))
  }

  // ── Variantes: se derivan de lo marcado ───────────────────────────────────
  // Antes había que apretar «Generar variantes» —y «Siguiente» también las
  // generaba—: dos caminos para lo mismo, y un botón gris «selecciona valores»
  // que no explicaba qué faltaba. La vista previa ahora se arma sola, y quitar
  // una fila del preview se recuerda por su combinación, no por su posición.
  const comboCount = wizAttrs.reduce((acc, a) => acc * Math.max(a.values.length, 1), 1)
  const [removedComboKeys, setRemovedComboKeys] = React.useState<ReadonlySet<string>>(() => new Set())
  const variantPlan = React.useMemo(() => {
    if (isEdit || wizAttrs.length === 0 || wizAttrs.some((a) => a.values.length === 0) || comboCount > VARIANT_LIMIT) {
      return { combos: [] as VariantCombo[], skippedExisting: 0 }
    }
    const combos = generateVariantCombos(general.name, wizAttrs)
    // En "añadir variante" las combinaciones que ya existen en la familia no
    // deben ofrecerse: cada variante es un producto con historial.
    if (!family) return { combos, skippedExisting: 0 }
    const { kept, removed } = filterNewVariantCombos(combos, family.existingVariantKeys)
    return { combos: kept, skippedExisting: removed.length }
  }, [isEdit, wizAttrs, general.name, family, comboCount])
  const variants = isEdit
    ? editVariants
    : variantPlan.combos.filter((combo) => !removedComboKeys.has(variantComboKey(combo.attributes)))

  function removeVariant(index: number) {
    const combo = variants[index]
    if (!combo) return
    setRemovedComboKeys((prev) => new Set(prev).add(variantComboKey(combo.attributes)))
  }

  /** Qué impide pasar del paso 2, en palabras de quien lo usa; `null` si nada. */
  function attributesStepError(): string | null {
    const empty = wizAttrs.filter((a) => a.values.length === 0)
    if (empty.length > 0) return `Marca al menos un valor en ${empty.map((a) => `«${a.name}»`).join(" y ")}, o quítalo.`
    if (comboCount > VARIANT_LIMIT) return `Demasiadas combinaciones (${comboCount}). El máximo permitido es ${VARIANT_LIMIT}.`
    if (isAddVariant && variants.length === 0) return "Marca al menos una talla o valor que la familia todavía no tenga."
    return null
  }

  // La escala sugerida por el nombre se aplica una sola vez, al llegar por
  // primera vez a «Atributos» en un alta: quien la cambie o elija «Sin tallas»
  // no debe verla reaparecer al ir y volver entre pasos.
  const sizeSuggestionApplied = React.useRef(false)

  // ── Step navigation ──────────────────────────────────────────────────────
  const [stepError, setStepError] = React.useState<string | null>(null)
  // «Siguiente» no se deshabilita en silencio: se pulsa y cada campo que falta dice por qué. Los errores se calculan de
  // lo escrito, así que desaparecen solos al corregir el campo.
  const [attemptedStep, setAttemptedStep] = React.useState<WizardStep | null>(null)
  const missing: ReturnType<typeof wizardStepErrors> = attemptedStep === step ? wizardStepErrors(step, general) : {}

  function nextStep() {
    setStepError(null)
    const errors = wizardStepErrors(step, general)
    if (Object.keys(errors).length > 0) {
      setAttemptedStep(step)
      // La atención va al primer campo que falta.
      const firstId = errors.categoryId ? "p-cat" : "p-name"
      requestAnimationFrame(() => document.getElementById(firstId)?.focus())
      return
    }
    if (step === 2) {
      const error = attributesStepError()
      if (error) { setStepError(error); return }
    }
    if (step === 1 && mode === "create" && !sizeSuggestionApplied.current) {
      sizeSuggestionApplied.current = true
      const suggested = suggestSizeScale(general.name, sizeFamilies)
      if (suggested && !wizAttrs.some((a) => isSizeAttributeName(a.name))) setSizeScale(suggested)
    }
    setStepDirection("forward")
    setStep((s) => Math.min(3, s + 1) as WizardStep)
  }

  function prevStep() {
    setStepError(null)
    setStepDirection("backward")
    setStep((s) => Math.max(1, s - 1) as WizardStep)
  }

  // ── Submit ────────────────────────────────────────────────────────────────
  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    setStepError(null)
    if (!isEdit && step !== 3) { event.preventDefault(); nextStep(); return }
    if (duplicateNames.size > 0 || wizAttrs.some((a) => a.values.length === 0)) {
      event.preventDefault()
      setStepError("Revisa los atributos: sus nombres deben ser únicos y cada variante debe tener un valor.")
      return
    }
    if (batchPending) { event.preventDefault(); return }

    // ── Batch path: intercept and call createProductVariantBatch directly ──
    // El modo "añadir variante" siempre pasa por el lote, aunque genere una
    // sola variante nueva: el alta individual crearía otra familia por nombre.
    if ((!isEdit && variants.length > 1) || isAddVariant) {
      event.preventDefault()
      if (isAddVariant && variants.length === 0) {
        setStepError("Selecciona un valor nuevo para la variante que quieres añadir.")
        return
      }
      setBatchPending(true)
      const input: ProductVariantBatchInput = {
        categoryId: general.categoryId,
        familyName: general.name,
        description: general.description || undefined,
        unitOfMeasure: general.unitOfMeasure,
        isEpp: general.isEpp,
        requiresPrevencion: general.requiresPrevencion,
        isService: general.isService,
        requiresWorker: general.requiresWorker,
        equipmentKind: general.isService ? general.equipmentKind : "",
        referencePrice: general.referencePrice ? parseFloat(general.referencePrice) : null,
        notes: general.notes || undefined,
        isActive: general.isActive,
        attributes: wizAttrs.map((a, i) => ({
          name: a.name, type: "select", options: JSON.stringify(a.values), sizeFamily: a.sizeFamily, sortOrder: i,
        })),
        // Único camino por el que un driver de cantidad llega a un producto
        // creado por lote. El índice único es por producto, así que un driver
        // por variante es legal.
        advancedAttributes: submittableAdvAttrs.map((a, i) => ({
          name: a.name, type: a.type, isRequired: a.isRequired,
          drivesQuantity: a.drivesQuantity ?? false,
          sortOrder: wizAttrs.length + i,
        })),
        variants: variants.map((v) => ({
          name: v.name, attributes: v.attributes,
        })),
        supplier: supplier.hasSupplier && supplier.supplierId
          ? { supplierId: supplier.supplierId, unitPrice: supplier.unitPrice ? parseFloat(supplier.unitPrice) : null, notes: supplier.notes || undefined }
          : undefined,
        // Modo añadir-variante: la familia destino y sus combinaciones ya
        // existentes. `familyId` hace que la acción reutilice la familia en vez
        // de resolver/crear otra por nombre; `existingVariantKeys` es la red de
        // seguridad del lado servidor contra duplicados.
        ...(isAddVariant && family ? { familyId: family.id, existingVariantKeys: family.existingVariantKeys } : {}),
      }
      try {
        const result = await createProductVariantBatch(input)
        if (result.ok) {
          toast.success(result.message ?? "Productos creados")
          onClose()
        } else if (result.message) {
          toast.error(result.message)
        }
      } catch {
        toast.error("No se pudo crear el lote. Revisa la conexión e inténtalo nuevamente.")
      } finally {
        // Si la acción rechaza (red caída, excepción del servidor) el reset no
        // se ejecutaba y el formulario quedaba bloqueado hasta recargar.
        setBatchPending(false)
      }
      return
    }

    // ── Single / Edit path: let native formAction handle it via hidden fields ──
  }

  // ── Form content by step ──────────────────────────────────────────────────
  function renderStepContent() {
    switch (step) {
      case 1:
        return (
          <FieldGroup className="gap-4">
            {isEdit && (
              <div className="rounded-(--radius) bg-(--color-surface-2) px-3 py-2 text-sm">
                <span className="text-(--color-text-subtle)">SKU asignado: </span>
                <span className="font-mono font-medium text-(--color-text)">{editProduct!.sku}</span>
              </div>
            )}

            <Field label="Categoría" htmlFor="p-cat" required error={missing.categoryId ?? state.fieldErrors?.categoryId?.[0]}>
              {/* En añadir-variante la categoría la define la familia: cambiarla
                  aquí separaría las variantes nuevas de la familia. */}
              <Select value={general.categoryId} disabled={isAddVariant} onValueChange={(id) => { markDirty(); handleCategoryChange(id) }}>
                <SelectTrigger id="p-cat" error={!!(missing.categoryId ?? state.fieldErrors?.categoryId)}>
                  <SelectValue placeholder="Seleccionar..." />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Nombre" htmlFor="p-name" required error={missing.name ?? state.fieldErrors?.name?.[0]}>
              <Input
                id="p-name"
                value={general.name}
                disabled={isAddVariant}
                onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, name: e.target.value })) }}
                placeholder="Casco de seguridad blanco clase A"
                error={!!(missing.name ?? state.fieldErrors?.name)}
              />
              {isAddVariant && (
                <span className="mt-1 block text-xs text-[var(--color-text-muted)]">
                  Nombre de la familia: las variantes se crearán como «{general.name} &lt;talla/color&gt;».
                </span>
              )}
            </Field>

            <Field label="Descripción" htmlFor="p-desc">
              <Textarea
                id="p-desc"
                value={general.description}
                onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, description: e.target.value })) }}
                placeholder="Descripción del producto..."
                rows={2}
              />
            </Field>

            <div className="grid grid-cols-2 gap-4">
              <Field label="Unidad de medida" htmlFor="p-uom" required>
                <Select value={general.unitOfMeasure} onValueChange={(v) => { markDirty(); setGeneral((p) => ({ ...p, unitOfMeasure: v })) }}>
                  <SelectTrigger id="p-uom"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {unitOptions.map((unit) => <SelectItem key={unit.code} value={unit.code}>{unit.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Precio ref. (CLP)" htmlFor="p-price">
                <Input
                  id="p-price"
                  type="number" min="0" step="1"
                  value={general.referencePrice}
                  onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, referencePrice: e.target.value })) }}
                  placeholder="0"
                  className="font-mono"
                />
              </Field>
            </div>

            {referencePriceChanged && (
              <FamilyPriceScope
                id="p-price-family"
                checked={applyReferenceToFamily}
                onChange={setApplyReferenceToFamily}
                label={`Aplicar el nuevo precio ref. también a ${variantCountLabel(familyVariants.length)} de la familia`}
                variants={familyVariants}
              />
            )}

            <Field label="Notas" htmlFor="p-notes">
              <Textarea
                id="p-notes"
                value={general.notes}
                onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, notes: e.target.value })) }}
                placeholder="Observaciones, variantes aceptadas..."
                rows={2}
              />
            </Field>

            {/* La ficha de la familia: sin vida útil ninguna entrega vence, y
                sin certificación no hay trazabilidad de la norma que la exige.
                Si el producto ya tiene familia, la ficha es de ella y se edita en
                Familias EPP: acá se muestra. Antes se veía editable, pero el
                servidor sólo la escribía si la familia no tenía valor, así que
                cambiarla desde un producto no hacía nada. Sin familia (un alta),
                se pide acá y crea la familia con esos datos. */}
            {general.isEpp && familyFicha && <FamilyFichaSummary ficha={familyFicha} />}
            {general.isEpp && !familyFicha && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label="Certificación"
                  htmlFor="p-fam-cert"
                  error={state.fieldErrors?.familyCertification?.[0]}
                  helper="Norma que certifica el EPP. Se guarda en la familia."
                >
                  <Input
                    id="p-fam-cert"
                    value={general.familyCertification}
                    onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, familyCertification: e.target.value })) }}
                    error={!!state.fieldErrors?.familyCertification}
                    placeholder="NCh 461"
                  />
                </Field>
                <Field
                  label="Vida útil (meses)"
                  htmlFor="p-fam-life"
                  error={state.fieldErrors?.familyLifespanMonths?.[0] ?? state.fieldErrors?.familyLifespanNotApplicable?.[0]}
                  helper="Prevención marca como vencido el EPP entregado hace más de este tiempo."
                >
                  <div className="space-y-2">
                    <Input
                      id="p-fam-life"
                      type="number"
                      min={1}
                      max={600}
                      step={1}
                      className="w-28"
                      value={general.familyLifespanMonths}
                      disabled={general.familyLifespanNotApplicable}
                      onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, familyLifespanMonths: e.target.value })) }}
                      error={!!state.fieldErrors?.familyLifespanMonths}
                    />
                    <Checkbox
                      id="p-fam-life-na"
                      checked={general.familyLifespanNotApplicable}
                      onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, familyLifespanNotApplicable: e.target.checked })) }}
                      label="Este EPP no vence por diseño"
                    />
                  </div>
                </Field>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Checkbox
                id="p-epp"
                checked={general.isEpp}
                onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, isEpp: e.target.checked })) }}
                label="Es EPP"
              />
              <Checkbox
                id="p-prev"
                checked={general.requiresPrevencion}
                onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, requiresPrevencion: e.target.checked })) }}
                label="Requiere aprobación de Prevención"
              />
              {/* Un servicio se solicita sin precio: su costo se conoce al
                  ejecutarlo y se registra sobre la línea de la OC. */}
              <Checkbox
                id="p-service"
                checked={general.isService}
                onChange={(e) => {
                  markDirty()
                  setGeneral((p) => ({
                    ...p,
                    isService: e.target.checked,
                    // Un servicio no puede exigir colaborador si deja de serlo.
                    requiresWorker: e.target.checked ? p.requiresWorker : false,
                  }))
                }}
                label="Es un servicio (costo pendiente al solicitar)"
              />
              {general.isService && (
                <Field
                  label="Familia de equipos que atiende"
                  htmlFor="p-equipment-kind"
                  helper="Sin espacios ni tildes (monogas, alcotest). Vacío = el servicio no es sobre un equipo."
                  error={state.fieldErrors?.equipmentKind?.[0]}
                  className="mt-1 ml-6 max-w-xs"
                >
                  <Input
                    id="p-equipment-kind"
                    value={general.equipmentKind}
                    onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, equipmentKind: e.target.value })) }}
                    placeholder="monogas"
                  />
                </Field>
              )}
              {general.isService && (
                <Checkbox
                  id="p-worker"
                  checked={general.requiresWorker}
                  onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, requiresWorker: e.target.checked })) }}
                  label="Se solicita para un colaborador concreto"
                  className="ml-6"
                />
              )}
              <Checkbox
                id="p-active"
                checked={general.isActive}
                onChange={(e) => { markDirty(); setGeneral((p) => ({ ...p, isActive: e.target.checked })) }}
                label="Producto activo"
              />
            </div>

            {/* Editor avanzado: inline y no un Sheet anidado — es estado del
                producto que debe enviarse atómicamente con él, y un Sheet
                dentro de otro pelearía con `isDirty`/`closingRef`. */}
            <details className="rounded-(--radius) border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium text-[var(--color-text)]">
                Atributos avanzados
                {submittableAdvAttrs.length > 0 && (
                  <span className="ml-1.5 text-xs font-normal text-[var(--color-text-muted)]">
                    ({submittableAdvAttrs.length})
                  </span>
                )}
              </summary>

              <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                Datos que no generan variantes: un texto libre, una medida, o un conteo
                como el número de dosis. Las tallas y colores se definen en el paso siguiente.
              </p>

              <div className="mt-3 space-y-2">
                {advAttrs.map((attr, index) => {
                  const isDuplicate = attr.name.trim().length > 0
                    && duplicateNames.has(normalizeProductAttributeName(attr.name))
                  return (
                    <div key={index} className="rounded-(--radius-sm) border border-[var(--color-border)] bg-[var(--color-surface)] p-2">
                      <div className="flex flex-wrap items-start gap-2">
                        <div className="min-w-40 flex-1">
                          <Input
                            value={attr.name}
                            onChange={(e) => updateAdvAttr(index, { name: e.target.value })}
                            placeholder="Nombre (ej. Dosis)"
                            aria-label={`Nombre del atributo avanzado ${index + 1}`}
                            error={isDuplicate}
                            className="h-8 text-sm"
                          />
                        </div>
                        <Select
                          value={attr.type}
                          onValueChange={(value) => updateAdvAttr(index, { type: value as AttributeRow["type"] })}
                          disabled={attr.drivesQuantity}
                        >
                          <SelectTrigger className="h-8 w-32 text-sm" aria-label={`Tipo del atributo ${attr.name || index + 1}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {ADVANCED_ATTRIBUTE_TYPES.map((type) => (
                              <SelectItem key={type} value={type}>{ADVANCED_TYPE_LABELS[type]}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <button
                          type="button"
                          onClick={() => removeAdvAttr(index)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-(--radius-sm) text-[var(--color-text-faint)] transition-colors hover:bg-[var(--color-danger-tint)] hover:text-[var(--color-danger)]"
                          aria-label={`Quitar atributo ${attr.name || index + 1}`}
                        >
                          <X size={12} />
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-4">
                        <Checkbox
                          id={`adv-req-${index}`}
                          checked={attr.isRequired}
                          onChange={(e) => updateAdvAttr(index, { isRequired: e.target.checked })}
                          disabled={attr.drivesQuantity}
                          label="Obligatorio"
                        />
                        <Checkbox
                          id={`adv-drv-${index}`}
                          checked={attr.drivesQuantity ?? false}
                          onChange={(e) => toggleAdvDriver(index, e.target.checked)}
                          label="Su valor es la cantidad"
                        />
                      </div>

                      {isDuplicate && (
                        <p className="mt-1.5 text-xs text-[var(--color-danger)]">
                          Ya hay otro atributo con este nombre.
                        </p>
                      )}
                      {attr.drivesQuantity && (
                        <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">
                          La cantidad del ítem se toma de este atributo, así que debe ser un conteo entero y obligatorio.
                        </p>
                      )}
                    </div>
                  )
                })}

                <Button type="button" variant="ghost" size="sm" onClick={addAdvAttr}>
                  + Agregar atributo
                </Button>
              </div>
            </details>
            {/* En "añadir variante" el editor avanzado no aplica: las variantes
                nuevas nacen copiando los atributos no-`select` de la familia. */}
            {isAddVariant && (
              <p className="rounded-(--radius) border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-xs text-[var(--color-text-muted)]">
                Las variantes nuevas heredan los atributos de la familia ({submittableAdvAttrs.length} avanzado{submittableAdvAttrs.length === 1 ? "" : "s"}). Si necesitas cambiarlos, edita la ficha de la familia.
              </p>
            )}
          </FieldGroup>
        )

      case 2:
        return (
          <div className="space-y-4">
            <VariantGenerator
              singleVariant={isEdit}
              lockedAxes={isAddVariant}
              productName={general.name}
              sizeFamilies={sizeFamilies}
              wizAttrs={wizAttrs}
              onSetSizeScale={setSizeScale}
              onToggleAttr={toggleAttrPreset}
              onUpdateAttrValues={updateAttrValues}
              onRemoveAttr={removeAttr}
              variantCount={comboCount > VARIANT_LIMIT ? comboCount : variants.length}
              variantLimit={VARIANT_LIMIT}
              variantWarnAt={VARIANT_WARN_AT}
              onMarkDirty={markDirty}
              existingValuesByAttr={existingValuesByAttr}
              blockedValuesByAttr={blockedValuesByAttr}
              logoLocked={logoLocked}
            />
            {/* En edición el preview no aplica (se guarda una sola variante); en
                alta y en añadir-variante sí, para ver qué se va a crear. */}
            {!isEdit && <VariantPreview
              variants={variants}
              onRemove={removeVariant}
              onMarkDirty={markDirty}
            />}
            {variantPlan.skippedExisting > 0 && (
              <p className="text-xs text-[var(--color-text-muted)]">
                Se omite{variantPlan.skippedExisting === 1 ? "" : "n"} {variantPlan.skippedExisting} combinaci{variantPlan.skippedExisting === 1 ? "ón que ya existe" : "ones que ya existen"} en la familia.
              </p>
            )}
          </div>
        )

      case 3:
        return (
          <FieldGroup className="gap-4">
            <p className="text-sm text-[var(--color-text-muted)]">
              {isEdit
                ? "Asocia un proveedor preferido al producto."
                : isAddVariant
                  ? `Asocia un proveedor a la${variants.length > 1 ? "s" : ""} variante${variants.length > 1 ? "s" : ""} nueva${variants.length > 1 ? "s" : ""}.${variants.length > 1 ? ` Se asignará a las ${variants.length} variantes.` : ""}`
                  : `Asocia un proveedor preferido al producto.${variants.length > 1 ? ` El proveedor se asignará a las ${variants.length} variantes.` : ""}`}
            </p>

            <div className="flex items-center gap-3">
              <Checkbox
                id="p-has-supplier"
                checked={supplier.hasSupplier}
                onChange={(e) => { markDirty(); setSupplier((p) => ({ ...p, hasSupplier: e.target.checked })) }}
                label="Asignar proveedor"
              />
            </div>

            {supplier.hasSupplier && (
              <>
                <Field label="Proveedor" htmlFor="p-supplier" required>
                  <Select
                    value={supplier.supplierId}
                    onValueChange={(v) => { markDirty(); setSupplier((p) => ({ ...p, supplierId: v })) }}
                  >
                    <SelectTrigger id="p-supplier"><SelectValue placeholder="Seleccionar..." /></SelectTrigger>
                    <SelectContent>
                      {allSuppliers.map((s) => (
                        <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="Precio unitario (CLP)" htmlFor="p-unit-price">
                  <Input
                    id="p-unit-price"
                    type="number" min="0" step="1"
                    value={supplier.unitPrice}
                    onChange={(e) => { markDirty(); setSupplier((p) => ({ ...p, unitPrice: e.target.value })) }}
                    placeholder="0"
                    className="font-mono"
                  />
                </Field>

                {variantsWithSupplier.length > 0 && (
                  <FamilyPriceScope
                    id="p-unit-price-family"
                    checked={applySupplierToFamily}
                    onChange={setApplySupplierToFamily}
                    label={`Aplicar el nuevo precio de ${allSuppliers.find((s) => s.id === supplier.supplierId)?.name ?? "este proveedor"} también a ${variantCountLabel(variantsWithSupplier.length)} que se le compran`}
                    variants={variantsWithSupplier}
                  />
                )}

                <Field label="Notas" htmlFor="p-sup-notes">
                  <Input
                    id="p-sup-notes"
                    value={supplier.notes}
                    onChange={(e) => { markDirty(); setSupplier((p) => ({ ...p, notes: e.target.value })) }}
                    placeholder="Tiempo de entrega..."
                  />
                </Field>
              </>
            )}

            {/* Summary */}
            <div className="rounded-(--radius) border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-sm space-y-1">
              <p><span className="text-[var(--color-text-subtle)]">Producto:</span> <span className="font-medium">{general.name}</span></p>
              {variants.length > 1 && (
                <p><span className="text-[var(--color-text-subtle)]">Variantes a crear:</span> <span className="font-medium">{variants.length}</span></p>
              )}
              {editColors.extraColors.length > 0 && (
                <p><span className="text-[var(--color-text-subtle)]">Colores nuevos a crear:</span> <span className="font-medium">{editColors.extraColors.join(", ")}</span></p>
              )}
              {supplier.hasSupplier && supplier.supplierId && (
                <p><span className="text-[var(--color-text-subtle)]">Proveedor:</span> <span className="font-medium">{allSuppliers.find((s) => s.id === supplier.supplierId)?.name ?? supplier.supplierId}</span></p>
              )}
            </div>
          </FieldGroup>
        )
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  // Mismo trato que el resto del admin: «Editar X» con el registro de subtítulo. El subtítulo del alta es el mismo en el
  // diálogo y en la página /nuevo (`NEW_PRODUCT_DESCRIPTION`).
  const title = isEdit
    ? "Editar producto"
    : isAddVariant
      ? "Añadir variante"
      : "Nuevo producto"
  const description = isEdit
    ? `${editProduct!.name} · SKU ${editProduct!.sku}`
    : isAddVariant
      ? `Familia ${family?.canonicalName ?? ""}. Crea una talla, color u otra variante con stock propio.`
      : NEW_PRODUCT_DESCRIPTION

  const formContent = (
    <form action={formAction} onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
      {/* Header: variant-dependent */}
      {variant !== "embedded" && (
        <SheetHeader>
          <div>
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>{description}</SheetDescription>
          </div>
          <SheetCloseButton />
        </SheetHeader>
      )}

      <SheetBody className={variant === "embedded" ? "overflow-visible px-5 py-5 md:px-6" : undefined}>
          {/* Hidden fields for formAction-based submit (edit + single create) */}
        {isEdit && <input type="hidden" name="id" value={editProduct!.id} />}
        <input type="hidden" name="name" value={general.name} />
        <input type="hidden" name="description" value={general.description} />
        <input type="hidden" name="categoryId" value={general.categoryId} />
        {/* Sólo sin familia: con familia, la ficha se edita en Familias EPP. */}
        {general.isEpp && !familyFicha && (
          <>
            <input type="hidden" name="familyCertification" value={general.familyCertification} />
            <input type="hidden" name="familyLifespanMonths" value={general.familyLifespanNotApplicable ? "" : general.familyLifespanMonths} />
            {general.familyLifespanNotApplicable && <input type="hidden" name="familyLifespanNotApplicable" value="on" />}
          </>
        )}
        <input type="hidden" name="unitOfMeasure" value={general.unitOfMeasure} />
        <input type="hidden" name="referencePrice" value={general.referencePrice} />
        {referencePriceChanged && applyReferenceToFamily && <input type="hidden" name="applyReferencePriceToFamily" value="on" />}
        {variantsWithSupplier.length > 0 && applySupplierToFamily && <input type="hidden" name="applySupplierPriceToFamily" value="on" />}
        <input type="hidden" name="notes" value={general.notes} />
        {general.isEpp && <input type="hidden" name="isEpp" value="on" />}
        {general.requiresPrevencion && <input type="hidden" name="requiresPrevencion" value="on" />}
        {general.isService && <input type="hidden" name="isService" value="on" />}
        {general.isService && general.requiresWorker && <input type="hidden" name="requiresWorker" value="on" />}
        {general.isService && <input type="hidden" name="equipmentKind" value={general.equipmentKind} />}
        {general.isActive && <input type="hidden" name="isActive" value="on" />}
        {/* Edit mode merges the wizard's `select`-only editor back into the
            product's full attribute set (mergeEditAttributes) so a non-select
            attribute — e.g. an `integer` quantity driver — survives a save
            instead of being silently converted to `select`. */}
        {/* Los `select` salen del paso 2 y todo lo demás del editor avanzado;
            en alta se concatenan, en edición los une `mergeEditAttributes`
            conservando id y sortOrder de los que ya existían. */}
        <input type="hidden" name="attributesJson" value={JSON.stringify(
          isEdit
            ? mergeEditAttributes(editProduct!.attributes, editColors.own, advAttrs, { name: general.name, isEpp: general.isEpp })
            : [
              ...buildSingleVariantAttributes(wizAttrs, variants[0]),
              ...submittableAdvAttrs.map((a, i) => ({ ...a, sortOrder: wizAttrs.length + i })),
            ]
        )} />
        <input type="hidden" name="suppliersJson" value={JSON.stringify(
          buildSuppliersForSubmit(supplier, otherSuppliersState)
        )} />

        {/* Step indicator (hidden on edit, since it's not a step flow) */}
        {!isEdit && <StepIndicator currentStep={step} />}
        {isEdit && (
          <nav aria-label="Secciones del producto" className="mb-4 flex gap-2">
            {([1, 2, 3] as const).map((number) => (
              <Button key={number} type="button" variant={step === number ? "primary" : "secondary"}
                aria-current={step === number ? "step" : undefined}
                onClick={() => setStep(number)}>{WIZARD_STEP_LABELS[number]}</Button>
            ))}
          </nav>
        )}
        {!state.ok && state.fieldErrors && (
          <p role="alert" className="mb-4 text-sm text-[var(--color-danger)]">
            {Object.values(state.fieldErrors).flat().join(". ")}
          </p>
        )}

        {stepError && (
          <p className="mb-4 text-sm text-[var(--color-danger)]">{stepError}</p>
        )}

        {state.message && !state.ok && !state.fieldErrors && (
          <p className="mb-4 text-sm text-[var(--color-danger)]">{state.message}</p>
        )}

        {/* Step content with direction-aware animation */}
        <div
          key={step}
          className={getStepAnimationClass(stepDirection)}
        >
          {renderStepContent()}
        </div>
      </SheetBody>

      {/* Footer */}
      <SheetFooter className={variant === "embedded" ? "bg-[var(--color-surface-2)]" : undefined}>
        {isEdit ? (
          <>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <SubmitButton
              label={editColors.extraColors.length > 0
                ? `Guardar y crear ${editColors.extraColors.length} color${editColors.extraColors.length === 1 ? "" : "es"}`
                : "Guardar cambios"}
              loadingLabel="Guardando..."
            />
          </>
        ) : step === 1 ? (
          <>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="button" onClick={nextStep}>
              Siguiente <ArrowRight size={14} className="ml-1" />
            </Button>
          </>
        ) : step < 3 ? (
          <>
            <Button type="button" variant="ghost" onClick={prevStep}>
              <ArrowLeft size={14} className="mr-1" /> Anterior
            </Button>
            {/* `key` distinto del botón de envío del paso 3: sin él React
                reconcilia los dos en el MISMO nodo del DOM y sólo le cambia el
                `type`. Como eso ocurre dentro del propio click de «Siguiente»,
                el botón ya era `type="submit"` cuando llegaba el `mouseup` y el
                navegador enviaba el formulario: al entrar al paso 3 se creaban
                los productos solos y el paso de proveedor no se podía usar. */}
            <Button key="wizard-next" type="button" onClick={nextStep}>
              Siguiente <ArrowRight size={14} className="ml-1" />
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="ghost" onClick={prevStep}>
              <ArrowLeft size={14} className="mr-1" /> Anterior
            </Button>
            {variants.length > 1 || isAddVariant ? (
              <Button key="wizard-submit-batch" type="submit" disabled={batchPending || variants.length === 0}>
                {batchPending
                  ? "Creando..."
                  : isAddVariant
                    ? `Crear ${variants.length} variante${variants.length === 1 ? "" : "s"}`
                    : `Crear ${variants.length} productos`}
              </Button>
            ) : (
              <SubmitButton key="wizard-submit-single" label="Crear producto" loadingLabel="Creando..." />
            )}
          </>
        )}
      </SheetFooter>
    </form>
  )

  if (variant === "embedded") return formContent

  return (
    <>
      <Sheet open={open} onOpenChange={(v) => { if (!v) handleClose() }}>
        <SheetContent className="sm:max-w-xl" stableHeight>{formContent}</SheetContent>
      </Sheet>

      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="¿Descartar producto sin guardar?"
        description="Los datos que has ingresado se perderán si cierras este formulario."
        confirmLabel="Descartar"
        cancelLabel="Seguir editando"
        variant="warning"
        onConfirm={() => {
          closingRef.current = true
          setConfirmClose(false)
          onClose()
        }}
      />
    </>
  )
}

/** Precio escrito en un input numérico; vacío es «sin precio». */
function priceFromInput(value: string): number | null {
  if (value.trim() === "") return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : null
}

/** Precio guardado de la variante con ese proveedor, o `null` si no lo tenía. */
function savedSupplierPrice(product: ProductForEdit, supplierId: string): number | null {
  const saved = product.suppliers.find((s) => s.supplierId === supplierId)
  return saved ? priceFromInput(saved.unitPrice) : null
}

function variantCountLabel(count: number) {
  return count === 1 ? "la otra variante" : `las otras ${count} variantes`
}

/** Hasta cuántas variantes se nombran antes de resumir con «y N más». */
const FAMILY_SCOPE_NAMED = 8

/**
 * Casilla «aplicar a toda la familia» bajo un precio que cambió, con las
 * variantes que alcanzaría: quien edita ve a qué tallas llega el cambio antes
 * de guardar.
 */
function FamilyPriceScope({ id, checked, onChange, label, variants }: {
  id: string
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  variants: NonNullable<ProductForEdit["familyVariants"]>
}) {
  const named = variants.slice(0, FAMILY_SCOPE_NAMED)
    .map((v) => (v.isActive ? v.label : `${v.label} (inactiva)`))
  const rest = variants.length - named.length
  return (
    <div className="-mt-1 rounded-(--radius) bg-(--color-surface-2) px-3 py-2">
      <Checkbox id={id} checked={checked} onChange={(e) => onChange(e.target.checked)} label={label} />
      <p className="mt-1 ml-6 text-xs text-[var(--color-text-muted)]">
        {named.join(", ")}{rest > 0 ? ` y ${rest} más` : ""}
      </p>
    </div>
  )
}

/** La ficha de la familia, sin editar: se cambia en Productos → Familias EPP. */
function FamilyFichaSummary({ ficha }: { ficha: ProductFamilyFicha }) {
  const lifespan = ficha.lifespanNotApplicable
    ? "No vence por diseño"
    : ficha.lifespanMonths != null
      ? `${ficha.lifespanMonths} ${ficha.lifespanMonths === 1 ? "mes" : "meses"}`
      : null
  return (
    <section
      aria-label="Ficha de la familia EPP"
      className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3"
    >
      <p className="text-sm text-[var(--color-text-muted)]">
        Común a todas las tallas y colores de <span className="font-medium text-[var(--color-text)]">{ficha.canonicalName}</span>.
      </p>
      <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div className="flex gap-2">
          <dt className="text-[var(--color-text-subtle)]">Certificación</dt>
          <dd className="text-[var(--color-text)]">{ficha.certification || "Sin definir"}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-[var(--color-text-subtle)]">Vida útil</dt>
          <dd className="text-[var(--color-text)]">{lifespan ?? "Sin definir"}</dd>
        </div>
      </dl>
      <Link
        href="/admin/productos/familias"
        className="mt-2 inline-block text-sm font-medium text-[var(--color-primary)] underline"
      >
        Editar en Familias EPP
      </Link>
    </section>
  )
}
