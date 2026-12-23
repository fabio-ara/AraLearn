import { test, expect } from "@playwright/test";

test("o SVG do DER conserva a ordem dos sinais nas duas pontas, inclusive sem rede", async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.route("**/main.js", route => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  const engine = await page.evaluate(async () => {
    const { entityRelationshipPackage } = await import("/src/resources/packages/entity-relationship/index.js");
    const { loadGraphvizInstance } = await import("/src/resources/sdk/graphviz.js");
    const viz = await loadGraphvizInstance();
    const host = document.createElement("main");
    document.body.replaceChildren(host);
    host.style.padding = "10px";
    window.renderCardinalities = async (fromCardinality, toCardinality, direction) => {
      const data = {
        entities: ["Setor", "Pasta"].map((name, i) => ({
          id: "e" + i, name, attributes: [{ id: "a" + i, name: "Código", type: "inteiro", key: "primary", optional: false }]
        })),
        relationships: [{ id: "r", from: "e0", to: "e1", label: "reúne", identifying: false, fromCardinality, toCardinality }]
      };
      host.innerHTML = entityRelationshipPackage.render(data);
      // Inverta o eixo só na prova, mantendo a identidade e o sentido do vínculo.
      const node = host.querySelector("[data-graphviz-source]");
      node.dataset.graphvizSource = node.dataset.graphvizSource.replace('rankdir="TB"', 'rankdir="' + direction + '"');
      await entityRelationshipPackage.hydrate(host);
      await new Promise(requestAnimationFrame);
      const svg = host.querySelector("svg .edge").ownerSVGElement;
      const center = shape => {
        const { y, height } = shape.getBoundingClientRect();
        return y + height / 2;
      };
      const shapes = [...svg.querySelectorAll(".edge polygon, .edge ellipse")].map(shape => ({
        y: center(shape), mark: shape.tagName === "ellipse" ? "circle" : shape.points.length === 5 ? "bar" : "crow"
      }));
      const boxes = [0, 1].map(i => svg.querySelector("#system-node-e" + i));
      const frame = host.querySelector(".package-system-diagram-canvas").getBoundingClientRect();
      return {
        near: boxes.map(box => [...shapes].sort((a, b) =>
          Math.abs(a.y - center(box)) - Math.abs(b.y - center(box))).slice(0, 2).map(s => s.mark)),
        descending: center(boxes[0]) < center(boxes[1]),
        visible: [...boxes, svg.querySelector(".edge")].every(el => {
          const b = el.getBoundingClientRect();
          return b.left >= frame.left - 1 && b.right <= frame.right + 1 && b.top >= frame.top - 1 && b.bottom <= frame.bottom + 1;
        }),
        label: host.querySelector(".package-system-diagram-canvas").getAttribute("aria-label"),
        caption: host.querySelector("figcaption").textContent
      };
    };
    return viz.graphvizVersion;
  });
  expect(engine).toBeTruthy();
  await context.setOffline(true);
  const marks = { one: ["bar", "bar"], zero_or_one: ["bar", "circle"],
    one_or_many: ["crow", "bar"], zero_or_many: ["crow", "circle"] };
  const signs = { one: "duas barras", zero_or_one: "círculo e barra",
    one_or_many: "barra e três pontas", zero_or_many: "círculo e três pontas" };
  for (const width of [320, 1120]) {
    await page.setViewportSize({ width, height: width === 320 ? 740 : 860 });
    for (const dir of ["TB", "BT"]) {
      for (const a of Object.keys(marks)) for (const b of Object.keys(marks)) {
        const result = await page.evaluate(args => window.renderCardinalities(...args), [a, b, dir]);
        expect(result.descending).toBe(dir === "TB");
        expect(result.near).toEqual([marks[a], marks[b]]);
        expect(result.visible).toBe(true);
        expect(result.label).toContain("Setor, " + signs[a]);
        expect(result.label).toContain("Pasta, " + signs[b]);
        expect(result.caption + result.label).not.toMatch(/opcional|zero ou|exatamente um|muitos/u);
      }
    }
  }
});
