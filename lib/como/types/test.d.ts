declare module 'como:test' {
    import { default as assert } from 'como:assert';
    import { default as expect } from 'como:expect';
    export { assert, expect };
    export function timeThis(): {
        end: () => number;
        get: () => number;
    };

    export function bench(): () => void;

    export type BenchResult = {
        name: string;
        iterations: number;
        totalMs: number;
        avgMs: number;
        minMs: number;
        maxMs: number;
        opsPerSec: number;
    };

    export type StressResult = {
        name: string;
        iterations: number;
        durationMs: number;
        errors: number;
        opsPerSec: number;
        avgMs: number;
    };

    export type BenchOptions = {
        iterations?: number;
        warmup?: number;
    };

    export type StressOptions = {
        durationMs?: number;
        iterations?: number;
        concurrency?: number;
        progressEvery?: number;
    };

    export function benchSync(name: string, fn: () => void, options?: BenchOptions): BenchResult;
    export function benchAsync(name: string, fn: () => Promise<void> | void, options?: BenchOptions): Promise<BenchResult>;
    export function timeThese(
        cases: Record<string, () => void | Promise<void>>,
        options?: BenchOptions & { title?: string }
    ): Promise<BenchResult[]>;
    export function stress(
        name: string,
        fn: () => void | Promise<void>,
        options?: StressOptions
    ): Promise<StressResult>;
    export function printBenchTable(results: BenchResult[]): void;
    export function printStressResult(result: StressResult): void;
    export function benchmarkSuite(title: string, fn: () => void | Promise<void>): Promise<void>;

    export function sleep(ms: number): Promise<void>;
    export function awaitFor(condition: () => boolean): Promise<void>;
    export function describe(
        name: string,
        fn: (ctx: { test: typeof test; assert: typeof assert; expect: typeof expect }) => Promise<void>
    ): Promise<void>;
    export function run(parallel?: number): void;

    export const test: typeof testFn & {
        only: typeof testFn;
        skip: typeof testFn;
    };

    type TestFunction = (ctx: {
        expect:  typeof expect;
        assert: typeof assert;
        done: () => void;
    }) => Promise<any> | any;

    function testFn(name: string, fn: TestFunction, options?: { timeout?: number }): void;
}
