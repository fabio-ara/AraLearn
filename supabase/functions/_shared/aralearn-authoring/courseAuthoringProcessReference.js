import { AuthoringApiError } from "./errors.js";
import { sha256Hex } from "./security.js";
import { canonicalAuthoringValue } from "../aralearn/runtime/domain/courseAuthoringBasis.js";
import { normalizeCourseDesignRead } from "../aralearn/runtime/domain/courseDesignParameters.js";

export const AUTHORING_PROCESS_REFERENCE_SCHEMA = {
  type: "string", pattern: "^mandato-v2:[a-f0-9]{64}$",
  description: "Reutilize a referência do mandato vigente neste curso. Uma mudança nas condições exige nova leitura."
};

// O identificador apenas vincula a continuação às condições relidas.
// A autorização de acesso e a aprovação humana são verificadas separadamente.
export async function resolveCourseMandate({ principal, courseDesign, processReference, autonomous }) {
  const design = normalizeCourseDesignRead(courseDesign);
  const conditions = design.parameters.flatMap(({ parameterId, effectiveAssignment }) =>
    effectiveAssignment.sourceScope ? [{ parameterId, effectiveAssignment }] : []);
  const conflicts = design.parameters.flatMap(({ parameterId, conflicts }) =>
    conflicts.map(item => ({ parameterId, ...item })));
  const reference = async (automatic) => "mandato-v2:" + await sha256Hex(canonicalAuthoringValue({
    actor: principal.actorId, course: design.courseId, conditions, automatic
  }));
  let automatic = autonomous;
  if (processReference !== null) {
    if (autonomous || !principal.actorId) throw new AuthoringApiError(422, "invalid_authoring_process_reference",
      "Informe apenas o mandato em vigor ou a autorização expressa para um novo mandato.");
    automatic = processReference === await reference(true);
    if (!automatic && processReference !== await reference(false)) {
      throw new AuthoringApiError(409, "invalid_authoring_process_reference",
        "O mandato não corresponde a esta conta, curso e condições. Retome a leitura do curso.");
    }
  }
  return {
    processoCorrente: { pontosDeRevisao: automatic ? [] : ["curricular_map", "explanation", "study_unit"] },
    ...(conflicts.length ? { conflitos: conflicts } : { referenciaProcesso: await reference(automatic) }),
    exigeConciliacao: conflicts.length > 0
  };
}
