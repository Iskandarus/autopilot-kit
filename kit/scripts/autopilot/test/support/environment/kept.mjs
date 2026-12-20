// What a recording fake keeps of the environment a call was given: the variables its tests read, by exact name, and nothing else.

/** The variables of `env` named in `names` that it holds; an environment of a call without one gives `{}`. */
export const keptEnvironment = (env, names) => Object.fromEntries(names.filter((name) => Object.hasOwn(env ?? {}, name)).map((name) => [name, env[name]]));
