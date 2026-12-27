/** Textos de RR. HH. sin dependencias: los importan componentes cliente que no necesitan los esquemas ni zod. */

export const HR_TEXT_MAX = 500

/** El traslado puede dejar un contacto tapado (`a•••@gmail.com`, `+569••••4321`): se deja como está o se escribe completo. */
export const isMaskedContact = (value: string) => value.includes("•")
