import { Quewd } from '@macro-inc/sdk';
import { env } from '../../src/env';

const macro = new Quewd({}).requestedAs(env.MACRO_USER_ID);
const hooks = await macro.webhooks.list();
for (const h of hooks) {
  console.log({
    id: h.id,
    name: await h.name(),
    url: await h.endpointUrl(),
    status: await h.status(),
    createdAt: await h.createdAt(),
  });
}
