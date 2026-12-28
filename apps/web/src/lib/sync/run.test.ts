import { beforeEach, describe, expect, it } from 'vitest';
import type { SyncMeta } from './plan';
import { runSync, type PushResult, type RemoteCopy, type SyncDocument, type SyncPorts } from './run';

interface Doc extends SyncDocument {
  body: string;
}

/** Serveur simulé : mêmes règles de révision que l'API. */
class FakeServer {
  rows = new Map<string, RemoteCopy<Doc>>();
  offline = false;
  failOn: string | null = null;

  push(document: Doc, baseRevision: number, deleted: boolean): PushResult<Doc> {
    if (this.offline || this.failOn === document.id) throw new Error('network');
    const current = this.rows.get(document.id) ?? null;
    if ((current?.revision ?? 0) !== baseRevision) return { ok: false, current };
    const revision = baseRevision + 1;
    this.rows.set(document.id, { revision, deleted, document });
    return { ok: true, revision };
  }
}

class Device {
  docs = new Map<string, { document: Doc; updatedAt: number }>();
  metas = new Map<string, SyncMeta>();
  private clock = 1000;
  private copies = 0;
  constructor(
    private readonly server: FakeServer,
    private readonly name: string,
  ) {}

  edit(id: string, body: string, name = id): void {
    this.docs.set(id, { document: { id, name, body }, updatedAt: (this.clock += 10) });
  }

  sync() {
    const ports: SyncPorts<Doc> = {
      local: {
        list: async () => [...this.docs.values()].map((entry) => ({ id: entry.document.id, updatedAt: entry.updatedAt })),
        read: async (id) => this.docs.get(id),
        write: async (document) => {
          const updatedAt = (this.clock += 10);
          this.docs.set(document.id, { document, updatedAt });
          return updatedAt;
        },
        remove: async (id) => void this.docs.delete(id),
      },
      meta: {
        all: async () => [...this.metas.values()],
        set: async (meta) => void this.metas.set(meta.id, meta),
        remove: async (id) => void this.metas.delete(id),
      },
      remote: {
        list: async () => {
          if (this.server.offline) throw new Error('network');
          return [...this.server.rows.entries()].map(([id, row]) => ({ id, revision: row.revision, deleted: row.deleted }));
        },
        read: async (id) => this.server.rows.get(id) ?? null,
        push: async (document, baseRevision, deleted) => this.server.push(document, baseRevision, deleted),
      },
      duplicate: (document, name) => ({ ...document, id: `${document.id}-copy-${this.name}-${(this.copies += 1)}`, name }),
      conflictName: (name) => `${name} (copie en conflit)`,
    };
    return runSync(ports);
  }

  body(id: string): string | undefined {
    return this.docs.get(id)?.document.body;
  }
}

let server: FakeServer;
let phone: Device;
let laptop: Device;

beforeEach(() => {
  server = new FakeServer();
  phone = new Device(server, 'phone');
  laptop = new Device(server, 'laptop');
});

describe('runSync between two devices', () => {
  it('carries a new creation from one device to the other', async () => {
    phone.edit('a', 'v1');
    expect((await phone.sync()).pushed).toEqual(['a']);
    expect((await laptop.sync()).pulled).toEqual(['a']);
    expect(laptop.body('a')).toBe('v1');
  });

  it('settles: a second pass on both devices changes nothing', async () => {
    phone.edit('a', 'v1');
    await phone.sync();
    await laptop.sync();
    for (const device of [phone, laptop]) {
      expect(await device.sync()).toEqual({ pushed: [], pulled: [], removed: [], conflicts: [], failed: [] });
    }
  });

  it('carries an edit back', async () => {
    phone.edit('a', 'v1');
    await phone.sync();
    await laptop.sync();
    laptop.edit('a', 'v2');
    await laptop.sync();
    await phone.sync();
    expect(phone.body('a')).toBe('v2');
    expect(server.rows.get('a')?.revision).toBe(2);
  });

  it('keeps both versions when the two devices edit the same creation', async () => {
    phone.edit('a', 'v1', 'Table');
    await phone.sync();
    await laptop.sync();
    phone.edit('a', 'from phone', 'Table');
    laptop.edit('a', 'from laptop', 'Table');
    await phone.sync();
    const report = await laptop.sync();

    expect(report.conflicts).toHaveLength(1);
    expect(laptop.body('a')).toBe('from phone');
    const copyId = report.conflicts[0]?.copyId ?? '';
    expect(laptop.docs.get(copyId)?.document).toMatchObject({ body: 'from laptop', name: 'Table (copie en conflit)' });

    // Au passage suivant, la copie devient une création à part entière, visible partout.
    expect((await laptop.sync()).pushed).toEqual([copyId]);
    await phone.sync();
    expect(phone.body(copyId)).toBe('from laptop');
    expect(phone.body('a')).toBe('from phone');
  });

  it('propagates a deletion and forgets it', async () => {
    phone.edit('a', 'v1');
    await phone.sync();
    await laptop.sync();
    phone.docs.delete('a');
    expect((await phone.sync()).removed).toEqual(['a']);
    expect((await laptop.sync()).removed).toEqual(['a']);
    expect(laptop.docs.has('a')).toBe(false);
    expect(server.rows.get('a')?.deleted).toBe(true);
    expect(laptop.metas.size + phone.metas.size).toBe(0);
  });

  it('lets an edit win over a deletion made elsewhere', async () => {
    phone.edit('a', 'v1');
    await phone.sync();
    await laptop.sync();
    phone.docs.delete('a');
    laptop.edit('a', 'still needed');
    await laptop.sync();
    await phone.sync();
    expect(phone.body('a')).toBe('still needed');
  });

  it('brings a creation back when it was deleted here but edited elsewhere first', async () => {
    phone.edit('a', 'v1');
    await phone.sync();
    await laptop.sync();
    laptop.edit('a', 'v2');
    phone.docs.delete('a');
    await phone.sync();
    expect(server.rows.get('a')?.deleted).toBe(true);
    await laptop.sync();
    expect(server.rows.get('a')).toMatchObject({ deleted: false, revision: 3 });
    await phone.sync();
    expect(phone.body('a')).toBe('v2');
  });

  it('loses nothing while offline and catches up afterwards', async () => {
    phone.edit('a', 'v1');
    server.offline = true;
    await expect(phone.sync()).rejects.toThrow();
    expect(phone.body('a')).toBe('v1');
    server.offline = false;
    expect((await phone.sync()).pushed).toEqual(['a']);
  });

  it('keeps going when one creation fails', async () => {
    phone.edit('a', 'v1');
    phone.edit('b', 'v1');
    server.failOn = 'a';
    const report = await phone.sync();
    expect(report.failed).toEqual(['a']);
    expect(report.pushed).toEqual(['b']);
    server.failOn = null;
    expect((await phone.sync()).pushed).toEqual(['a']);
  });
});
