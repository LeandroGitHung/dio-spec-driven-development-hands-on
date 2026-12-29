import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import {
  type KnowledgeAmeaca,
  type KnowledgeArea,
  type KnowledgeBoss,
  type KnowledgeIndex,
  type KnowledgeLevel,
  type KnowledgePowerUp,
  type KnowledgeRecurso,
  type KnowledgeRefugio,
  type KnowledgeSetor,
  type KnowledgeSwitchPalace,
} from "../../domain/knowledge/knowledge-index.js";

export class KnowledgeLoaderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KnowledgeLoaderError";
  }
}

export interface SchemaEntry {
  type: string;
  dir: string;
  required: string[];
}

function toCamel(key: string): string {
  return key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function normalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[toCamel(key)] = normalizeValue(item);
    }
    return out;
  }
  return value;
}

function normalizeObject(value: Record<string, unknown>): Record<string, unknown> {
  return normalizeValue(value) as Record<string, unknown>;
}

export function parseSchemaTable(text: string, file: string): SchemaEntry[] {
  const entries: SchemaEntry[] = [];
  for (const line of text.split("\n")) {
    const row = /^\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|\s*([^|]+)\|/.exec(line);
    if (!row) continue;
    const required = [
      ...(row[3] ?? "").matchAll(/`([^`]+)`(?=\s*(?:\([^)]*\))?\s*(?:,|$))/g),
    ].map((field) => toCamel(field[1] ?? ""));
    entries.push({
      type: row[1] ?? "",
      dir: row[2] ?? "",
      required,
    });
  }
  if (entries.length === 0) {
    throw new KnowledgeLoaderError(`${file}: tabela de tipos ausente`);
  }
  return entries;
}

function schemaData(text: string, file: string): Record<string, unknown> {
  const fenced = text.match(/```yaml\n([\s\S]*?)\n```/);
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fenced && !frontmatter?.[1]) {
    throw new KnowledgeLoaderError(
      `${file}: bloco de dados (\`\`\`yaml) ausente`,
    );
  }
  try {
    const dados = (fenced?.[1] !== undefined ? parseYaml(fenced[1]) : {}) as Record<string, unknown>;
    const meta = (frontmatter?.[1] !== undefined ? parseYaml(frontmatter[1]) : {}) as Record<string, unknown>;
    if (dados === null || typeof dados !== "object" || Array.isArray(dados)) {
      throw new Error("o bloco de dados deve ser um mapa");
    }
    if (meta === null || typeof meta !== "object" || Array.isArray(meta)) {
      throw new Error("o frontmatter deve ser um mapa");
    }
    return { ...normalizeObject(meta), ...normalizeObject(dados) };
  } catch (error) {
    throw new KnowledgeLoaderError(
      `${file}: YAML inválido (${(error as Error).message})`,
    );
  }
}

function requireFields(
  data: Record<string, unknown>,
  required: readonly string[],
  file: string,
): void {
  for (const field of required) {
    const value = data[field];
    if (value === undefined || value === null || value === "") {
      throw new KnowledgeLoaderError(`${file}: campo obrigatório "${field}" ausente`);
    }
  }
}

export function loadKnowledge(gameSlug: string, root = "openwiki"): KnowledgeIndex {
  const gameDir = join(root, gameSlug);
  if (!existsSync(gameDir)) {
    throw new KnowledgeLoaderError(`${gameDir}: base de conhecimento do jogo ausente`);
  }

  const schemaFile = join(gameDir, "schema.md");
  if (!existsSync(schemaFile)) {
    throw new KnowledgeLoaderError(
      `${schemaFile}: schema do jogo ausente`,
    );
  }
  const schema = parseSchemaTable(readFileSync(schemaFile, "utf8"), schemaFile);

  const pages: {
    type: string;
    data: Record<string, unknown>;
  }[] = [];

  for (const entry of schema) {
    const dirPath = join(gameDir, entry.dir);
    if (!existsSync(dirPath)) continue;
    const files = readdirSync(dirPath).filter(
      (f) => f.endsWith(".md") && f !== "index.md",
    );
    for (const file of files) {
      const path = join(dirPath, file);
      const text = readFileSync(path, "utf8");
      const data = schemaData(text, path);
      if (data["type"] !== entry.type) {
        throw new KnowledgeLoaderError(
          `${path}: "type" esperado "${entry.type}", recebido ${JSON.stringify(data["type"])}`,
        );
      }
      requireFields(data, entry.required, path);
      pages.push({ type: entry.type, data });
    }
  }

  const byType = (type: string) =>
    pages.filter((p) => p.type === type).map((p) => p.data);

  const entities: Record<string, Record<string, unknown>[]> = {};
  for (const entry of schema) {
    entities[entry.type] = byType(entry.type);
  }

  return {
    game: gameSlug,
    areas: byType("area") as unknown as KnowledgeArea[],
    levels: byType("level") as unknown as KnowledgeLevel[],
    switchPalaces: byType("switch-palace") as unknown as KnowledgeSwitchPalace[],
    powerUps: byType("power-up") as unknown as KnowledgePowerUp[],
    bosses: byType("boss") as unknown as KnowledgeBoss[],
    setores: byType("setor") as unknown as KnowledgeSetor[],
    recursos: byType("recurso") as unknown as KnowledgeRecurso[],
    ameacas: byType("ameaca") as unknown as KnowledgeAmeaca[],
    refugios: byType("refugio") as unknown as KnowledgeRefugio[],
    entities,
  };
}
