declare module 'como:bench' {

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
}
