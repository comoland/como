/**
 * Sandbox module for isolated JavaScript execution
 *
 * Module: como:sandbox
 * Usage: import { run } from 'como:sandbox'
 *
 * Each call spins up a fresh QuickJS runtime with builtins only (Math, JSON, Date, …),
 * captured `console.log`, and optional parent `call` bridging. No modules, fs, or network.
 */

declare module 'como:sandbox' {
    export interface SandboxErrorInfo {
        message: string;
        stack?: string;
        name?: string;
        /** 1-based line in user code (stack frames adjusted for sandbox wrapper) */
        line?: number | null;
        column?: number | null;
        /** Source text of that line in the user code */
        code?: string | null;
    }

    /**
     * Outcome of a sandbox run. `error` is null when `ok` is true; otherwise a string
     * (runtime failure) or structured error from thrown code / parent `call`.
     */
    export interface SandboxResult {
        ok: boolean;
        result?: unknown;
        stdout: string;
        error: string | SandboxErrorInfo | null;
    }

    export interface SandboxRunOptions {
        /** Parent callback invoked from sandbox via `call(...args)` */
        call?: (...args: any[]) => unknown | Promise<unknown>;
        /** Max runtime in milliseconds (default 10000) */
        timeout?: number;
        /** Heap limit in bytes; must be &gt; 5MB (default 10MB) */
        maxMemory?: number;
        /** Code to inject into the sandbox */
        injectSandboxCode?: string;
    }

    /**
     * Run code in an isolated sandbox. User code is an async function body: use `return`
     * for results and `throw` for failures.
     */
    export function run(
        code: string | (() => unknown | Promise<unknown>),
        options?: SandboxRunOptions
    ): Promise<SandboxResult>;

    // export default { run };
}
