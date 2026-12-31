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
 */
export const mandantesModule = {
  id: "mandantes",
  permissions: [
    "mandantes:view",
    "mandantes:publish",
    "mandantes:manage_access",
  ] as const,

  permissionMeta: {
    "mandantes:view":          { id: "p-mdt-view",    description: "Ver los mandantes de sus faenas, lo que ven en su portal y los informes publicados" },
    "mandantes:publish":       { id: "p-mdt-publish", description: "Publicar informes a los mandantes de sus faenas y retirarlos" },
    "mandantes:manage_access": { id: "p-mdt-access",  description: "Invitar a personas de un mandante al portal y quitarles el acceso" },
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
    { roleSlug: "subgerente_operaciones", permission: "mandantes:view" },
    // El administrador de contrato es quien responde ante el mandante en su faena.
    { roleSlug: "admin_contrato", permission: "mandantes:view" },
    { roleSlug: "admin_contrato", permission: "mandantes:publish" },
  ],
} as const satisfies ModuleManifest
