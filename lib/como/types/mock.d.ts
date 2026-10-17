/**
 * Mocking helpers
 *
 * Module: como:mock
 * Usage: import mock from 'como:mock'
 *        import { mock } from 'como:test'
 *
 * Note: QuickJS exposes ES module namespaces as read-only exotic objects
 * (assignment throws even though descriptors report `writable: true`).
 * `mock.module()` therefore writes through the module's native live binding via
 * `JS_SetModuleExport` (exposed as the `como:mock.go` helper), which every
 * importer observes — including already-loaded modules. Restoring rewrites the
 * original values. This is Como-specific behavior.
 */

declare module 'como:mock' {
    /** A single recorded call result. */
    export type MockResult = { type: 'return'; value: any } | { type: 'throw'; error: any };

    /** A call-tracking function created by `fn()`. */
    export interface MockFunction {
        (...args: any[]): any;

        mock: {
            /** Arguments for each call. */
            calls: any[][];
            /** Return/throw outcome for each call. */
            results: MockResult[];
            /** Number of times the mock was called. */
            callCount(): number;
        };

        /** Replace the implementation. */
        mockImplementation(fn: (...args: any[]) => any): MockFunction;
        /** Always return `value`. */
        mockReturnValue(value: any): MockFunction;
        /** Always resolve with `value`. */
        mockResolvedValue(value: any): MockFunction;
        /** Clear recorded calls/results and restore the original implementation. */
        mockReset(): MockFunction;
        /** Alias of `mockReset`. */
        mockRestore(): MockFunction;
        /** Set a display name used in failure messages. */
        mockName(name: string): MockFunction;
        /** Get the display name. */
        getMockName(): string;
    }

    /** Handle returned by `module()`. */
    export interface ModuleMockHandle {
        /** The imported module namespace (mutated in place). */
        namespace: Record<string, any>;
        /** Restore the original exports. Idempotent. */
        restore(): void;
    }

    /**
     * Overrides for `module()`.
     * - A value replaces the export.
     * - The string `'spy'` wraps the original export in a `MockFunction` that
     *   delegates to the original implementation.
     */
    export type ModuleOverrides = Record<string, MockFunction | ((...args: any[]) => any) | 'spy' | any>;

    /** Options for `module()`. */
    export interface ModuleOptions {
        /**
         * Filename of the importing module. Relative specifiers resolve against
         * it, mirroring a static import from that file. Defaults to the caller
         * of `module()`, detected from the call stack.
         */
        importer?: string;
    }

    /** Create a call-tracking mock function. */
    export function fn(impl?: (...args: any[]) => any): MockFunction;

    /**
     * Replace exports of a module. The module is imported (same cached instance
     * other code sees) and the given exports are reassigned.
     */
    export function module(
        specifier: string,
        overrides?: ModuleOverrides,
        options?: ModuleOptions
    ): Promise<ModuleMockHandle>;

    /** Restore every module mocked via `module()`. */
    export function restoreAll(): void;

    /** Run `fn` with a per-test mock scope (auto-restores mocks created inside). */
    export function runInScope<T>(fn: () => Promise<T> | T): Promise<T>;

    const mock: {
        fn: typeof fn;
        module: typeof module;
        restoreAll: typeof restoreAll;
        runInScope: typeof runInScope;
    };

    export default mock;
}
