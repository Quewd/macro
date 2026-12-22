/**
 * Legacy Quew's create rule (title-from-description.ts on quewd.com): the
 * person writes the brief and the task's title is pulled from it, leaving
 * the brief itself intact. The brief here is the composer's markdown, so
 * links, images and list markers are read as their text first.
 */
const REQUEST_LEAD =
  /^(?:(?:hi|hey|hello)[^,!.?]*[,!]\s*|(?:can|could|would) you\s+|(?:please|kindly)\s+|(?:we|i) (?:need|want) (?:a|an)\s+|(?:we|i) (?:need|want|would like)(?: you)? to\s+)+/i;
const ACTION_LEAD =
  /^(?:add|adjust|animate|assemble|build|caption|change|check|clean|color|colour|create|cut|deliver|design|draft|edit|export|film|fix|make|produce|publish|record|remove|replace|review|shoot|trim|update|upload|write)\b/i;
const TITLE_LIMIT = 72;

function briefText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1');
}

/** A concise title from the brief: its first request, at most 72 characters. */
export function titleFromBrief(markdown: string): string {
  const description = briefText(markdown);
  const lines = description
    .split(/\n+/)
    .map((line) => line.trim().replace(/^(?:[>#*-]+\s*|\d+[.)]\s+)/, ''))
    .filter(
      (line) =>
        line &&
        !/^(?:https?:\/\/\S+$|source(?: comment)?:\s+|(?:hi|hey|hello)[^.!?]*[!,]$)/i.test(
          line
        )
    );
  const sentences = (lines.length ? lines : [description.trim()])
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((sentence) =>
      sentence
        .replace(REQUEST_LEAD, '')
        .replace(/[\s.!?,;:]+$/, '')
        .replace(/\s+/g, ' ')
    )
    .filter(Boolean);
  const sentence =
    sentences.find((item) => ACTION_LEAD.test(item)) ??
    sentences[0] ??
    description.trim();
  const characters = Array.from(sentence);
  if (!characters.length) return '';
  const capitalize = (value: string) => value[0].toUpperCase() + value.slice(1);
  if (characters.length <= TITLE_LIMIT) return capitalize(sentence);
  const excerpt = characters.slice(0, TITLE_LIMIT - 1).join('');
  const boundary = excerpt.lastIndexOf(' ');
  const cut =
    boundary >= TITLE_LIMIT / 2 ? excerpt.slice(0, boundary) : excerpt;
  return `${capitalize(cut.trimEnd())}\u2026`;
}
