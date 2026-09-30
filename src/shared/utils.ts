export function isOrphanedError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    const msg = String(err).toLowerCase();
    return (
      msg.includes('receiving end does not exist') ||
      msg.includes('could not establish connection') ||
      msg.includes('extension context invalidated')
    );
  }
  const msg = err.message.toLowerCase();
  return (
    msg.includes('receiving end does not exist') ||
    msg.includes('could not establish connection') ||
    msg.includes('extension context invalidated')
  );
}
