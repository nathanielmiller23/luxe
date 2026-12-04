/** In-memory fakes of Durable Object state and namespaces, for tests (not shipped: only imported by *.test.ts). */
import { DirectoryDurableObject } from "./directory";
import { RoomDurableObject } from "./room";

export function fakeState(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  const storage = {
    data,
    async get(key: string) {
      return data.get(key);
    },
    async put(keyOrEntries: string | Record<string, unknown>, value?: unknown) {
      if (typeof keyOrEntries === "string") data.set(keyOrEntries, value);
      else {
        const entries = Object.entries(keyOrEntries);
        if (entries.length > 128) throw new Error("put() takes at most 128 entries");
        for (const [k, v] of entries) data.set(k, v);
      }
    },
    async delete(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) data.delete(k);
    },
    async list({ prefix, reverse = false, limit }: { prefix: string; reverse?: boolean; limit?: number }) {
      const sorted = [...data].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1));
      if (reverse) sorted.reverse();
      return new Map(limit === undefined ? sorted : sorted.slice(0, limit));
    },
  };
  return { storage, blockConcurrencyWhile: <T>(fn: () => Promise<T>) => fn() } as unknown as DurableObjectState & { storage: typeof storage };
}

/** A namespace whose stubs are real Durable Object instances over fake storage, one per name. */
export function fakeNamespace<T extends DurableObject>(make: (state: DurableObjectState) => T) {
  const instances = new Map<string, { obj: T; state: ReturnType<typeof fakeState> }>();
  const ns = {
    instances,
    idFromName: (name: string) => name,
    get: (name: string) => {
      let entry = instances.get(name);
      if (!entry) {
        const state = fakeState();
        entry = { obj: make(state), state };
        instances.set(name, entry);
      }
      const obj = entry.obj;
      return { fetch: (r: Request) => (obj as unknown as { fetch(r: Request): Promise<Response> }).fetch(r) };
    },
  };
  return ns as typeof ns & DurableObjectNamespace;
}

export const TEST_SECRET = "worker-test-secret-0123456789";

/** A Worker env with real room and directory Durable Objects over fake storage. */
export function fakeWorkerEnv(allowedOrigins = "http://localhost:3000") {
  const ROOM = fakeNamespace((state) => new RoomDurableObject(state, { JOIN_TOKEN_SECRET: TEST_SECRET }));
  const DIRECTORY = fakeNamespace((state) => new DirectoryDurableObject(state, { ROOM }));
  return { ROOM, DIRECTORY, JOIN_TOKEN_SECRET: TEST_SECRET, ALLOWED_ORIGINS: allowedOrigins };
}
