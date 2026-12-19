import { unzipSync } from 'fflate';

/** One skill read from a file, ready for `createSkill`. */
export type SkillDraft = {
  name: string;
  /** When to use it: one line, starting "Use when". */
  description: string;
  markdown: string;
};

export type SkillSourceFile = { path: string; text: string };

const SKILL_FILE = /(^|\/)SKILL\.md$/i;
const MARKDOWN_FILE = /\.(md|markdown)$/i;
// A skill is a few pages of instructions; a zip holds a library, never a
// whole disk. Bounds the work a dropped archive can cause.
const MAX_FILES = 500;
const MAX_FILE_BYTES = 512 * 1024;

/**
 * Split `---` front matter (`name:` and `description:`, plain or quoted, one
 * line or folded) from the instructions that follow it.
 */
export function parseSkillMarkdown(
  source: string,
  fallbackName: string
): SkillDraft {
  const text = source.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const front = match?.[1] ?? '';
  const body = (match ? match[2] : text).trim();
  const field = (key: string): string => {
    const lines = front.split('\n');
    const start = lines.findIndex((line) => line.startsWith(`${key}:`));
    if (start < 0) return '';
    let value = lines[start].slice(key.length + 1).trim();
    // A folded or literal block (`>` / `|`) continues on indented lines.
    if (/^[>|][+-]?$/.test(value)) {
      const rest: string[] = [];
      for (const line of lines.slice(start + 1)) {
        if (!/^\s+/.test(line)) break;
        rest.push(line.trim());
      }
      value = rest.join(' ');
    }
    return value.replace(/^(['"])(.*)\1$/, '$2').trim();
  };
  const name = field('name') || fallbackName;
  const description = field('description') || firstLine(body);
  return {
    name,
    description: description.startsWith('Use when')
      ? description
      : `Use when ${lowerFirst(description || name)}`,
    markdown: body,
  };
}

function firstLine(body: string): string {
  const line = body
    .split('\n')
    .map((candidate) => candidate.replace(/^#+\s*/, '').trim())
    .find((candidate) => candidate !== '');
  return line ?? '';
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function folderName(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 2] : '';
}

function fileStem(path: string): string {
  const base = path.split('/').pop() ?? path;
  return base.replace(MARKDOWN_FILE, '');
}

/**
 * Every skill in a set of files: each `SKILL.md` is one skill named by its
 * folder; with none, each loose markdown file is one skill named by the file.
 */
export function skillsFromFiles(files: SkillSourceFile[]): SkillDraft[] {
  const skillFiles = files.filter((file) => SKILL_FILE.test(file.path));
  const chosen = skillFiles.length
    ? skillFiles
    : files.filter((file) => MARKDOWN_FILE.test(file.path));
  const seen = new Set<string>();
  return chosen.flatMap((file) => {
    if (!file.text.trim()) return [];
    // A SKILL.md is named by its folder; one picked on its own has no folder,
    // so its heading names it (never the file's own name, "SKILL").
    const isSkillFile = SKILL_FILE.test(file.path);
    const fallback = isSkillFile
      ? folderName(file.path) || firstLine(file.text) || 'Skill'
      : fileStem(file.path);
    const draft = parseSkillMarkdown(file.text, fallback);
    if (!draft.markdown) return [];
    const key = draft.name.toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [draft];
  });
}

/** The markdown files inside a zip archive, as text. */
export function readZip(bytes: Uint8Array): SkillSourceFile[] {
  let kept = 0;
  const entries = unzipSync(bytes, {
    filter: (entry) => {
      if (
        !MARKDOWN_FILE.test(entry.name) ||
        entry.name.startsWith('__MACOSX/') ||
        entry.originalSize > MAX_FILE_BYTES ||
        kept >= MAX_FILES
      )
        return false;
      kept += 1;
      return true;
    },
  });
  const decoder = new TextDecoder();
  return Object.entries(entries)
    .slice(0, MAX_FILES)
    .map(([path, data]) => ({ path, text: decoder.decode(data) }));
}

/** Skills from what the user picked: markdown files, a folder, or a zip. */
export async function readSkillFiles(files: File[]): Promise<SkillDraft[]> {
  const sources: SkillSourceFile[] = [];
  for (const file of files.slice(0, MAX_FILES)) {
    if (/\.zip$/i.test(file.name)) {
      sources.push(...readZip(new Uint8Array(await file.arrayBuffer())));
    } else if (MARKDOWN_FILE.test(file.name) && file.size <= MAX_FILE_BYTES) {
      sources.push({
        path: file.webkitRelativePath || file.name,
        text: await file.text(),
      });
    }
  }
  return skillsFromFiles(sources);
}

/** `owner`, `repo` and an optional branch and folder from a GitHub address. */
export function parseGithubRepo(
  input: string
): { owner: string; repo: string; ref: string; folder: string } | undefined {
  const match = input
    .trim()
    .match(
      /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^/]+)(?:\/(.*))?)?\/?$/
    );
  if (!match) return undefined;
  return {
    owner: match[1],
    repo: match[2],
    ref: match[3] ?? 'HEAD',
    folder: (match[4] ?? '').replace(/\/$/, ''),
  };
}

type Fetcher = (url: string) => Promise<Response>;

/**
 * The markdown files of a public GitHub repository (or one folder of it),
 * read through the GitHub tree API and raw file host. Both allow browser
 * requests; private repositories are not reachable this way.
 */
export async function readGithubRepo(
  input: string,
  fetcher: Fetcher = (url) => fetch(url)
): Promise<SkillSourceFile[]> {
  const repo = parseGithubRepo(input);
  if (!repo) throw new Error('not a GitHub repository');
  const tree = await fetcher(
    `https://api.github.com/repos/${repo.owner}/${repo.repo}/git/trees/${repo.ref}?recursive=1`
  );
  if (!tree.ok) throw new Error(`GitHub answered ${tree.status}`);
  const body = (await tree.json()) as {
    tree?: { path: string; type: string; size?: number }[];
  };
  const prefix = repo.folder ? `${repo.folder}/` : '';
  const paths = (body.tree ?? [])
    .filter(
      (entry) =>
        entry.type === 'blob' &&
        entry.path.startsWith(prefix) &&
        MARKDOWN_FILE.test(entry.path) &&
        (entry.size ?? 0) <= MAX_FILE_BYTES
    )
    .map((entry) => entry.path);
  // Prefer SKILL.md files; fall back to every markdown file, bounded.
  const skillPaths = paths.filter((path) => SKILL_FILE.test(path));
  const chosen = (skillPaths.length > 0 ? skillPaths : paths).slice(0, 100);
  const files = await Promise.all(
    chosen.map(async (path) => {
      const response = await fetcher(
        `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${repo.ref}/${path}`
      );
      return response.ok ? { path, text: await response.text() } : undefined;
    })
  );
  return files.filter((file): file is SkillSourceFile => file !== undefined);
}
