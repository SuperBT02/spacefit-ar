import { describe, expect, it } from 'vitest';
import { planSync, type LocalCreation, type RemoteCreation, type SyncMeta } from './plan';

const local = (id: string, updatedAt = 100): LocalCreation => ({ id, updatedAt });
const meta = (id: string, baseRevision = 1, syncedUpdatedAt = 100): SyncMeta => ({ id, baseRevision, syncedUpdatedAt });
const remote = (id: string, revision = 1, deleted = false): RemoteCreation => ({ id, revision, deleted });

describe('planSync', () => {
  it('does nothing when both sides agree', () => {
    expect(planSync([local('a')], [meta('a')], [remote('a')])).toEqual([]);
    expect(planSync([], [], [])).toEqual([]);
  });

  it('sends a creation the server has never seen', () => {
    expect(planSync([local('a')], [], [])).toEqual([{ type: 'push', id: 'a', baseRevision: 0 }]);
  });

  it('fetches a creation made on another device', () => {
    expect(planSync([], [], [remote('a')])).toEqual([{ type: 'pull', id: 'a' }]);
  });

  it('ignores a creation deleted elsewhere that this device never had', () => {
    expect(planSync([], [], [remote('a', 2, true)])).toEqual([]);
  });

  it('sends a local edit from the revision it was based on', () => {
    expect(planSync([local('a', 150)], [meta('a', 3, 100)], [remote('a', 3)])).toEqual([{ type: 'push', id: 'a', baseRevision: 3 }]);
  });

  it('fetches a remote edit when the local copy is untouched', () => {
    expect(planSync([local('a')], [meta('a', 1)], [remote('a', 2)])).toEqual([{ type: 'pull', id: 'a' }]);
  });

  it('keeps both versions when the two sides were edited', () => {
    expect(planSync([local('a', 150)], [meta('a', 1, 100)], [remote('a', 2)])).toEqual([{ type: 'conflict', id: 'a' }]);
  });

  it('keeps both versions when the same id appears on both sides with no shared history', () => {
    expect(planSync([local('a')], [], [remote('a', 4)])).toEqual([{ type: 'conflict', id: 'a' }]);
  });

  it('propagates a local deletion', () => {
    expect(planSync([], [meta('a', 2)], [remote('a', 2)])).toEqual([{ type: 'push-delete', id: 'a', baseRevision: 2 }]);
  });

  it('lets a remote edit win over a local deletion', () => {
    expect(planSync([], [meta('a', 2)], [remote('a', 3)])).toEqual([{ type: 'pull', id: 'a' }]);
  });

  it('removes the local copy of a creation deleted elsewhere', () => {
    expect(planSync([local('a')], [meta('a', 1)], [remote('a', 2, true)])).toEqual([{ type: 'remove-local', id: 'a' }]);
  });

  it('lets a local edit win over a remote deletion', () => {
    expect(planSync([local('a', 150)], [meta('a', 1, 100)], [remote('a', 2, true)])).toEqual([{ type: 'push', id: 'a', baseRevision: 2 }]);
  });

  it('forgets a creation deleted on both sides', () => {
    expect(planSync([], [meta('a', 1)], [remote('a', 2, true)])).toEqual([{ type: 'forget', id: 'a' }]);
    expect(planSync([], [meta('a', 1)], [])).toEqual([{ type: 'forget', id: 'a' }]);
  });

  it('re-sends a creation the server no longer knows', () => {
    expect(planSync([local('a')], [meta('a', 5)], [])).toEqual([{ type: 'push', id: 'a', baseRevision: 0 }]);
  });

  it('handles each creation independently, in a stable order', () => {
    const actions = planSync([local('b', 150), local('c')], [meta('b', 1, 100), meta('d', 1)], [remote('a'), remote('b'), remote('d', 1)]);
    expect(actions).toEqual([
      { type: 'pull', id: 'a' },
      { type: 'push', id: 'b', baseRevision: 1 },
      { type: 'push', id: 'c', baseRevision: 0 },
      { type: 'push-delete', id: 'd', baseRevision: 1 },
    ]);
  });
});
