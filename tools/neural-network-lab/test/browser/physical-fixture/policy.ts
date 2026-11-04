// Shared by the browser recorder and its local upload endpoint.
export const recordingPolicy = Object.freeze({
  defaultDurationMs: 300_000,
  durationsMs: [120_000, 300_000, 600_000] as readonly number[],
  maxEvents: 60_000,
  maxStates: 60_000,
  maxCanonicalEntries: 4_000,
  maxCanonicalUnits: 8 * 1024 * 1024,
  maxReportBytes: 128 * 1024 * 1024,
});
