import { Button } from '@ui';
import { NewIcon as PlusIcon } from '@ui/icons';

export function NewProjectTaskButton(props: { onCreateTask: () => void }) {
  return (
    <Button variant="secondary" size="md" onClick={() => props.onCreateTask()}>
      <PlusIcon class="size-4" />
      New task
    </Button>
  );
}
