// A read made once for all who ask for it.

/** A reader that answers, or throws, what the first call of `read` did. */
export function once(read) {
  let kept = null;
  return () => {
    if (!kept) {
      try {
        kept = { value: read() };
      } catch (error) {
        kept = { error };
      }
    }
    if (kept.error) throw kept.error;
    return kept.value;
  };
}
