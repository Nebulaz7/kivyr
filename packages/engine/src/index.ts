/**
 * The paper engine: pure functions, no I/O.
 *
 * Nothing here reads a price, touches a socket, or knows Postgres exists. The
 * API and the worker both call these functions with data they fetched, which is
 * what lets the same math be unit tested in milliseconds and reused in two
 * processes without drift.
 */
export * from "./types.ts";
export * from "./decimal.ts";
export * from "./errors.ts";
export * from "./fill.ts";
export * from "./positions.ts";
export * from "./account.ts";
export * from "./pnl.ts";
export * from "./evaluate.ts";
export * from "./report.ts";
