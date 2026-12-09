/**
 * Turns an AI Design request into the instructions its agent session runs
 * under, the way Open Design's daemon stacks its system prompt: craft rules,
 * then the design system (authoritative tokens), then the template's
 * SKILL.md with the seed files it names. The delivery contract replaces Open
 * Design's project-folder output: the design becomes a Quewd file.
 */
import {
  CRAFT_RULES,
  type DesignSelection,
  type DesignSeedFile,
  designKind,
  designSystem,
} from './catalog';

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

function fileBlock(file: DesignSeedFile): string {
  const fence = file.path.endsWith('.html') ? 'html' : 'markdown';
  return `### File: ${file.path}\n\n\`\`\`\`${fence}\n${file.text.trim()}\n\`\`\`\``;
}

export function composeDesignInstructions(selection: DesignSelection): string {
  const kind = designKind(selection.kind);
  const system = designSystem(selection.system);
  const seeds = kind.seeds.length
    ? [
        `## The template's seed files`,
        `The template refers to these files by path. They are not on disk: their full text is here.`,
        ...kind.seeds.map(fileBlock),
      ]
    : [];
  return [
    `# AI Design (Quewd)`,
    `You are working as an expert visual designer inside Quewd. The person wants a ${kind.label.toLowerCase()} in the ${system.label} design system. Their message is the brief.`,
    `The design method, templates and craft rules below come from Open Design (Apache-2.0), github.com/nexu-io/open-design.`,
    DELIVERY_CONTRACT,
    `## Craft rules (always apply)`,
    ...CRAFT_RULES.map((rule) => rule.text.trim()),
    `## Active design system: ${system.label} (authoritative: use these tokens, add none)`,
    system.body.trim(),
    `## Template: ${kind.label}`,
    kind.skill.trim(),
    ...seeds,
  ].join('\n\n');
}

/** A composer start, as far as design mode is concerned. */
type StartWithInstructions = { instructions?: string };

/**
 * The start a composer sends: unchanged for a plain chat, with the design
 * instructions for an AI Design request.
 */
export function withDesignInstructions<T extends StartWithInstructions>(
  start: T,
  selection: DesignSelection | undefined
): T {
  if (!selection) return start;
  return { ...start, instructions: composeDesignInstructions(selection) };
}
