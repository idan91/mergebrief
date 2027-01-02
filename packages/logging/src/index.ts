// ENTRY: the package's public surface (`package.json` `exports["."]`).

// The boundary: interface + factory. pino never leaks past logger.ts.
export { createLogger, type LogFields, type Logger } from "./logger";

// Trace context across the job queue: the enqueue's traceparent, the job's span.
export { readActiveTraceparent, runInJobSpan } from "./trace-context";

export {
  nameRequestSpan,
  traceMethods,
  traceStep,
  type SpanAttributes,
  type SpanHandle,
} from "./spans";

// Boundary sanitizer for error detail leaving the process (wire, DB).
export { sanitizeErrorDetail } from "./sanitize";

// An error whose message, stack and causes hold no bound query values.
export { removeQueryParams } from "./query-params";

// graphile-worker adapter (worker startup wiring), and the one-line reading of
// an error and its causes that its failed-job lines use.
export { createGraphileLogFactory, readMessageLines } from "./graphile";
