import ts from "typescript";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";

const itemKeys = new Set([
  "weapon",
  "offhand",
  "spell",
  "skill",
  "tool",
  "accessory",
  "consume",
  "stackable",
  "stat",
  "material",
  "element",
  "amount",
  "bound",
]);
const kindKeys = [
  "weapon",
  "offhand",
  "spell",
  "skill",
  "tool",
  "accessory",
  "consume",
  "stackable",
  "stat",
];
const key = (node) =>
  node && (ts.isIdentifier(node) || ts.isStringLiteral(node))
    ? node.text
    : undefined;
const literal = (node) =>
  ts.isStringLiteral(node) || ts.isNumericLiteral(node)
    ? ts.isNumericLiteral(node)
      ? Number(node.text)
      : node.text
    : node.kind === ts.SyntaxKind.TrueKeyword
    ? true
    : node.kind === ts.SyntaxKind.FalseKeyword
    ? false
    : undefined;

export function extractNpcItemSources(text) {
  const source = ts.createSourceFile(
    "npcs.ts",
    text,
    ts.ScriptTarget.Latest,
    true
  );
  const items = [];
  const unresolved = [];
  function item(node, npc, method) {
    if (!ts.isObjectLiteralExpression(node)) return;
    const value = {};
    for (const property of node.properties) {
      if (
        !ts.isPropertyAssignment(property) ||
        !itemKeys.has(key(property.name))
      )
        continue;
      const parsed = literal(property.initializer);
      if (parsed === undefined) {
        unresolved.push({
          npc,
          method,
          line: source.getLineAndCharacterOfPosition(property.pos).line + 1,
          expression: property.initializer.getText(source),
        });
        return;
      }
      value[key(property.name)] = parsed;
    }
    if (kindKeys.some((name) => value[name]))
      items.push({
        npc,
        method,
        item: value,
        source: "src/game/assets/npcs.ts",
        line: source.getLineAndCharacterOfPosition(node.pos).line + 1,
      });
  }
  const arrays = new Map();
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const variable of statement.declarationList.declarations)
      if (variable.initializer && ts.isArrayLiteralExpression(variable.initializer))
        arrays.set(key(variable.name), variable.initializer);
  }
  function* entries(node) {
    const array = ts.isIdentifier(node) ? arrays.get(node.text) : node;
    if (!array || !ts.isArrayLiteralExpression(array)) return;
    for (const entry of array.elements) {
      if (ts.isSpreadElement(entry)) yield* entries(entry.expression);
      else yield entry;
    }
  }
  function walk(node, npc) {
    if (
      ts.isVariableDeclaration(node) &&
      key(node.name)?.endsWith("Npc") &&
      node.initializer &&
      ts.isArrowFunction(node.initializer)
    )
      npc = key(node.name).slice(0, -3);
    if (
      npc &&
      ts.isPropertyAssignment(node)
    ) {
      if (key(node.name) === "choices")
        for (const entry of entries(node.initializer))
          item(entry, npc, "quest");
      if (key(node.name) === "deals")
        for (const entry of entries(node.initializer)) {
          if (!ts.isObjectLiteralExpression(entry)) continue;
          const reward = entry.properties.find(
            (property) =>
              ts.isPropertyAssignment(property) && key(property.name) === "item"
          );
          if (reward) item(reward.initializer, npc, "quest");
        }
    }
    ts.forEachChild(node, (child) => walk(child, npc));
  }
  walk(source);
  return { items, unresolved };
}

export async function generateItemSources(root) {
  const result = extractNpcItemSources(
    await readFile(path.join(root, "src/game/assets/npcs.ts"), "utf8")
  );
  const destination = path.join(root, "src/wiki/item-sources.json");
  const text = JSON.stringify(result, null, 2) + "\n";
  if ((await readFile(destination, "utf8").catch(() => "")) !== text)
    await writeFile(destination, text);
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await generateItemSources(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
  );
