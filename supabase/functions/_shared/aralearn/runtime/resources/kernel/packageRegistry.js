import { validatePackageSchema } from "./schemaValidation.js";
import {
  inferAcademicTaxonomy,
  validateAcademicTaxonomy
} from "../catalog/vocabularies.js";
import { instrumentPackageManualTextTargets } from "./manualTextMarkers.js";
import { accessibleDelimitedTexText, hydrateMathExpression, validateTexDelimitedText } from "../sdk/mathExpression.js";

const PACKAGE_ID_PATTERN = /^aralearn\.(?:resource|response)\.[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u;
const PACKAGE_VERSION_PATTERN = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;
const PACKAGE_SLOTS = Object.freeze(["content", "response", "feedback"]);
const PRACTICE_MODES = Object.freeze([
  "exposition",
  "gap",
  "typing",
  "selection",
  "ordering",
  "classification"
]);

// Notação literal: código e terminal conservam os bytes autorais, sem interpretar TeX
// nem na validação nem na projeção textual.
const LITERAL_NOTATION_PACKAGES = Object.freeze(["aralearn.resource.code", "aralearn.resource.terminal_session"]);
function clone(value) {
  return structuredClone(value);
}

function freezeClone(value) {
  return Object.freeze(clone(value));
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function readPath(root, path) {
  return (String(path || "").match(/[^.[\]]+|\[(\d+)\]/gu) || [])
    .map((segment) => segment.startsWith("[") ? Number(segment.slice(1, -1)) : segment)
    .reduce((current, segment) => current?.[segment], root);
}

function validatePracticeTargets(definition, data) {
  const normalizedData = definition.normalize(clone(data));
  const targets = definition.practiceTargets(normalizedData);
  if (!Array.isArray(targets)) {
    return [`${definition.manifest.id}.practiceTargets() precisa devolver uma lista.`];
  }
  return targets.flatMap((target, index) => {
    const errors = [];
    const modes = Array.isArray(target?.modes) ? target.modes : [];
    if (!text(target?.path) || !text(target?.label)) {
      errors.push(`${definition.manifest.id}.practiceTargets()[${index}] precisa de path e label.`);
    }
    if (!modes.length || modes.some((mode) => !["gap", "typing", "ordering"].includes(mode))) {
      errors.push(`${definition.manifest.id}.practiceTargets()[${index}] declara modo inválido.`);
    }
    if (target?.preserveReference !== undefined && target.preserveReference !== true) {
      errors.push(`${definition.manifest.id}.practiceTargets()[${index}].preserveReference precisa ser true quando declarado.`);
    }
    if (typeof readPath(normalizedData, target?.path) !== "string") {
      errors.push(`${definition.manifest.id}.practiceTargets()[${index}] não aponta para campo textual.`);
    }
    return errors;
  });
}

function resolvedPracticeTargets(definition, data) {
  const normalizedData = definition.normalize(clone(data));
  const targets = definition.practiceTargets(normalizedData);
  return Array.isArray(targets)
    ? targets.filter((target) => text(readPath(normalizedData, target?.path)))
    : [];
}

function assertNonEmptyList(value, label) {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => !text(item))) {
    throw new TypeError(`${label} precisa ser uma lista não vazia de textos.`);
  }
}

function assertAcademicManifest(manifest) {
  const academic = manifest.academic;
  if (!academic || typeof academic !== "object" || Array.isArray(academic)) {
    throw new TypeError(`${manifest.id}.manifest precisa de academic.`);
  }
  for (const field of [
    "domains",
    "knowledgeObjects",
    "conventions",
    "appropriateWhen",
    "avoidWhen",
    "technologies",
    "practiceModes"
  ]) {
    assertNonEmptyList(academic[field], `${manifest.id}.manifest.academic.${field}`);
  }
  if (academic.practiceModes.some((mode) => !PRACTICE_MODES.includes(mode))) {
    throw new TypeError(`${manifest.id} declara modalidade de prática desconhecida.`);
  }
  const authoring = academic.authoring;
  if (!authoring || typeof authoring !== "object" || Array.isArray(authoring) ||
      authoring.aiSelection !== true || authoring.manualTextEditing !== true ||
      authoring.structureEditing !== false) {
    throw new TypeError(
      `${manifest.id}.manifest.academic.authoring precisa habilitar seleção por IA e edição textual, sem edição estrutural.`
    );
  }
  if (manifest.slots.includes("content") && !academic.practiceModes.includes("exposition")) {
    throw new TypeError(`${manifest.id} precisa declarar exposição em practiceModes.`);
  }
  const taxonomyErrors = validateAcademicTaxonomy(
    academic.taxonomy,
    `${manifest.id}.manifest.academic.taxonomy`
  );
  if (taxonomyErrors.length) throw new TypeError(taxonomyErrors.join(" "));
}

export function assertPackageDefinition(definition) {
  if (!definition || typeof definition !== "object" || Array.isArray(definition)) {
    throw new TypeError("Package precisa ser um objeto.");
  }
  const manifest = definition.manifest;
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new TypeError("Package precisa de manifest.");
  }
  if (!PACKAGE_ID_PATTERN.test(text(manifest.id))) {
    throw new TypeError(`Package id inválido: ${manifest.id || "ausente"}.`);
  }
  if (!PACKAGE_VERSION_PATTERN.test(text(manifest.version))) {
    throw new TypeError(`Versão inválida em ${manifest.id}.`);
  }
  if (manifest.authoringEligibility !== undefined &&
      manifest.authoringEligibility !== "current") {
    throw new TypeError(`${manifest.id} declara elegibilidade de autoria inválida.`);
  }
  if (!text(manifest.label) || !text(manifest.purpose)) {
    throw new TypeError(`${manifest.id} precisa de label e purpose.`);
  }
  assertNonEmptyList(manifest.slots, `${manifest.id}.manifest.slots`);
  if (manifest.slots.some((slot) => !PACKAGE_SLOTS.includes(slot))) {
    throw new TypeError(`${manifest.id} declara slot desconhecido.`);
  }
  assertNonEmptyList(manifest.taskOperations, `${manifest.id}.manifest.taskOperations`);
  assertAcademicManifest(manifest);
  if (manifest.tool !== undefined) {
    if (!manifest.tool || typeof manifest.tool !== "object" || Array.isArray(manifest.tool) ||
        Object.keys(manifest.tool).some((key) => !["label", "icon"].includes(key)) ||
        !text(manifest.tool.label) || !/^[a-z][a-z0-9-]*$/u.test(text(manifest.tool.icon)) ||
        manifest.slots.length !== 1 || manifest.slots[0] !== "content" ||
        typeof definition.toolInteraction?.bind !== "function") {
      throw new TypeError(`${manifest.id} precisa de ferramenta com rótulo, ícone e interação no conteúdo.`);
    }
  }
  if (!definition.schema || typeof definition.schema !== "object") {
    throw new TypeError(`${manifest.id} precisa de schema.`);
  }
  if (!definition.authoringContract || typeof definition.authoringContract !== "object") {
    throw new TypeError(`${manifest.id} precisa de authoringContract.`);
  }
  for (const method of ["normalize", "validate", "render", "accessibleText", "editableTargets"]) {
    if (typeof definition[method] !== "function") {
      throw new TypeError(`${manifest.id} precisa implementar ${method}().`);
    }
  }
  if (definition.hydrate !== undefined && typeof definition.hydrate !== "function") {
    throw new TypeError(`${manifest.id}.hydrate precisa ser uma função.`);
  }
  if (definition.practiceValueLabel !== undefined &&
      typeof definition.practiceValueLabel !== "function") {
    throw new TypeError(`${manifest.id}.practiceValueLabel precisa ser uma função.`);
  }
  if (manifest.slots.includes("content") && typeof definition.practiceTargets !== "function") {
    throw new TypeError(`${manifest.id} ocupa content e precisa implementar practiceTargets().`);
  }
  if (manifest.slots.includes("response") && typeof definition.evaluate !== "function") {
    throw new TypeError(`${manifest.id} ocupa response e precisa implementar evaluate().`);
  }
  if (manifest.slots.includes("response")) {
    for (const method of ["createState", "submit", "bind"]) {
      if (typeof definition.responseInteraction?.[method] !== "function") {
        throw new TypeError(`${manifest.id} precisa implementar responseInteraction.${method}().`);
      }
    }
  }
  return true;
}

function publicManifest(definition) {
  const manifest = definition.manifest;
  const academic = manifest.academic;
  return freezeClone({
    id: manifest.id,
    version: manifest.version,
    label: manifest.label,
    purpose: manifest.purpose,
    authoringEligibility: manifest.authoringEligibility ?? "current",
    slots: manifest.slots,
    taskOperations: manifest.taskOperations,
    responseCompatibility: manifest.responseCompatibility || [],
    limitations: manifest.limitations || [],
    accessibility: manifest.accessibility || "",
    ...(manifest.tool ? { tool: manifest.tool } : {}),
    academic: {
      ...academic,
      taxonomy: inferAcademicTaxonomy({
        domains: academic.domains,
        knowledgeObjects: academic.knowledgeObjects,
        conventions: academic.conventions,
        taskOperations: manifest.taskOperations,
        practiceModes: academic.practiceModes,
        taxonomy: academic.taxonomy
      })
    }
  });
}

function instanceIdentity(instance) {
  return `${text(instance?.package)}@${text(instance?.version)}`;
}

export function createPackageRegistry(packageDefinitions = []) {
  if (!Array.isArray(packageDefinitions)) {
    throw new TypeError("O registry recebe uma lista de packages.");
  }
  const packages = new Map();
  packageDefinitions.forEach((definition) => {
    assertPackageDefinition(definition);
    const key = `${definition.manifest.id}@${definition.manifest.version}`;
    if (packages.has(key)) throw new TypeError(`Package duplicado: ${key}.`);
    packages.set(key, Object.freeze({ ...definition, manifest: publicManifest(definition) }));
  });

  function get(packageId, version) {
    return packages.get(`${text(packageId)}@${text(version)}`) || null;
  }

  function requirePackage(packageId, version) {
    const definition = get(packageId, version);
    if (!definition) throw new RangeError(`Package não instalado: ${text(packageId)}@${text(version)}.`);
    return definition;
  }

  function labelPracticeValue(instance, targetPath, value) {
    const original = String(value ?? "");
    const definition = get(instance?.package, instance?.version);
    if (!definition || typeof definition.practiceValueLabel !== "function") return original;
    const label = definition.practiceValueLabel(clone(instance.data), text(targetPath), original);
    return typeof label === "string" && label ? label : original;
  }

  function normalizePracticeValue(instance, targetPath, value) {
    const original = String(value ?? "").normalize("NFC").trim();
    const definition = get(instance?.package, instance?.version);
    if (typeof definition?.normalizePracticeValue !== "function") return original;
    return definition.normalizePracticeValue(clone(instance.data), text(targetPath), original);
  }

  function evaluateResponse(instance, answer, studyUnit = null) {
    const validation = validateInstance(instance, "response");
    if (!validation.valid) throw new TypeError(validation.errors.join(" "));
    return clone(requirePackage(instance.package, instance.version).evaluate(clone(instance.data), clone(answer), {
      normalizePracticeValue(blank, value) {
        const target = studyUnit?.content?.find(item => item.id === blank.targetInstanceId);
        return normalizePracticeValue(target, blank.targetPath.split(":", 1)[0], value);
      }
    }));
  }

  function labelStudyUnitPracticeValue(studyUnit, targetInstanceId, targetPath, value) {
    const target = Array.isArray(studyUnit?.content)
      ? studyUnit.content.find((instance) => instance?.id === targetInstanceId)
      : null;
    return target ? labelPracticeValue(target, targetPath, value) : String(value ?? "");
  }

  function validateInstance(instance, slot) {
    const errors = [];
    if (!instance || typeof instance !== "object" || Array.isArray(instance)) {
      return { valid: false, errors: ["Instância precisa ser um objeto."] };
    }
    const allowedKeys = new Set(["id", "package", "version", "data"]);
    Object.keys(instance).forEach((key) => {
      if (!allowedKeys.has(key)) errors.push(`Campo desconhecido na instância: ${key}.`);
    });
    if (!text(instance.id)) errors.push("Instância precisa de id.");
    const definition = get(instance.package, instance.version);
    if (!definition) {
      errors.push(`Package não instalado: ${instanceIdentity(instance)}.`);
      return { valid: false, errors };
    }
    if (!definition.manifest.slots.includes(slot)) {
      errors.push(`${instanceIdentity(instance)} não pode ocupar o slot ${slot}.`);
    }
    const schemaValidation = validatePackageSchema(instance.data, definition.schema);
    if (!schemaValidation.valid) errors.push(schemaValidation.error);
    if (schemaValidation.valid) {
      const semanticErrors = definition.validate(instance.data);
      if (Array.isArray(semanticErrors)) errors.push(...semanticErrors.filter(Boolean).map(String));
      if (!LITERAL_NOTATION_PACKAGES.includes(instance.package)) {
        for (const target of definition.editableTargets?.(instance.data) || []) {
          const value = (target.path.match(/[^.[\]]+/gu) || []).reduce((node, key) => node?.[key], instance.data);
          if (typeof value === "string") errors.push(...validateTexDelimitedText(value, target.path));
        }
      }
      if (slot === "content" && definition.manifest.slots.includes("content")) {
        errors.push(...validatePracticeTargets(definition, instance.data));
      }
    }
    return { valid: errors.length === 0, errors };
  }

  return Object.freeze({
    listCatalog({ slot = "" } = {}) {
      return Array.from(packages.values())
        .filter((definition) => !slot || definition.manifest.slots.includes(slot))
        .map((definition) => clone(definition.manifest));
    },
    getAuthoringContract(packageId, version) {
      const definition = requirePackage(packageId, version);
      const exampleData = definition.normalize(clone(definition.authoringContract.example));
      return clone({
        package: definition.manifest.id,
        version: definition.manifest.version,
        manifest: definition.manifest,
        contract: {
          ...definition.authoringContract,
          rules: [
            "responseCompatibility (compatibilidadeDeResposta) é indicativa, não exclusiva. Valem slots, schema e regras; paragraph aceita choice sem repetir a pergunta.",
            "Campos de texto aceitam TeX com \\(…\\) inline e \\[…\\] em bloco; comandos não suportados produzem erro localizado. Código literal não interpreta notação.",
            ...(definition.teaching?.reading ? [definition.teaching.reading] : []),
            ...(definition.authoringContract.rules || [])
          ]
        },
        schema: definition.authoringSchema || definition.schema,
        ...(definition.manifest.slots.includes("content")
          ? { practiceTargets: resolvedPracticeTargets(definition, exampleData) }
          : {})
      });
    },
    get,
    listStudyTools(studyUnit) {
      return (studyUnit?.content || []).filter((instance) =>
        Boolean(get(instance.package, instance.version)?.manifest.tool)).map((instance) => ({
        instance: clone(instance),
        ...clone(get(instance.package, instance.version).manifest.tool)
      }));
    },
    bindToolInteraction(instance, root, host = {}) {
      const definition = requirePackage(instance.package, instance.version);
      const validation = validateInstance(instance, "content");
      if (!validation.valid) throw new TypeError(validation.errors.join(" "));
      if (!definition.manifest.tool) throw new TypeError("O recurso não é uma ferramenta.");
      return definition.toolInteraction.bind(root, clone(instance.data), host);
    },
    normalizeInstance(instance, slot) {
      const definition = requirePackage(instance?.package, instance?.version);
      const normalized = {
        id: text(instance?.id),
        package: definition.manifest.id,
        version: definition.manifest.version,
        data: definition.normalize(clone(instance?.data))
      };
      const validation = validateInstance(normalized, slot);
      if (!validation.valid) throw new TypeError(validation.errors.join(" "));
      return normalized;
    },
    validateInstance,
    validateStudyUnitRelations(studyUnit) {
      if (!studyUnit?.response) return [];
      const definition = get(studyUnit.response.package, studyUnit.response.version);
      if (typeof definition?.validateStudyUnit !== "function") return [];
      const errors = definition.validateStudyUnit(clone(studyUnit), {
        practiceTargets(instance) {
          const contentDefinition = requirePackage(instance.package, instance.version);
          return clone(resolvedPracticeTargets(contentDefinition, instance.data));
        },
        practiceValueLabel(instance, targetPath, value) {
          return labelPracticeValue(instance, targetPath, value);
        },
        normalizePracticeValue,
        renderPreparedContent(instance, response, options) {
          const contentDefinition = requirePackage(instance.package, instance.version);
          if (typeof definition.prepareContentInstance !== "function") return "";
          const prepared = definition.prepareContentInstance(clone(instance), clone(response.data), {
            ...options, practiceTargets: clone(resolvedPracticeTargets(contentDefinition, instance.data))
          });
          return contentDefinition.render(prepared, {});
        }
      });
      return Array.isArray(errors) ? errors.filter(Boolean).map(String) : [];
    },
    prepareStudyUnitForSemantics(studyUnit) {
      if (!studyUnit?.response) return clone(studyUnit);
      const definition = get(studyUnit.response.package, studyUnit.response.version);
      return typeof definition?.prepareStudyUnitForSemantics === "function"
        ? definition.prepareStudyUnitForSemantics(clone(studyUnit), {
            practiceTargets(instance) {
              const contentDefinition = requirePackage(instance.package, instance.version);
              return clone(resolvedPracticeTargets(contentDefinition, instance.data));
            }
          })
        : clone(studyUnit);
    },
    renderInstance(instance, slot, options = {}) {
      const validation = validateInstance(instance, slot);
      if (!validation.valid) throw new TypeError(validation.errors.join(" "));
      const definition = requirePackage(instance.package, instance.version);
      const response = options?.studyUnitResponse;
      const responseDefinition = response
        ? get(response.package, response.version)
        : null;
      const renderOptions = {
        ...options,
        ...(slot === "content" ? {
          practiceTargets: clone(resolvedPracticeTargets(definition, instance.data))
        } : {}),
        practiceValueLabel(targetInstanceId, targetPath, value) {
          return labelStudyUnitPracticeValue(
            options.studyUnit,
            targetInstanceId,
            targetPath,
            value
          );
        }
      };
      const preparedData = slot === "content" && typeof responseDefinition?.prepareContentInstance === "function"
        ? responseDefinition.prepareContentInstance(
            clone(instance),
            clone(response.data),
            renderOptions
          )
        : clone(instance.data);
      const renderData = Array.isArray(options.manualEditTargets) && options.manualEditTargets.length
        ? instrumentPackageManualTextTargets(preparedData, options.manualEditTargets)
        : preparedData;
      return definition.render(renderData, renderOptions);
    },
    async hydrate(root) {
      if (!root?.querySelectorAll) return;
      const instances = [
        ...(root.matches?.(".package-instance") ? [root] : []),
        ...root.querySelectorAll(".package-instance")
      ];
      await Promise.all(instances.map(async (instanceRoot) => {
        const definition = get(
          instanceRoot.getAttribute("data-package"),
          instanceRoot.getAttribute("data-package-version")
        );
        if (typeof definition?.hydrate === "function") {
          await definition.hydrate(instanceRoot);
        }
        instanceRoot.querySelectorAll(".package-rich-tex").forEach(hydrateMathExpression);
      }));
    },
    accessibleText(instance, slot) {
      const validation = validateInstance(instance, slot);
      if (!validation.valid) throw new TypeError(validation.errors.join(" "));
      const value = text(requirePackage(instance.package, instance.version).accessibleText(instance.data));
      return LITERAL_NOTATION_PACKAGES.includes(instance.package) ? value : accessibleDelimitedTexText(value);
    },
    editableTargets(instance, slot) {
      const validation = validateInstance(instance, slot);
      if (!validation.valid) throw new TypeError(validation.errors.join(" "));
      return clone(requirePackage(instance.package, instance.version).editableTargets(instance.data));
    },
    practiceTargets(instance, slot = "content") {
      const validation = validateInstance(instance, slot);
      if (!validation.valid) throw new TypeError(validation.errors.join(" "));
      const definition = requirePackage(instance.package, instance.version);
      return clone(resolvedPracticeTargets(definition, instance.data));
    },
    practiceValueLabel(instance, targetPath, value, slot = "content") {
      const validation = validateInstance(instance, slot);
      if (!validation.valid) throw new TypeError(validation.errors.join(" "));
      return labelPracticeValue(instance, targetPath, value);
    },
    normalizePracticeValue,
    reconcileResponseTextEdit(studyUnit, change) {
      if (!studyUnit?.response) return;
      const definition = requirePackage(studyUnit.response.package, studyUnit.response.version);
      if (typeof definition.reconcileContentEdit === "function") {
        studyUnit.response.data = definition.reconcileContentEdit(clone(studyUnit.response.data), clone(change));
      }
    },
    createResponseState(instance) {
      const definition = requirePackage(instance.package, instance.version);
      return clone(definition.responseInteraction.createState(clone(instance.data)));
    },
    submitResponseState(instance, state, host) {
      const definition = requirePackage(instance.package, instance.version);
      return definition.responseInteraction.submit(clone(instance.data), state, {
        ...host, evaluate: (answer) => evaluateResponse(instance, answer, host.studyUnit)
      }) === true;
    },
    bindResponseInteraction(instance, root, host) {
      const definition = requirePackage(instance.package, instance.version);
      definition.responseInteraction.bind(root, clone(instance.data), host);
    },
    evaluateResponse
  });
}

export const PACKAGE_SLOTS_SUPPORTED_BY_KERNEL = PACKAGE_SLOTS;
export const PACKAGE_PRACTICE_MODES = PRACTICE_MODES;
