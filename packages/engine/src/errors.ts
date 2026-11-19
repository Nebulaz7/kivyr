/**
 * Structured failures, never silent ones.
 *
 * `toJSON()` is the shape written into `paper_orders.rejection`, so a rejected
 * order says why in a form a dashboard or an agent can branch on. Agents should
 * read `code`, never the message.
 */
export type EngineErrorCode =
  | "INVALID_QTY"
  | "INVALID_PRICE"
  | "INVALID_BPS"
  | "INVALID_ORDER"
  | "INSUFFICIENT_CASH"
  | "INSUFFICIENT_POSITION";

export class EngineError extends Error {
  readonly code: EngineErrorCode;
  readonly detail: Record<string, string>;

  constructor(code: EngineErrorCode, message: string, detail: Record<string, string> = {}) {
    super(message);
    this.name = "EngineError";
    this.code = code;
    this.detail = detail;
  }

  /** The value stored in `paper_orders.rejection`. */
  toJSON(): { code: EngineErrorCode; message: string } & Record<string, string> {
    return { code: this.code, message: this.message, ...this.detail };
  }
}
