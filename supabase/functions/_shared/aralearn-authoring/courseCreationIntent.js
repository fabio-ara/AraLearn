import { AuthoringApiError } from "./errors.js";

const COURSE_CREATION_GENERATION =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function isCourseCreationGeneration(value) {
  return typeof value === "string" && COURSE_CREATION_GENERATION.test(value);
}

// Contas sem corte devolvem null e seguem a criação direta normal. Contas com
// corte devolvem a geração corrente que precisa acompanhar a intenção confirmada.
export async function readCourseCreationGeneration({ adapter, principal, deadlineAt }) {
  if (typeof adapter?.getCourseCreationGeneration !== "function") {
    throw new AuthoringApiError(503, "course_service_unavailable",
      "Não foi possível conferir a política de criação de cursos.");
  }
  const generation = await adapter.getCourseCreationGeneration({ principal, deadlineAt });
  if (generation === null) return null;
  if (!isCourseCreationGeneration(generation)) {
    throw new AuthoringApiError(503, "invalid_course_creation_generation",
      "Não foi possível iniciar um pedido de curso.");
  }
  return generation;
}
