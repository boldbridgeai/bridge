// A tool's failure, said for the person: why (one plain sentence) and fix (what would make it work,
// or null when there's nothing to do). Shown as it is, so it never names code or a file of Bridge AI's.
export class ToolError extends Error {
  constructor(message, fix = null) { super(message); this.fix = fix; this.said = true }
}
export const why = (message, fix = null) => new ToolError(message, fix)
