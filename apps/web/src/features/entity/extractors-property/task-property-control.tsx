import { PropertyIconControl } from '@property/component/PropertyIconControl';
import { SYSTEM_PROPERTY_IDS } from '@property/constants';
import { useBulkSaveEntityPropertiesMutation } from '@queries/properties/entity';
import { EntityType } from '@service-properties/generated/schemas/entityType';
import { createMemo } from 'solid-js';
import type { TaskEntityWithProperties } from '../types/entity';
import { soupPropertyToProperty } from './property-helpers';

/** Compact status editor before the task title. Tasks show no priority
 * (Eric 2026-12-19), so Status is the only property it takes. */
export function TaskPropertyControl(props: {
  entity: Pick<TaskEntityWithProperties, 'id' | 'properties' | 'subType'>;
  property: 'status';
  /** False shows the value without offering to change it. */
  canEdit?: boolean;
}) {
  const definitionId = () => SYSTEM_PROPERTY_IDS.STATUS;
  const property = createMemo(() =>
    soupPropertyToProperty(
      props.entity.properties?.find(
        (property) =>
          property.definition.id === definitionId() &&
          property.definition.data_type === 'SELECT_STRING'
      ) ?? {
        id: `pending:${definitionId()}`,
        definition: {
          id: definitionId(),
          display_name: 'Status',
          data_type: 'SELECT_STRING',
          is_metadata: false,
          is_multi_select: false,
          is_system: true,
          owner: { scope: 'system' },
          specific_entity_type: null,
          created_at: new Date(0).toISOString(),
          updated_at: new Date(0).toISOString(),
        },
      }
    )
  );
  const save = useBulkSaveEntityPropertiesMutation();

  return (
    <PropertyIconControl
      property={property()}
      canEdit={props.canEdit ?? true}
      completed={props.entity.subType.is_completed}
      onSave={(property, apiValues) =>
        save.mutateAsync({
          properties: [
            {
              entityId: props.entity.id,
              entityType: EntityType.TASK,
              property,
              apiValues,
            },
          ],
        })
      }
    />
  );
}
