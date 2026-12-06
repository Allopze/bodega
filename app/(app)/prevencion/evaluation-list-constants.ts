/**
 * Trabajadores por página en la lista de Evaluaciones SST. La comparten el
 * servidor (que corta la consulta) y la tabla de la pantalla, para que el
 * paginador no parta la página del servidor en dos.
 */
export const EVALUATIONS_PAGE_SIZE = 50
