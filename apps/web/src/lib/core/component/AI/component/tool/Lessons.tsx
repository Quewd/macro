import Lightbulb from '@phosphor-icons/core/regular/lightbulb.svg';
import { createSignal } from 'solid-js';
import { BaseTool } from './BaseTool';
import { Tool } from './Tool';
import { createToolRenderer, type RenderContext } from './ToolRenderer';

function LessonCall(props: {
  label: string;
  text: string | undefined;
  status: string;
  renderContext: RenderContext['renderContext'];
}) {
  const [expanded, setExpanded] = createSignal(false);
  return (
    <BaseTool
      icon={Lightbulb}
      renderContext={props.renderContext}
      type="call"
      response={
        expanded() && props.text !== undefined ? (
          <pre class="whitespace-pre-wrap break-words p-3 font-sans text-sm text-ink">
            {props.text || 'No lessons apply.'}
          </pre>
        ) : undefined
      }
    >
      <div class="flex min-w-0 flex-1 items-center justify-between gap-3">
        <span>{props.label}</span>
        <Tool.ResultToggle
          expanded={expanded()}
          onToggle={() => setExpanded((value) => !value)}
          showToggle={props.text !== undefined}
          status={props.status}
        />
      </div>
    </BaseTool>
  );
}

export const getLessonsHandler = createToolRenderer({
  name: 'GetLessons',
  render: (ctx) => (
    <LessonCall
      label="Checked lessons"
      text={ctx.response?.data.lessons
        .map((lesson) => `${lesson.scope}: ${lesson.doInstead}`)
        .join('\n')}
      status={
        ctx.response
          ? `${ctx.response.data.lessons.length} ${ctx.response.data.lessons.length === 1 ? 'lesson' : 'lessons'}`
          : ''
      }
      renderContext={ctx.renderContext}
    />
  ),
});

export const recordLessonHandler = createToolRenderer({
  name: 'RecordLesson',
  render: (ctx) => (
    <LessonCall
      label="Learned a lesson"
      text={ctx.response?.data.doInstead}
      status={ctx.response ? 'Saved' : ''}
      renderContext={ctx.renderContext}
    />
  ),
});

export const rateLessonHandler = createToolRenderer({
  name: 'RateLesson',
  render: (ctx) => (
    <LessonCall
      label="Rated a lesson"
      text={ctx.response?.data.doInstead}
      status={ctx.response ? ctx.response.data.status : ''}
      renderContext={ctx.renderContext}
    />
  ),
});
