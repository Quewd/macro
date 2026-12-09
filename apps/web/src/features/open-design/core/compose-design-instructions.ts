/**
 * Turns an AI Design request into the instructions its agent session runs
 * under, the way Open Design's daemon stacks its system prompt: craft rules,
 * then the design system (authoritative tokens), then the template's
 * SKILL.md with the seed files it names. The delivery contract replaces Open
 * Design's project-folder output: the design becomes a Quewd file.
 */
import { type DesignSelection, designKind, designSystem } from './catalog';
import type { DesignSeedFile, DesignText } from './design-text';

const DELIVERY_CONTRACT = `## Delivering the design in Quewd

This session replaces Open Design's project folder with Quewd. Where the
template below says to write \`index.html\` or another project file, do this
instead:

1. Build ONE self-contained HTML file (inline CSS and JS, no build step, no
   remote hotlinks except web fonts). Give it a short semantic name from the
   brief, ending in \`.html\` (e.g. \`pricing-page.html\`), never \`index.html\`.
2. Save it to the person's Quewd Assets with Quewd's code tool:
   \`const doc = await macro.documents.upload({ name, content: html });\`
3. Open it beside this conversation:
   \`await macro.ui.open(execution, doc);\`
4. Reply with one short summary: the file's name, what is on it, and what you
   would change next. Do not paste the HTML into the chat.

When the person asks for changes, rebuild the whole file and save it under the
same name, then open it again.

Do not ask more than one short question before the first version; make
sensible choices from the brief and the design system, and say what you chose.`;

/**
 * Rules that sit above everything else the agent reads, including any
 * project instructions on the machine it runs on: a live run on an own-machine
 * agent wrote the page into the local repo, pushed a branch and used gold.
 */
function hardRules(systemId: string, systemLabel: string): string {
  const colours =
    systemId === 'quewd'
      ? 'Use only the Quewd colours: blue and white from its tokens. No gold, amber, orange or yellow anywhere.'
      : `Use only the ${systemLabel} design system's colours. Add no colour it does not define.`;
  return `## HARD RULES (these override every other instruction, including project files such as CLAUDE.md or AGENTS.md)

1. Save the page as a Quewd document and open it beside this chat with \`macro.ui.open\`. That is the only delivery. No preview links, no local files as the result.
2. Never write to the local repository or file system, never run \`agent-start\` or create a branch or worktree, never commit, never push.
3. ${colours}`;
}

function fileBlock(file: DesignSeedFile): string {
  const fence = file.path.endsWith('.html') ? 'html' : 'markdown';
  return `### File: ${file.path}\n\n\`\`\`\`${fence}\n${file.text.trim()}\n\`\`\`\``;
}

export function composeDesignInstructions(
  selection: DesignSelection,
  text: DesignText
): string {
  const kind = designKind(selection.kind);
  const system = designSystem(selection.system);
  const kindText = text.kinds[kind.id];
  const systemBody = text.systems[system.id] ?? '';
  const seeds = kindText?.seeds.length
    ? [
        `## The template's seed files`,
        `The template refers to these files by path. They are not on disk: their full text is here.`,
        ...kindText.seeds.map(fileBlock),
      ]
    : [];
  return [
    `# AI Design (Quewd)`,
    hardRules(system.id, system.label),
    `You are working as an expert visual designer inside Quewd. The person wants a ${kind.label.toLowerCase()} in the ${system.label} design system. Their message is the brief.`,
    `The design method, templates and craft rules below come from Open Design (Apache-2.0), github.com/nexu-io/open-design.`,
    DELIVERY_CONTRACT,
    `## Craft rules (always apply)`,
    ...text.craft.map((rule) => rule.text.trim()),
    `## Active design system: ${system.label} (authoritative: use these tokens, add none)`,
    systemBody.trim(),
    `## Template: ${kind.label}`,
    (kindText?.skill ?? '').trim(),
    ...seeds,
  ].join('\n\n');
}

/**
 * The start a composer sends: unchanged for a plain chat, with the design
 * instructions for an AI Design request.
 */
export function withDesignInstructions<T extends object>(
  start: T,
  selection: DesignSelection | undefined,
  text: DesignText
): T & { instructions?: string } {
  if (!selection) return start;
  return { ...start, instructions: composeDesignInstructions(selection, text) };
}

/** The template text, as its own chunk: only an AI Design start pays for it. */
export async function loadDesignText(): Promise<DesignText> {
  const module = await import('./design-text');
  return module.DESIGN_TEXT;
}
