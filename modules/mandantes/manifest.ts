import type { ModuleManifest } from "@/modules/manifest-types"

/**
 * Mandantes: lo que Chome le muestra y le entrega a cada mandante. Referencia: `docs/mandantes/diseno.md`.
 *
 * El módulo tiene dos lados. Éste es el de Chome (`/mandantes`): ver lo mismo que ve el mandante, publicarle informes e
 * invitar a su gente. El otro es el portal (`/portal`), que no lleva permisos: a él entra quien tiene una cuenta ligada a
 * un mandante (`lib/auth/client-portal.ts`), y nadie más.
 *
 * `mandantes:manage_access` le abre la plataforma a alguien de otra empresa, que además ve todos los contratos de su
 * mandante: exige un rol global, no sólo el permiso, y sólo lo concede un administrador.
 *
 * `mandantes:configure` decide qué datos salen a otra empresa. Alcanza a un mandante sólo si todos sus contratos están en
 * las faenas de quien lo usa; también lo concede sólo un administrador.
 */
export const mandantesModule = {
  id: "mandantes",
  permissions: [
    "mandantes:view",
    "mandantes:publish",
    "mandantes:manage_access",
    "mandantes:configure",
  ] as const,

  permissionMeta: {
    "mandantes:view":          { id: "p-mdt-view",    description: "Ver los mandantes de sus faenas, lo que ven en su portal y sus informes" },
    "mandantes:publish":       { id: "p-mdt-publish", description: "Subir informes al portal de los mandantes de sus faenas y retirarlos" },
    "mandantes:manage_access": { id: "p-mdt-access",  description: "Invitar a personas de un mandante al portal y quitarles el acceso" },
    "mandantes:configure":     { id: "p-mdt-config",  description: "Definir qué información ve cada mandante en su portal" },
  },

  nav: [
    {
      areaId: "mandantes",
      items: [
        {
          label:       "Mandantes",
          href:        "/mandantes",
          iconName:    "Handshake",
          permissions: ["mandantes:view"],
        },
      ],
    },
  ],

  defaultGrants: [
    { roleSlug: "jefa_chome", permission: "mandantes:view" },
    { roleSlug: "jefa_chome", permission: "mandantes:publish" },
    { roleSlug: "jefa_chome", permission: "mandantes:manage_access" },
    { roleSlug: "jefa_chome", permission: "mandantes:configure" },
    { roleSlug: "subgerente_operaciones", permission: "mandantes:view" },
    // El administrador de contrato es quien responde ante el mandante en su faena.
    { roleSlug: "admin_contrato", permission: "mandantes:view" },
    { roleSlug: "admin_contrato", permission: "mandantes:publish" },
    { roleSlug: "admin_contrato", permission: "mandantes:configure" },
  ],
} as const satisfies ModuleManifest
