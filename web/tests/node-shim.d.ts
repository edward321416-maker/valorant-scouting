// Minimal typings for the Node modules the tests use, so tests type-check without adding @types/node.
declare module "node:test" {
  export function test(name: string, fn: () => void | Promise<void>): void;
}
declare module "node:assert/strict" {
  interface Assert {
    (value: unknown, message?: string): void;
    ok(value: unknown, message?: string): asserts value;
    equal(actual: unknown, expected: unknown, message?: string): void;
    deepEqual(actual: unknown, expected: unknown, message?: string): void;
    notEqual(actual: unknown, expected: unknown, message?: string): void;
    throws(fn: () => unknown, expected?: RegExp | object): void;
  }
  const assert: Assert;
  export default assert;
}
declare module "node:fs" {
  export function readFileSync(path: URL | string, encoding: "utf8" | "latin1"): string;
  export function readdirSync(path: URL | string, options: { recursive: true }): (string | { toString(): string })[];
  export function statSync(path: URL | string): { size: number };
  export function existsSync(path: string): boolean;
}
// Used by vite.config.ts (dev server only), which the build's type check also reads.
declare module "node:fs/promises" {
  export function readFile(path: string): Promise<Uint8Array>;
}
declare module "node:path" {
  export function join(...parts: string[]): string;
}
declare module "node:url" {
  export function fileURLToPath(url: URL | string): string;
}

declare module "node:vm" {
  export function runInNewContext(code: string, context: object): unknown;
}
