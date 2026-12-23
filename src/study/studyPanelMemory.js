import { normalizeCalculatorMemory } from "./calculatorInteraction.js";

// O banco já é separado por conta, inclusive no compartimento do visitante.
// Estes registros não fazem parte da composição nem da fila de sincronização.
const CALCULATOR = "study.calculator.v1";
const CHAT = "study.discussion.v1.";

export function createStudyPanelMemory(store = null) {
  let calculation = null;
  const sessions = new Map();

  function remember(key, turns) {
    sessions.delete(key);
    sessions.set(key, turns);
    if (store && sessions.size > 16) sessions.delete(sessions.keys().next().value);
  }

  return {
    async restore() {
      if (store) calculation = normalizeCalculatorMemory(await store.getCache(CALCULATOR));
    },
    calculator: {
      read: () => calculation && structuredClone(calculation),
      write(value) {
        calculation = structuredClone(value);
        // Uma falha de armazenamento ainda permite continuar o cálculo nesta aba.
        void store?.putCache(CALCULATOR, calculation).catch(() => {});
      }
    },
    conversation(selection, explanationOnly = false) {
      const { courseId, moduleId, lessonId, microsequenceId, studyUnitId } = selection;
      const key = CHAT + JSON.stringify([courseId, moduleId, lessonId, microsequenceId,
        explanationOnly ? null : studyUnitId]);
      return {
        key,
        async read() {
          if (sessions.has(key)) return sessions.get(key);
          const rows = await store?.getCache(key);
          if (!Array.isArray(rows)) return [];
          return rows.filter(turn => ["assistant", "user"].includes(turn?.role) &&
            typeof turn.message === "string").map(({ role, message }) => ({ role, message }));
        },
        async write(conversation) {
          const turns = conversation.map(({ role, message }) => ({ role, message }));
          if (!store) {
            remember(key, turns);
            return;
          }
          if (!turns.length) {
            const previous = sessions.get(key);
            await store.putCache(key, null);
            if (sessions.get(key) === previous) sessions.delete(key);
            return;
          }
          remember(key, turns);
          await store.putCache(key, turns);
          // A próxima abertura também deve refletir exclusões feitas em outra aba.
          if (sessions.get(key) === turns) sessions.delete(key);
        }
      };
    }
  };
}
