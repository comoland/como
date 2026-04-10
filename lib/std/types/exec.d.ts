/// <reference types="node" />

/**
 * High-level process execution (JS wrapper over `std:exec.go`).
 *
 * Module: std:exec
 * Usage: `import exec from 'std:exec'` or `import { command } from 'std:exec'`
 */

declare module 'std:exec' {
    /**
     * Rejection value from the native `run` op when the process exits non-zero (`exec.ExitError`).
     */
    export interface ExecExitError {
        message: string;
        code: number;
    }

    /**
     * Command builder returned by {@link command}.
     */
    export interface ExecCommand {
        /**
         * Set environment variables for the process (`KEY=value` strings).
         */
        env(values: string[]): ExecCommand;

        /**
         * Stream stdout: callback receives each write chunk from the process.
         * Chain before {@link run}; return value is `this` for fluent use.
         */
        stdout(handler: (chunk: ArrayBuffer) => void): ExecCommand;

        /**
         * Stream stderr: same chunk callback semantics as {@link stdout}.
         */
        stderr(handler: (chunk: ArrayBuffer) => void): ExecCommand;

        /**
         * Kill the process after `ms` milliseconds (uses native `kill`).
         */
        timeout(ms: number): ExecCommand;

        /**
         * Run with an internal stdout collector and return the full output as a `Buffer`.
         */
        start(): Promise<Buffer>;

        /**
         * Run the process. Rejects with a string, or {@link ExecExitError} on non-zero exit.
         */
        run(): Promise<void>;
    }

    /**
     * Create a command builder (does not run until {@link ExecCommand.run} or {@link ExecCommand.start}).
     *
     * @param executable - Binary name or path (no shell)
     * @param args - Arguments only (not including the executable)
     */
    export function command(executable: string, args: string[]): ExecCommand;

    export interface ExecModule {
        command: typeof command;
    }

    const exec: ExecModule;
    export default exec;
}
