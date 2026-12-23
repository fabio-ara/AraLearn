import test from "node:test";
import assert from "node:assert/strict";
import { entityRelationshipPackage } from "../../src/resources/packages/entity-relationship/index.js";

// Graphviz places the first shape next to the node (maximum), then the minimum.
test("o DER desenha máximo e mínimo junto à entidade contada nas duas pontas", () => {
  const signs = { one: "teetee", zero_or_one: "teeodot", one_or_many: "crowtee", zero_or_many: "crowodot" };
  const entities = ["Rio", "Estação"].map((name, i) => ({
    id: "e" + i, name, attributes: [{ id: "a" + i, name: "Código", type: "inteiro", key: "primary", optional: false }]
  }));
  for (const [fromCardinality, tail] of Object.entries(signs)) {
    for (const [toCardinality, head] of Object.entries(signs)) {
      const relationships = [{ id: "r1", from: "e0", to: "e1", label: "tem", identifying: false, fromCardinality, toCardinality }];
      const html = entityRelationshipPackage.render({ entities, relationships });
      const source = html.match(/data-graphviz-source="([^"]+)"/u)?.[1].replaceAll("&quot;", '"');
      assert.ok(source, "A figura deve expor o desenho ao Graphviz.");
      assert.ok(source.includes('arrowtail="' + tail + '"'), "Rio · " + fromCardinality);
      assert.ok(source.includes('arrowhead="' + head + '"'), "Estação · " + toCardinality);
    }
  }
});
