import type { ModuleManifest } from "@/modules/manifest-types"

/**
 * Recursos Humanos: ficha, contratos, vacaciones, permisos, licencias y documentos de cada trabajador, y el
 * traslado de esos datos desde Talana. Referencia: `docs/rrhh/contrato.md`.
 *
 * `rrhh:self:use` lo tienen todos los roles: abre `/mi`, donde cada persona ve LO SUYO. No da acceso a nadie más.
 * Ser jefatura de alguien no es un permiso: lo dice la ficha de esa persona (`hr_people.manager_*`), y con eso
 * basta para ver y resolver las ausencias de su equipo.
 *
 * `rrhh:absences:approve` va acotado a las faenas de la cuenta y no muestra el tipo de una ausencia de salud: eso
 * exige `rrhh:health:view`.
 */
const ALL_ROLES = [
  "administrador", "jefa_chome", "secretaria", "prevencionista", "solicitante_faena", "prevencionista_faena",
  "jefe_mantencion", "conductor_lider", "admin_contrato", "jefe_terreno", "supervisor_terreno", "cphs",
  "gerente_legal_rrhh", "subgerente_operaciones", "mecanico", "supervisor_mantencion", "aprobador_np", "tecnico_ti",
  "trabajador",
] as const

export const rrhhModule = {
  id: "rrhh",
  permissions: [
    "rrhh:self:use",
    "rrhh:absences:approve",
    "rrhh:absences:manage",
    "rrhh:health:view",
    "rrhh:people:manage",
    "rrhh:documents:view",
    "rrhh:transfer:manage",
  ] as const,

  permissionMeta: {
    "rrhh:self:use":         { id: "p-rrhh-self", description: "Ver sus vacaciones, permisos, documentos y datos, y pedir ausencias desde el teléfono" },
    "rrhh:absences:approve": { id: "p-rrhh-abs-approve", description: "Ver las ausencias de sus faenas y resolver las que no tienen jefatura directa" },
    "rrhh:absences:manage":  { id: "p-rrhh-abs-manage", description: "Registrar, corregir, resolver y anular ausencias de cualquier persona, y ajustar saldos de vacaciones" },
    "rrhh:health:view":      { id: "p-rrhh-health", description: "Ver que una ausencia es una licencia médica o maternal" },
    "rrhh:people:manage":    { id: "p-rrhh-people", description: "Ver y corregir la ficha y los contratos de los trabajadores, e invitarlos a la plataforma" },
    "rrhh:documents:view":   { id: "p-rrhh-docs", description: "Abrir y subir los documentos laborales de los trabajadores; cada lectura queda registrada" },
    "rrhh:transfer:manage":  { id: "p-rrhh-transfer", description: "Trasladar los datos desde Talana, abrir faenas en Chome y seguir los envíos a Talana" },
  },

  nav: [
    {
      areaId: "rrhh",
      items: [
        {
          label: "Personas",
          href: "/rrhh",
          iconName: "IdentificationCard",
          permissions: ["rrhh:people:manage"],
        },
        {
          // Con `approve` se ven sólo las faenas propias; el tipo de una licencia, sólo con `rrhh:health:view`.
          label: "Ausencias",
          href: "/rrhh/ausencias",
          iconName: "CalendarCheck",
          permissions: ["rrhh:absences:manage", "rrhh:absences:approve"],
        },
        {
          label: "Traslado desde Talana",
          href: "/rrhh/traslado",
          iconName: "ArrowsLeftRight",
          permissions: ["rrhh:transfer:manage"],
        },
      ],
    },
  ],

  defaultGrants: [
    ...ALL_ROLES.map((roleSlug) => ({ roleSlug, permission: "rrhh:self:use" })),
    { roleSlug: "admin_contrato", permission: "rrhh:absences:approve" },
    { roleSlug: "gerente_legal_rrhh", permission: "rrhh:absences:approve" },
    { roleSlug: "gerente_legal_rrhh", permission: "rrhh:absences:manage" },
    { roleSlug: "gerente_legal_rrhh", permission: "rrhh:health:view" },
    { roleSlug: "gerente_legal_rrhh", permission: "rrhh:people:manage" },
    { roleSlug: "gerente_legal_rrhh", permission: "rrhh:documents:view" },
    { roleSlug: "gerente_legal_rrhh", permission: "rrhh:transfer:manage" },
  ],
} satisfies ModuleManifest
