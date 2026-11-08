/**
 * Sandbox module for isolated JavaScript execution
 *
 * Module: como:sandbox.go
 * Usage: import * as sandbox from 'como:sandbox.go'
 *
 * Creates a fresh, isolated QuickJS runtime per call. The sandbox exposes
 * only JavaScript builtins (Math, JSON, Date, Array, String, etc.) plus
 * a `console.log` that captures to stdout. No modules, no fetch, no fs,
 * no network — nothing that isn't explicitly allowed.
 */

declare module 'como:sandbox' {
    /**
     * The result of a sandbox execution.
     */
    export interface SandboxResult {
        /** True when the code completed without throwing */
        ok: boolean;
        /** The return value of the code, if any. Undefined when absent. */
        result?: any;
        /** Everything `console.log` wrote, joined by newlines. */
        stdout: string;
        /** The error message, when `ok` is false. Empty when true. */
        error: string;
    }

    /**
     * Run JavaScript code in an isolated sandbox.
     *
     * Each call creates a fresh QuickJS runtime and context with no modules
     * registered. The code sees only JS builtins and `console.log`.
     *
     * @param code - The JavaScript code to execute.
     * @param memoryLimit - Memory limit in bytes (default 5242880 = 5MB).
     * @returns The execution result with stdout and return value.
     *
     * @example
     * const { ok, result, stdout } = await run('1 + 1');
     * // ok: true, result: 2, stdout: ''
     *
     * @example
     * const { stdout } = await run('console.log("hello")');
     * // stdout: 'hello'
     */
    export function run(code: string, memoryLimit?: number): Promise<SandboxResult>;

    /**
     * The sandbox module.
     */
    export const sandbox: {
        run: typeof run;
    };

    export default sandbox;
}