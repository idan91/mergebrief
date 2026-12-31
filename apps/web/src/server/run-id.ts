// Tells this server process from the one before it: a deploy, the only thing
// that changes the scripts a page asks for, always starts a new one.
import "@tanstack/react-start/server-only";

export const SERVER_RUN_ID: string = crypto.randomUUID();
