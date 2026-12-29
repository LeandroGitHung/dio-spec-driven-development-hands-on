// Valida o schema da base de conhecimento: toda página de entidade em
// openwiki/<game>/ precisa de um bloco ```yaml (Dados) com os campos
// obrigatórios do seu type, conforme openwiki/<game>/schema.md.
// Páginas de índice (index.md) e meta (INSTRUCTIONS.md, quickstart.md,
// schema.md, world-map.md) ficam fora.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = "openwiki";
const META_PAGES = new Set([
  "INSTRUCTIONS.md",
  "quickstart.md",
  "index.md",
  "schema.md",
  "world-map.md",
]);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (entry.endsWith(".md") && !META_PAGES.has(entry)) out.push(p);
  }
  return out;
}

function loadSchema(gameDir) {
  const file = join(gameDir, "schema.md");
  if (!existsSync(file)) {
    throw new Error(`${file}: schema do jogo ausente`);
  }
  const requiredByType = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const row = line.match(/^\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|\s*([^|]+)\|/);
    if (!row) continue;
    requiredByType[row[1]] = [
      ...row[3].matchAll(/`([^`]+)`(?=\s*(?:\([^)]*\))?\s*(?:,|$))/g),
    ].map((m) => m[1]);
  }
  if (Object.keys(requiredByType).length === 0) {
    throw new Error(`${file}: tabela de tipos ausente`);
  }
  return requiredByType;
}

function yamlBlock(text) {
  const fenced = text.match(/```yaml\n([\s\S]*?)\n```/);
  const raw = fenced ? fenced[1] : text.match(/^---\n([\s\S]*?)\n---/)?.[1];
  if (!raw) return null;
  const data = {};
  let listKey = null;
  for (const line of raw.split("\n")) {
    if (listKey) {
      if (/^\s+- /.test(line)) data[listKey].push(line.replace(/^\s+- /, "").trim());
      else listKey = null;
    }
    const pair = line.match(/^(\w[\w-]*):\s*(.*)$/);
    if (!pair) continue;
    const [, key, rawValue] = pair;
    if (rawValue === "") data[key] = [];
    else if (/^\[.*\]$/.test(rawValue)) data[key] = rawValue.slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean);
    else data[key] = rawValue;
    if (data[key] instanceof Array) listKey = key;
  }
  return data;
}

const failures = [];
let totalPages = 0;
for (const game of readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("."))) {
  const gameDir = join(ROOT, game.name);
  let requiredByType;
  try {
    requiredByType = loadSchema(gameDir);
  } catch (error) {
    failures.push(error.message);
    continue;
  }
  const pages = walk(gameDir);
  totalPages += pages.length;
  for (const file of pages) {
    const text = readFileSync(file, "utf8");
    const data = yamlBlock(text);
    if (!data) {
      failures.push(`${file}: sem bloco \`\`\`yaml (Dados)`);
      continue;
    }
    const required = requiredByType[data.type];
    if (!required) {
      failures.push(`${file}: type desconhecido "${data.type}" em ${game.name}`);
      continue;
    }
    for (const field of required) {
      if (data[field] === undefined || data[field] === "") {
        failures.push(`${file}: campo obrigatório "${field}" ausente`);
      }
    }
  }
}

if (totalPages === 0) failures.push(`${ROOT}: nenhuma página de entidade encontrada`);
if (failures.length > 0) {
  console.error(`check:wiki — ${failures.length} problema(s):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(`check:wiki — ${totalPages} páginas de entidade com schema completo ✓`);
