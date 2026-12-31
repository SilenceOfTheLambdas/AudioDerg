// Designs in progress are kept with the project, so a restart brings them back.
// Saving to the library is still what turns one into a sound.
import { useSfx } from "../features/sfx/store.ts";
import { type Family, useFamily } from "../features/synth/family.ts";
import { type DraftKey, ipc } from "../lib/ipc.ts";
import { enqueueWrite, guard, projectSession } from "../lib/store.ts";

function keep(key: DraftKey, value: unknown, current: () => unknown) {
  void enqueueWrite(
    `draft:${key}`,
    async (session) => {
      // A newer one is on its way.
      if (current() === value) await ipc.saveDraft(key, JSON.stringify(value), session);
    },
    true,
  );
}

// Only what someone changed has a history; what a studio opened by itself, or
// what was just restored, does not and is not written.
useSfx.subscribe(({ sound, past, future }, before) => {
  if (sound && sound !== before.sound && (past.length || future.length))
    keep("sound", sound, () => useSfx.getState().sound);
});
useFamily.subscribe(({ family, past, future }, before) => {
  if (family !== before.family && (past.length || future.length))
    keep("family", family, () => useFamily.getState().family);
});

async function read<T>(key: DraftKey): Promise<T | null> {
  const json = await ipc.draft(key);
  return json ? (JSON.parse(json) as T) : null;
}

/** Bring back what was being worked on in the project just opened. */
export async function restoreDrafts(session: string) {
  await guard(async () => {
    const family = await read<Family>("family");
    if (projectSession() === session && family?.current && family.a && family.b) {
      useFamily.setState({ family, past: [], future: [], preview: null });
    }
  });
  await guard(async () => {
    const sound = await read<Parameters<ReturnType<typeof useSfx.getState>["restore"]>[0]>("sound");
    if (projectSession() === session && sound?.graph) await useSfx.getState().restore(sound);
  });
}
