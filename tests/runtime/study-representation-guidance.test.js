import assert from "node:assert/strict";
import test from "node:test";
import { courseDesignFixture } from "../helpers/courseDesignFixture.js";
import { normalizeCourseDesignCommand } from "../../src/domain/courseDesignParameters.js";
import { newStudySupports, addedSequenceSupports, addedUnitSupports, rememberStudySupports }
  from "../../src/study/studyRepresentationGuidance.js";

const courseId = "10000000-0000-4000-8000-000000000001";
const microsequenceId = "chapter";
const selection = { courseId, microsequenceId, moduleId: "mod", lessonId: "lesson", studyUnitId: "unit" };
const diagram = { package: "aralearn.resource.entity_relationship", version: "1.0.0", data: { prompt: "privado" } };
const paragraph = { package: "aralearn.resource.paragraph", version: "1.0.0" };
const original = { id: "unit", content: [paragraph], feedback: [diagram] };
const changed = { id: "unit", content: [paragraph, diagram] };
function project(units) {
  return { courses: [{ id: courseId, modules: [{ lessons: [{
    microsequences: [{ id: microsequenceId, studyUnits: units }]
  }] }] }] };
}
const references = ["aralearn.resource.entity_relationship@1.0.0"];

test("o apoio novo vem da composição aprovada no percurso certo e ignora o retorno", () => {
  assert.deepEqual(newStudySupports([original], [changed]), references);
  assert.deepEqual(addedUnitSupports(project([original]), {
    courseId, didacticMicrosequenceId: microsequenceId, studyUnitId: "unit", studyUnit: changed
  }), references);
  assert.deepEqual(addedSequenceSupports({ courseId, selection, scope: "didactic_microsequence",
    originalProject: project([original]), proposedProject: project([original, changed]) }), references);
  assert.deepEqual(newStudySupports([changed], [changed]), []);
});

test("a orientação automática usa a revisão confirmada e só a microssequência aprovada", async () => {
  const scope = { kind: "didactic_microsequence", ref: microsequenceId };
  const design = courseDesignFixture(selection, { scope: scope.kind, revision: 6 });
  const writes = [];
  const controller = {
    async loadCourseDesign(id, requested) {
      assert.equal(id, courseId);
      assert.deepEqual(requested.scope, scope);
      return design;
    },
    api: { async mutateCourseDesign(value) {
      writes.push(value);
      normalizeCourseDesignCommand(value.designCommand);
      return { courseId, requestId: value.requestId, courseRevision: 7 };
    } }
  };
  const request = { controller, courseId, microsequenceId, references, revision: 6, chapter: true,
    requestId: () => "real-request-id" };
  assert.deepEqual(await rememberStudySupports(request), { revision: 7, guidancePending: false });
  const { expectedRevision, designCommand } = writes[0];
  assert.equal(expectedRevision, 6);
  assert.equal(designCommand.type, "set_guidance");
  assert.deepEqual(designCommand.scope, scope);
  assert.match(designCommand.guidance, /Explicação.*entity_relationship@1\.0\.0/u);
  assert.doesNotMatch(designCommand.guidance, /privado/u);
  design.guidance.localAssignment = designCommand;
  assert.equal((await rememberStudySupports(request)).guidancePending, false);
  design.guidance.localAssignment = { origin: "author", guidance: "Manter a sequência." };
  assert.equal((await rememberStudySupports(request)).guidancePending, true);
  design.guidance.localAssignment = null;
  design.courseRevision = 9;
  assert.equal((await rememberStudySupports(request)).guidancePending, true);
  assert.equal(writes.length, 1);
  controller.loadCourseDesign = async () => { throw new Error("Sem conexão"); };
  assert.deepEqual(await rememberStudySupports(request), { revision: 6, guidancePending: true });
});
