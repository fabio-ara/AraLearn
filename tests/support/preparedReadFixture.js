// Transporte em memória para as fixtures de canal. A persistência real e o
// isolamento entre processos são exercitados pelo ensaio PGlite.
export function preparedReadFixture() {
  const entries = new Map();
  const selectionFingerprint = adapter => adapter?.selectionFingerprint ?? "a".repeat(64);
  const generation = adapter => adapter?.preparedGeneration ?? 0;
  const annotationSetVersion = adapter => adapter?.annotationSetVersion ?? 1;
  const currentStateMatches = (adapter, entry) =>
    (adapter?.revision === undefined || adapter.revision === entry.stamp.revision) &&
    (adapter?.preparedGeneration === undefined || adapter.preparedGeneration === entry.stamp.generation) &&
    (adapter?.selectionFingerprint === undefined ||
      adapter.selectionFingerprint === entry.stamp.selectionFingerprint) &&
    (adapter?.annotationSetVersion === undefined ||
      adapter.annotationSetVersion === entry.stamp.annotationSetVersion);
  return {
    async getPreparedHumanReadStamp({ courseId, expectedRevision }) {
      return { courseId, revision: expectedRevision,
        selectionFingerprint: selectionFingerprint(this), generation: generation(this),
        annotationSetVersion: annotationSetVersion(this) };
    },
    async savePreparedHumanRead(input) {
      const literal = input.chunks.join("");
      entries.set(input.readId, { ...structuredClone(input), literal });
      return { readId: input.readId, digest: input.digest, total: literal.length };
    },
    async readPreparedHumanRead({ readId, principal, requestHash, state }) {
      const entry = entries.get(readId);
      if (!entry || entry.principal.actorId !== principal.actorId || requestHash !== entry.requestHash ||
          !currentStateMatches(this, entry)) return null;
      return { readId, ...entry.stamp, digest: entry.digest, queryHash: entry.state.q, page: entry.state.p,
        text: entry.literal.slice(state.o, state.o + 24000), start: state.o, total: entry.literal.length,
        envelope: entry.envelope, nextPage: entry.nextPage, finalNextDecision: entry.finalNextDecision };
    },
    discardPreparedHumanRead(readId) { return entries.delete(readId); }
  };
}
