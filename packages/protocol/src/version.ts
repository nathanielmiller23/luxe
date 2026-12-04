/**
 * The protocol version this package implements. Bump whenever a frame shape
 * changes in a way that isn't backward compatible. The server rejects a
 * `join`/`resume` whose `protocolVersion` doesn't match with a typed
 * `protocol_mismatch` error rather than attempting silent best-effort
 * compatibility.
 */
export const PROTOCOL_VERSION = "1" as const;
