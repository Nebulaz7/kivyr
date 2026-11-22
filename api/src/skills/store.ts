/**
 * The curated skills registry, read-only.
 *
 * Kivyr does not build a marketplace; it lists a handful of researched trading
 * skills with credit to their authors. Nothing here writes: the registry is
 * seeded, and an agent may read it and install one into a session.
 */
import { select } from "../db/client.ts";

export interface Skill {
  id: string;
  slug: string;
  name: string;
  author: string;
  sourceUrl: string;
  description: string;
  category: string;
  tractionNote: string | null;
  /** Set only after the skill has been run through Kivyr's own MCP tools. */
  mcpTested: boolean;
  /** Perps and memecoin strategies carry this tag. */
  beta: boolean;
  installPayload: unknown;
}

interface SkillDbRow {
  id: string;
  slug: string;
  name: string;
  author: string;
  source_url: string;
  description: string;
  category: string;
  traction_note: string | null;
  mcp_tested: boolean;
  beta: boolean;
  install_payload: unknown;
}

const COLUMNS =
  "id,slug,name,author,source_url,description,category,traction_note," +
  "mcp_tested,beta,install_payload";

export async function listSkills(): Promise<Skill[]> {
  const rows = await select<SkillDbRow>("skills", {
    select: COLUMNS,
    query: { order: "beta.asc,name.asc" },
  });
  return rows.map(toSkill);
}

export async function getSkillBySlug(slug: string): Promise<Skill | null> {
  const rows = await select<SkillDbRow>("skills", {
    select: COLUMNS,
    filters: { slug: `eq.${slug}` },
    limit: 1,
  });
  const row = rows[0];
  return row ? toSkill(row) : null;
}

export async function getSkillById(id: string): Promise<Skill | null> {
  const rows = await select<SkillDbRow>("skills", {
    select: COLUMNS,
    filters: { id: `eq.${id}` },
    limit: 1,
  });
  const row = rows[0];
  return row ? toSkill(row) : null;
}

function toSkill(row: SkillDbRow): Skill {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    author: row.author,
    sourceUrl: row.source_url,
    description: row.description,
    category: row.category,
    tractionNote: row.traction_note,
    mcpTested: row.mcp_tested,
    beta: row.beta,
    installPayload: row.install_payload,
  };
}
