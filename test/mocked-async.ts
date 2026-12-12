import type { Mock } from "vitest";

// Chrome's API types declare every async function twice, with a promise and with a callback, and vi.mocked() types the
// mock from the last declaration: the callback one, which returns void. This types it as returning a promise instead.
export function mockedAsync(fn: unknown): Mock<(...args: any[]) => Promise<any>> {
  return fn as Mock<(...args: any[]) => Promise<any>>;
}
