import { courseHumanTaskDefinition } from "./courseHumanTasks.js";
import { AuthoringApiError } from "./errors.js";

// Actions' editor accepts at most 30 operations. This binds transport routes
// only; task identity, schema, scopes, handlers and receipts remain canonical.
export const COURSE_ACTION_TASK_GROUPS = Object.freeze({
  acesso_do_curso: Object.freeze(["consultar_acesso", "definir_visibilidade", "alterar_acesso", "definir_acesso_arquivos", "definir_politica_revisao"]),
  estrutura_curricular: Object.freeze(["alterar_curso", "excluir_curso", "salvar_ramo_curricular", "mover_ramo_curricular", "duplicar_ramo_curricular", "remover_ramo_curricular", "reordenar_unidades"]),
  desenho_instrucional: Object.freeze(["consultar_repertorio_instrucional", "manter_unidade_analise", "manter_requisito_evidencia", "vincular_repertorio_instrucional", "registrar_aplicacoes_instrucionais", "aplicar_configuracao_instrucional", "ajustar_orientacao", "ajustar_componentes"]),
  preferencias_de_autoria: Object.freeze(["consultar_preferencias_autoria", "salvar_preferencias_autoria"]),
  perfis_de_autoria: Object.freeze(["consultar_perfis", "salvar_perfil", "excluir_perfil", "prever_aplicacao_perfil", "aplicar_perfil"]),
  observacoes_autorais: Object.freeze(["consultar_observacoes", "registrar_observacao", "editar_observacao", "registrar_inspecao", "decidir_observacao"])
});
const GROUP_DETAILS = Object.freeze({
  acesso_do_curso: ["Acesso do curso", "Consulte ou altere visibilidade, pessoas, arquivos e política de revisão do curso. Escolha a tarefa e envie seus argumentos correspondentes."],
  estrutura_curricular: ["Estrutura curricular", "Renomeie, reorganize, copie ou remova o curso e seus ramos pelas tarefas autorizadas. Confirmações e retomadas pertencem à tarefa escolhida."],
  desenho_instrucional: ["Desenho instrucional", "Consulte e mantenha repertório, vínculos, aplicações, configuração, orientação e componentes no recorte escolhido. Envie os argumentos da tarefa indicada."],
  preferencias_de_autoria: ["Preferências de autoria", "Consulte ou salve as preferências pessoais de processo. Elas não alteram automaticamente o conteúdo ou as decisões de um curso."],
  perfis_de_autoria: ["Perfis de autoria", "Consulte, salve ou exclua perfis e prepare ou aplique um perfil ao curso. Escolha a tarefa e seus argumentos específicos."],
  observacoes_autorais: ["Observações autorais", "Consulte observações, administre alvos, registre inspeção da base lida e execute aprovação ou cancelamento expressos. Correção salva e confirmação de persistência não aprovam observações."]
});
const GROUP_BY_TASK = new Map(Object.entries(COURSE_ACTION_TASK_GROUPS).flatMap(([group, names]) => names.map(name => [name, group])));
if (GROUP_BY_TASK.size !== Object.values(COURSE_ACTION_TASK_GROUPS).flat().length) throw new TypeError("Uma tarefa foi repetida nos grupos de Actions.");
const object = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const invalidBinding = () => new AuthoringApiError(422, "invalid_action_task_binding", "Escolha uma tarefa deste grupo e envie somente seus argumentos correspondentes.");
const invalidTaskArguments = taskName => {
  const schema = courseHumanTaskDefinition(taskName).inputSchema;
  const accepted = Object.keys(schema.properties ?? {}).sort();
  const required = [...(schema.required ?? [])].sort();
  // A união do grupo expõe campos de várias tarefas; quando a tarefa escolhida
  // é válida, a mensagem nomeia seu contrato canônico para o cliente corrigir o
  // envelope sem apoio técnico, sem ecoar valores, referências ou tokens.
  return new AuthoringApiError(422, "invalid_action_task_binding",
    `A tarefa ${taskName} aceita somente os argumentos: ${accepted.join(", ") || "nenhum"}. ` +
    "Use apenas campos dessa lista, sem copiar campos de outra tarefa. " +
    `Obrigatórios: ${required.join(", ") || "nenhum"}.`);
};
const unknownOperation = () => new AuthoringApiError(404, "unknown_human_task", "Operação de autoria inexistente.");

export function courseActionOperationName(taskName) {
  if (!courseHumanTaskDefinition(taskName)) throw unknownOperation();
  return GROUP_BY_TASK.get(taskName) || taskName;
}

export function encodeCourseActionTaskRequest(taskName, taskArguments) {
  const operationName = courseActionOperationName(taskName);
  if (!object(taskArguments)) throw invalidBinding();
  return { operationName, arguments: operationName === taskName ? structuredClone(taskArguments)
    : { tarefa: taskName, argumentos: structuredClone(taskArguments) } };
}

export function isCourseActionOperation(operationName) {
  return Object.hasOwn(COURSE_ACTION_TASK_GROUPS, operationName) ||
    Boolean(courseHumanTaskDefinition(operationName) && !GROUP_BY_TASK.has(operationName));
}

export function decodeCourseActionTaskRequest(operationName, payload) {
  if (!isCourseActionOperation(operationName)) throw unknownOperation();
  if (!Object.hasOwn(COURSE_ACTION_TASK_GROUPS, operationName)) return { taskName: operationName, arguments: payload };
  const members = COURSE_ACTION_TASK_GROUPS[operationName];
  // A tarefa precisa ser própria do payload: vínculo estrito também na API
  // exportada, sem aceitar valor herdado do protótipo.
  const taskName = object(payload) && Object.hasOwn(payload, "tarefa") && members.includes(payload.tarefa)
    ? payload.tarefa : null;
  // A task outside the group keeps the generic group message; a valid task with
  // a malformed envelope or a foreign field gets its canonical contract.
  if (taskName === null) throw invalidBinding();
  if (Object.keys(payload).length !== 2 || !Object.hasOwn(payload, "argumentos") || !object(payload.argumentos)) {
    throw invalidTaskArguments(taskName);
  }
  // The existing task handler validates the complete canonical argument
  // contract. Check envelope, pair membership and the chosen task's own fields
  // before invoking any handler; a foreign field is rejected, never stripped.
  const schema = courseHumanTaskDefinition(taskName).inputSchema;
  if (Object.keys(payload.argumentos).some(name => !Object.hasOwn(schema.properties, name))) {
    throw invalidTaskArguments(taskName);
  }
  for (const required of schema.required || []) {
    if (!Object.hasOwn(payload.argumentos, required)) {
      throw new AuthoringApiError(422, "missing_human_task_argument",
        `Informe ${required} para a tarefa ${taskName}.`, { field: required });
    }
  }
  if (taskName === "registrar_inspecao" && !Object.hasOwn(payload.argumentos, "leitura") &&
      !Object.hasOwn(payload.argumentos, "parecer")) {
    throw new AuthoringApiError(422, "missing_human_task_argument", "Informe leitura ou parecer para registrar_inspecao.");
  }
  return { taskName, arguments: payload.argumentos };
}

function schemaShape(value) {
  if (Array.isArray(value)) return value.map(schemaShape);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).filter(key => key !== "description").sort()
    .map(key => [key, schemaShape(value[key])]));
}

function groupArgumentSchema(members) {
  const fields = new Map();
  for (const member of members) for (const [name, schema] of Object.entries(member.inputSchema.properties)) {
    if (!fields.has(name)) fields.set(name, new Map());
    const variants = fields.get(name), shape = JSON.stringify(schemaShape(schema));
    if (!variants.has(shape)) variants.set(shape, structuredClone(schema));
  }
  // Expose the typed fields to clients that discover inputs from properties.
  // Each task's oneOf branch still enforces its exact fields and requirements.
  return { type: "object", additionalProperties: false,
    description: "Envie só os argumentos da tarefa escolhida; {} se não houver.",
    properties: Object.fromEntries([...fields].map(([name, variants]) => [name,
      variants.size === 1 ? [...variants.values()][0] : { anyOf: [...variants.values()] }])) };
}

export function courseActionOperationDefinitions(tasks) {
  if (!Array.isArray(tasks) || new Set(tasks.map(task => task.name)).size !== tasks.length) throw new TypeError("Catálogo de Actions inválido.");
  const byName = new Map(tasks.map(task => [task.name, task]));
  for (const name of GROUP_BY_TASK.keys()) if (!byName.has(name)) throw new TypeError("Uma tarefa do grupo não existe no catálogo de Actions.");
  const emitted = new Set();
  return tasks.flatMap(task => {
    const group = GROUP_BY_TASK.get(task.name);
    if (!group) return [structuredClone(task)];
    if (emitted.has(group)) return [];
    emitted.add(group);
    const members = COURSE_ACTION_TASK_GROUPS[group].map(name => byName.get(name));
    if (members.some(member => member._meta?.["openai/fileParams"] || member.inputSchema.properties?.openaiFileIdRefs)) {
      throw new TypeError("Uploads de Actions precisam conservar operação direta e campo de arquivo na raiz.");
    }
    return [{ name: group, title: GROUP_DETAILS[group][0], description: GROUP_DETAILS[group][1],
      annotations: { readOnlyHint: members.every(member => member.annotations?.readOnlyHint === true) },
      outputSchema: structuredClone(members[0].outputSchema),
      inputSchema: { type: "object", additionalProperties: false, required: ["tarefa", "argumentos"],
        properties: { tarefa: { type: "string", enum: [...COURSE_ACTION_TASK_GROUPS[group]] }, argumentos: groupArgumentSchema(members) },
        oneOf: members.map(member => ({ type: "object", description: member.description,
          properties: { tarefa: { type: "string", enum: [member.name] }, argumentos: structuredClone(member.inputSchema) } }))
      }
    }];
  });
}
