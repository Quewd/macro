import { Model } from '@core/component/AI/constant/model';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  catalogGrantsPaid,
  noteServerCatalog,
  resetServerEntitlement,
  serverListsPaidModels,
} from './server-entitlement';

describe('server entitlement', () => {
  beforeEach(resetServerEntitlement);

  it('a free-tier-only catalog grants nothing', () => {
    expect(catalogGrantsPaid([{ id: Model.gemini4Hydrogen }])).toBe(false);
    noteServerCatalog([{ id: Model.gemini4Hydrogen }]);
    expect(serverListsPaidModels()).toBe(false);
  });

  it('a catalog with a paid model reads as paid', () => {
    noteServerCatalog([
      { id: Model.gemini4Hydrogen },
      { id: Model.sonnet55 },
    ]);
    expect(serverListsPaidModels()).toBe(true);
  });
});
