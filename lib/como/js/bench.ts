import colors from 'como:colors';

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

function benchNow() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function defaultIterations() {
    const value = Number(process.env.BENCH_ITERATIONS ?? 1000);
    return Number.isFinite(value) && value > 0 ? value : 1000;
}

function defaultWarmup(iterations: number) {
    const value = Number(process.env.BENCH_WARMUP ?? Math.min(25, Math.max(1, Math.floor(iterations / 20))));
    return Number.isFinite(value) && value >= 0 ? value : 0;
}

function defaultStressDuration() {
    const value = Number(process.env.BENCH_STRESS_MS ?? 3000);
    return Number.isFinite(value) && value > 0 ? value : 3000;
}

function defaultStressConcurrency() {
    const value = Number(process.env.BENCH_CONCURRENCY ?? 8);
    return Number.isFinite(value) && value > 0 ? value : 8;
}

function buildBenchResult(name: string, iterations: number, samples: number[]): BenchResult {
    const totalMs = samples.reduce((sum, value) => sum + value, 0);
    const minMs = samples.length ? Math.min(...samples) : 0;
    const maxMs = samples.length ? Math.max(...samples) : 0;

    return {
        name,
        iterations,
        totalMs,
        avgMs: iterations ? totalMs / iterations : 0,
        minMs,
        maxMs,
        opsPerSec: totalMs > 0 ? (iterations / totalMs) * 1000 : 0
    };
}

export function benchSync(name: string, fn: () => void, options: BenchOptions = {}): BenchResult {
    const iterations = options.iterations ?? defaultIterations();
    const warmup = options.warmup ?? defaultWarmup(iterations);

    for (let i = 0; i < warmup; i++) {
        fn();
    }

    const samples: number[] = [];
    for (let i = 0; i < iterations; i++) {
        const start = benchNow();
        fn();
        samples.push(benchNow() - start);
    }

    return buildBenchResult(name, iterations, samples);
}

export async function benchAsync(name: string, fn: () => Promise<void> | void, options: BenchOptions = {}): Promise<BenchResult> {
    const iterations = options.iterations ?? defaultIterations();
    const warmup = options.warmup ?? defaultWarmup(iterations);

    for (let i = 0; i < warmup; i++) {
        await fn();
    }

    const samples: number[] = [];
    for (let i = 0; i < iterations; i++) {
        const start = benchNow();
        await fn();
        samples.push(benchNow() - start);
    }

    return buildBenchResult(name, iterations, samples);
}

export async function timeThese(
    cases: Record<string, () => void | Promise<void>>,
    options: BenchOptions & { title?: string } = {}
): Promise<BenchResult[]> {
    const results: BenchResult[] = [];

    if (options.title) {
        console.log('\n' + colors.bold().cyan(options.title));
        console.log(colors.gray('─'.repeat(70)));
    }

    for (const [name, fn] of Object.entries(cases)) {
        results.push(await benchAsync(name, fn, options));
    }

    printBenchTable(results);
    return results;
}

export async function stress(
    name: string,
    fn: () => void | Promise<void>,
    options: StressOptions = {}
): Promise<StressResult> {
    const durationMs = options.durationMs ?? defaultStressDuration();
    const maxIterations = options.iterations ?? Number.POSITIVE_INFINITY;
    const concurrency = options.concurrency ?? defaultStressConcurrency();

    let iterations = 0;
    let errors = 0;
    const start = benchNow();

    const worker = async () => {
        while (benchNow() - start < durationMs && iterations < maxIterations) {
            try {
                await fn();
                iterations++;
            } catch {
                errors++;
            }
        }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    const elapsed = benchNow() - start;
    const result: StressResult = {
        name,
        iterations,
        durationMs: elapsed,
        errors,
        opsPerSec: elapsed > 0 ? (iterations / elapsed) * 1000 : 0,
        avgMs: iterations ? elapsed / iterations : 0
    };

    printStressResult(result);
    return result;
}

function formatNumber(value: number, digits = 2) {
    if (!Number.isFinite(value)) {
        return '0';
    }

    if (value >= 1000) {
        return value.toLocaleString(undefined, { maximumFractionDigits: 0 });
    }

    return value.toFixed(digits);
}

export function printBenchTable(results: BenchResult[]) {
    if (!results.length) {
        return;
    }

    const nameWidth = Math.max(4, ...results.map(result => result.name.length));
    console.log('');
    console.log(
        colors.bold(
            `${'Benchmark'.padEnd(nameWidth)}  ${'Iter'.padStart(8)}  ${'Total'.padStart(10)}  ${'Avg'.padStart(10)}  ${'Min'.padStart(10)}  ${'Max'.padStart(10)}  ${'Ops/s'.padStart(12)}`
        )
    );
    console.log(colors.gray('─'.repeat(nameWidth + 72)));

    for (const result of results) {
        console.log(
            `${result.name.padEnd(nameWidth)}  ${String(result.iterations).padStart(8)}  ${`${formatNumber(result.totalMs)}ms`.padStart(10)}  ${`${formatNumber(result.avgMs)}ms`.padStart(10)}  ${`${formatNumber(result.minMs)}ms`.padStart(10)}  ${`${formatNumber(result.maxMs)}ms`.padStart(10)}  ${formatNumber(result.opsPerSec).padStart(12)}`
        );
    }

    console.log('');
}

export function printStressResult(result: StressResult) {
    console.log('');
    console.log(colors.bold().magenta(`Stress: ${result.name}`));
    console.log(colors.gray('─'.repeat(70)));
    console.log(`  Duration: ${formatNumber(result.durationMs)}ms`);
    console.log(`  Iterations: ${result.iterations.toLocaleString()}`);
    console.log(`  Errors: ${result.errors}`);
    console.log(`  Avg: ${formatNumber(result.avgMs)}ms`);
    console.log(`  Throughput: ${formatNumber(result.opsPerSec)} ops/s`);
    console.log('');
}

export async function benchmarkSuite(title: string, fn: () => void | Promise<void>) {
    console.log(colors.bold().green(`\n${title}`));
    console.log(colors.gray('='.repeat(70)));
    await fn();
    console.log(colors.green('Done.\n'));
}
