/** manifest：每个市场一份，detail 只挂一次。 */

import { describe, expect, it } from 'vitest';
import { VENUES } from '../src/shared/descriptor.ts';
import { eastmoneyManifests } from '../src/shared/manifest.ts';

describe('manifests', () => {
  it('每个市场一份 manifest，detail 只挂一次', () => {
    const manifests = eastmoneyManifests();
    expect(manifests.map((m) => m.id)).toEqual(VENUES.map((v) => v.id));
    expect(manifests.filter((m) => m.facets.detail !== undefined)).toHaveLength(1);
    expect(manifests[0]!.facets.detail).toBeDefined();
  });
});
