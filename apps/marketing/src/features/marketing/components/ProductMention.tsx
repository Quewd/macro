import SkillsIcon from '@icon/system/regular/blueprint.svg';
import SnippetsIcon from '@icon/system/regular/brackets-curly.svg';
import CrmIcon from '@icon/system/regular/buildings.svg';
import CalendarIcon from '@icon/system/regular/calendar-blank.svg';
import LinkIcon from '@icon/system/regular/calendar-check.svg';
import ChatIcon from '@icon/system/regular/chats-circle.svg';
import FormsIcon from '@icon/system/regular/clipboard-text.svg';
import RoutinesIcon from '@icon/system/regular/clock-clockwise.svg';
import DatabaseIcon from '@icon/system/regular/database.svg';
import MailIcon from '@icon/system/regular/envelope.svg';
import DocsIcon from '@icon/system/regular/file.svg';
import DriveIcon from '@icon/system/regular/folder-simple.svg';
import GitHubIcon from '@icon/system/regular/git-pull-request.svg';
import TasksIcon from '@icon/system/regular/list-checks.svg';
import CallsIcon from '@icon/system/regular/phone-call.svg';
import CanvasIcon from '@icon/system/regular/shapes.svg';
import AgentsIcon from '@icon/system/regular/sparkle.svg';
import SpreadsheetsIcon from '@icon/system/regular/table.svg';
import TagsIcon from '@icon/system/regular/tag.svg';
import { For, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import './product-mention.css';

const products = [
  { name: 'Quewd Mail', aliases: ['@emails'], href: '/email', icon: MailIcon },
  { name: 'Quewd CRM', href: '/crm', icon: CrmIcon },
  {
    name: 'Quewd Chat',
    aliases: ['@messages'],
    href: '/channels',
    icon: ChatIcon,
  },
  {
    name: 'Quewd Tasks',
    aliases: ['@tasks', '@Task'],
    href: '/tasks',
    icon: TasksIcon,
  },
  { name: 'Quewd Docs', href: '/documents', icon: DocsIcon },
  { name: 'Quewd Calls', href: '/calls', icon: CallsIcon },
  { name: 'Quewd Agents', href: '/agents', icon: AgentsIcon },
  { name: 'Quewd Calendar', href: '/calendar', icon: CalendarIcon },
  { name: 'Quewd Databases', href: '/databases', icon: DatabaseIcon },
  { name: 'Quewd Booking Links', href: '/booking-links', icon: LinkIcon },
  { name: 'Quewd Drive', href: '/drive', icon: DriveIcon },
  { name: 'Quewd Forms', href: '/forms', icon: FormsIcon },
  { name: 'Quewd Spreadsheets', href: '/spreadsheets', icon: SpreadsheetsIcon },
  { name: 'Quewd Canvas', href: '/canvas', icon: CanvasIcon },
  { name: 'Quewd Routines', href: '/routines', icon: RoutinesIcon },
  { name: 'Quewd Skills', href: '/skills', icon: SkillsIcon },
  { name: 'Quewd Snippets', href: '/snippets', icon: SnippetsIcon },
  { name: 'Quewd GitHub', href: '/github', icon: GitHubIcon },
  { name: 'Quewd Tags', href: '/docs/product/tagging', icon: TagsIcon },
];
const mentionTokens = new Map(
  products.flatMap((product) =>
    [product.name, ...(product.aliases ?? [])].map(
      (token) => [token, product] as const
    )
  )
);
const productNames = new RegExp(
  `(${[...mentionTokens.keys()].join('|')})`,
  'g'
);

/**
 * Explicit product names in section copy become navigable product mentions.
 * Punctuation after a name stays on the mention's line.
 */
export function ProductCopy(props: { text: string }) {
  const parts = () => {
    const pieces = props.text.split(productNames);
    return pieces.map((text, index) => {
      const product = mentionTokens.get(text);
      if (product) {
        const after = pieces[index + 1]?.match(/^[.,;:!?)’]+/)?.[0] ?? '';
        return { product, label: text.replace(/^(Quewd |@)/, ''), text: after };
      }
      // The punctuation was drawn with the mention before it.
      const led = index > 0 && mentionTokens.has(pieces[index - 1]);
      return { text: led ? text.replace(/^[.,;:!?)’]+/, '') : text };
    });
  };
  return (
    <For each={parts()}>
      {(part) => (
        <Show when={part.product} fallback={part.text}>
          {(product) => (
            <span class="product-mention-line">
              <a class="product-mention" href={product().href}>
                <Dynamic component={product().icon} aria-hidden="true" />
                <span>{part.label}</span>
              </a>
              {part.text}
            </span>
          )}
        </Show>
      )}
    </For>
  );
}
