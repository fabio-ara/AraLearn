import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const sourceRoot = process.cwd();
const edgeRuntimeRoot = path.join(
  sourceRoot,
  "supabase",
  "functions",
  "_shared",
  "aralearn",
  "runtime"
);

const fixedFiles = [
  ["src/core/exerciseOptions.js", "core/exerciseOptions.js"],
  ["src/core/validation.js", "core/validation.js"],
  ["src/domain/aralearnProject.js", "domain/aralearnProject.js"],
  ["src/domain/courseAnchoredAnnotations.js", "domain/courseAnchoredAnnotations.js"],
  ["src/domain/courseAuthoringAnalytics.js", "domain/courseAuthoringAnalytics.js"],
  ["src/domain/courseAuthoringBasis.js", "domain/courseAuthoringBasis.js"],
  ["src/domain/courseAuthoringComparison.js", "domain/courseAuthoringComparison.js"],
  ["src/domain/courseAuthoringParts.js", "domain/courseAuthoringParts.js"],
  ["src/domain/courseDesignParameters.js", "domain/courseDesignParameters.js"],
  ["src/domain/courseAuthoringRoute.js", "domain/courseAuthoringRoute.js"],
  ["src/domain/authoringProfiles.js", "domain/authoringProfiles.js"],
  ["src/domain/authoringProcessPreferences.js", "domain/authoringProcessPreferences.js"],
    ["src/domain/courseContentReview.js", "domain/courseContentReview.js"],
    ["src/domain/courseEditorialProvenance.js", "domain/courseEditorialProvenance.js"],
  ["src/domain/courseContentInspection.js", "domain/courseContentInspection.js"],
  ["src/domain/courseLearnerView.js", "domain/courseLearnerView.js"],
  ["src/domain/courseLearnerPass.js", "domain/courseLearnerPass.js"],
  ["src/domain/courseInspectionTriage.js", "domain/courseInspectionTriage.js"],
  ["src/domain/coursePedagogicalAudit.js", "domain/coursePedagogicalAudit.js"],
  ["src/domain/courseCurricularMapSlices.js", "domain/courseCurricularMapSlices.js"],
  ["src/domain/appliedExplanationBasis.js", "domain/appliedExplanationBasis.js"],
  ["src/domain/coursePracticeDistribution.js", "domain/coursePracticeDistribution.js"],
  ["src/domain/coursePracticeAuthoring.js", "domain/coursePracticeAuthoring.js"],
  ["src/domain/courseEntities.js", "domain/courseEntities.js"],
  ["src/domain/courseExplanation.js", "domain/courseExplanation.js"],
  ["src/domain/courseExplanationReconciliation.js", "domain/courseExplanationReconciliation.js"],
  ["src/domain/courseComposition.js", "domain/courseComposition.js"],
  ["src/domain/courseCopy.js", "domain/courseCopy.js"],
  ["src/domain/identifiers.js", "domain/identifiers.js"],
  ["src/domain/courseSources.js", "domain/courseSources.js"],
  ["src/domain/courseSourceOccurrences.js", "domain/courseSourceOccurrences.js"],
  ["src/domain/courseMedia.js", "domain/courseMedia.js"],
  ["src/domain/formulaExpression.js", "domain/formulaExpression.js"],
  ["src/flowchart/flowchartStructure.js", "flowchart/flowchartStructure.js"],
  ["src/resources/kernel/manualTextMarkers.js", "resources/kernel/manualTextMarkers.js"],
  ["src/resources/kernel/packageRegistry.js", "resources/kernel/packageRegistry.js"],
  ["src/resources/kernel/schemaValidation.js", "resources/kernel/schemaValidation.js"],
  ["src/resources/kernel/studyUnitEnvelope.js", "resources/kernel/studyUnitEnvelope.js"],
  ["src/resources/studySupport.js", "resources/studySupport.js"]
];

async function listJavaScriptFiles(relativeRoot) {
  const absoluteRoot = path.join(sourceRoot, relativeRoot);
  const entries = await readdir(absoluteRoot, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".js"))
    .map((entry) => {
      const sourceRelativePath = path.relative(sourceRoot, path.join(entry.parentPath, entry.name));
      const targetRelativePath = path.relative(path.join(sourceRoot, "src"), path.join(entry.parentPath, entry.name));
      return [sourceRelativePath, targetRelativePath];
    });
}

const files = [
  ...fixedFiles,
  ...(await listJavaScriptFiles("src/resources/catalog")),
  ...(await listJavaScriptFiles("src/resources/sdk")),
  ...(await listJavaScriptFiles("src/resources/packages"))
];

const checkOnly = process.argv.includes("--check");
const divergent = [];
const expectedTargets = new Set(
  files.map(([, targetRelativePath]) => path.normalize(targetRelativePath))
);

for (const [sourceRelativePath, targetRelativePath] of files) {
  const sourcePath = path.join(sourceRoot, sourceRelativePath);
  const targetPath = path.join(edgeRuntimeRoot, targetRelativePath);
  const source = await readFile(sourcePath, "utf8");
  const target = await readFile(targetPath, "utf8").catch(() => null);
  if (target === source) continue;
  divergent.push(targetRelativePath);
  if (!checkOnly) {
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, source, "utf8");
  }
}

{
  const mirroredEntries = await readdir(edgeRuntimeRoot, {
    recursive: true,
    withFileTypes: true
  });
  for (const entry of mirroredEntries) {
    if (!entry.isFile() || !entry.name.endsWith(".js")) continue;
    const targetPath = path.resolve(entry.parentPath, entry.name);
    const managedRelativePath = path.relative(edgeRuntimeRoot, targetPath);
    if (
      managedRelativePath === ".."
      || managedRelativePath.startsWith(`..${path.sep}`)
      || path.isAbsolute(managedRelativePath)
    ) {
      throw new Error(`Arquivo fora da árvore Edge gerenciada: ${targetPath}.`);
    }
    const targetRelativePath = path.relative(edgeRuntimeRoot, targetPath);
    if (expectedTargets.has(targetRelativePath)) continue;
    divergent.push(targetRelativePath);
    if (!checkOnly) await rm(targetPath);
  }
}

if (checkOnly && divergent.length) {
  throw new Error(
    `Espelho Edge divergente do registro canônico: ${divergent.join(", ")}.`
  );
}

if (!checkOnly) {
  console.log(`Runtime Edge sincronizado: ${files.length} arquivos.`);
}
