/**
 * A per-request memo for the two things a task run reads off disk.
 *
 * One request drives a task through several states, and three of them want the
 * same skill document and the same canvas snapshot: `understanding` reads both
 * to interpret the instruction, `reading-skill` and `reading-canvas` read one
 * each only so the UI can show that step happening, and `compiling-prompt`
 * reads both again to build the prompt. That is three directory walks and
 * three file reads for one unchanging document.
 *
 * The two middle reads are the clearest waste: they throw their result away.
 * They exist to make a status real, and a memo keeps them real — the step still
 * runs and still reports — while charging the disk once.
 *
 * The cache is created per request and never shared between them. A skill file
 * the user edits between two runs has to be picked up by the next run, and a
 * module-level cache would serve them the old text until the process restarted.
 * That is also why the key includes the identifier, not just the task: a task
 * pointed at a different snapshot must not be handed the previous one.
 */
export type TaskResourceCache<TContext, TSkill> = {
  context(key: string, load: () => Promise<TContext>): Promise<TContext>
  skill(key: string, load: () => Promise<TSkill>): Promise<TSkill>
}

export function createTaskResourceCache<TContext, TSkill>(): TaskResourceCache<
  TContext,
  TSkill
> {
  // Promises, not values: two states in the same tick could otherwise both
  // start a read before either finished, which is the case the memo exists to
  // remove.
  const contexts = new Map<string, Promise<TContext>>()
  const skills = new Map<string, Promise<TSkill>>()

  const memoize = <T>(store: Map<string, Promise<T>>, key: string, load: () => Promise<T>) => {
    const cached = store.get(key)
    if (cached) return cached
    const pending = load().catch((error: unknown) => {
      // A failed read must not be remembered. The next state would inherit the
      // failure even if whatever caused it — a file being written, a
      // permission being fixed — is already gone.
      store.delete(key)
      throw error
    })
    store.set(key, pending)
    return pending
  }

  return {
    context: (key, load) => memoize(contexts, key, load),
    skill: (key, load) => memoize(skills, key, load),
  }
}
