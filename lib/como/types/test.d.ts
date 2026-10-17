declare module 'como:test' {
    import { default as assert } from 'como:assert';
    import { default as expect } from 'como:expect';
    import { default as mock } from 'como:mock';
    export { assert, expect, mock };

    export type { MockFunction, ModuleMockHandle, ModuleOverrides } from 'como:mock';

    export function timeThis(): {
        end: () => number;
        get: () => number;
    };

    export function bench(): () => void;

    export function promiso(): {
        promise: Promise<void>;
        resolve: (value?: void | PromiseLike<void>) => void;
        reject: (reason?: any) => void;
    };

    export function sleep(ms: number): Promise<void>;
    export function awaitFor(condition: () => boolean): Promise<void>;

    export type Hook = () => Promise<any> | any;

    export function beforeEach(hook: Hook): void;
    export function afterEach(hook: Hook): void;
    export function beforeAll(hook: Hook): void;
    export function afterAll(hook: Hook): void;

    export function describe(
        name: string,
        fn: (ctx: {
            test: typeof test;
            assert: typeof assert;
            expect: typeof expect;
            mock: typeof mock;
            beforeEach: typeof beforeEach;
            afterEach: typeof afterEach;
            beforeAll: typeof beforeAll;
            afterAll: typeof afterAll;
        }) => Promise<void>
    ): Promise<void>;

    export function run(parallel?: number): void;

    export type ITest = {
        name: string;
        id: number;
        status: 'pending' | 'running' | 'done' | 'error' | 'skipped';
        duration: number;
        error?: Error;
        only?: boolean;
        suiteName?: string;
        reported?: boolean;
        fn: (...args: any[]) => Promise<any>;
        startTime: number;
    };

    export const suites: Array<{ name: string; tests: ITest[] }>;

    export const test: typeof testFn & {
        only: typeof testFn;
        skip: typeof testFn;
    };

    type TestFunction = (ctx: {
        expect: typeof expect;
        assert: typeof assert;
        mock: typeof mock;
        done: () => void;
    }) => Promise<any> | any;

    function testFn(name: string, fn: TestFunction, options?: { timeout?: number }): void;
}
