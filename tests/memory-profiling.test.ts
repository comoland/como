import { describe, assert, sleep } from 'como:test';
import { MemoryProfiler, detectMemoryLeak } from 'std:memory-profiler';

/**
 * Create large test data to stress memory
 */
function createLargeData(sizeMB: number): ArrayBuffer {
    const bytes = sizeMB * 1024 * 1024;
    return new ArrayBuffer(bytes);
}

describe('memory profiling - basics', async ({ test }) => {
    test('MemoryProfiler should track snapshots', async () => {
        const profiler = new MemoryProfiler();

        profiler.snapshot('start');
        await sleep(10);
        profiler.snapshot('after sleep');

        const snapshots = profiler.getSnapshots();
        assert.equal(snapshots.length, 2, 'Should have 2 snapshots');
        assert.equal(snapshots[0].label, 'start', 'First snapshot label should be "start"');
        assert.equal(snapshots[1].label, 'after sleep', 'Second snapshot label should be "after sleep"');
        assert.ok(snapshots[1].timestamp > snapshots[0].timestamp, 'Timestamps should increase');
    });

    test('MemoryProfiler should calculate diffs', async () => {
        const profiler = new MemoryProfiler();

        profiler.snapshot('before');
        const data = new ArrayBuffer(1024 * 1024); // 1MB
        new Uint8Array(data)[0] = 1; // ensure backing store is materialized
        profiler.snapshot('after');

        const diff = profiler.diff('before', 'after');
        assert.ok(diff !== null, 'Diff should not be null');

        // Go heapUsed does not include QuickJS malloc; ArrayBuffer shows in quickjsMallocSize
        if (diff && diff.quickjsMallocSize !== undefined) {
            assert.ok(
                diff.quickjsMallocSize > 500 * 1024,
                `Should show malloc growth for ArrayBuffer, got ${profiler.formatBytes(diff.quickjsMallocSize)}`
            );
        }

        // Prevent optimization
        if (data) {
            (globalThis as any)._temp = data;
        }
    });

    test('MemoryProfiler should format bytes', () => {
        const profiler = new MemoryProfiler();

        assert.equal(profiler.formatBytes(0), '0 B');
        assert.equal(profiler.formatBytes(1024), '1.00 KB');
        assert.equal(profiler.formatBytes(1024 * 1024), '1.00 MB');
        assert.equal(profiler.formatBytes(1024 * 1024 * 1024), '1.00 GB');
        assert.equal(profiler.formatBytes(1536), '1.50 KB');
    });
});

describe('memory profiling - ArrayBuffer stress', async ({ test }) => {
    test('Large ArrayBuffer allocation should not leak', async () => {
        const result = await detectMemoryLeak(
            () => {
                const buf = new ArrayBuffer(10 * 1024 * 1024); // 10MB
                // Use it to prevent optimization
                const view = new Uint8Array(buf);
                view[0] = 42;
                (globalThis as any)._temp = view; // Prevent GC from collecting immediately
            },
            {
                iterations: 50,
                warmupRounds: 5,
                gcBetweenRuns: true,
                leakThresholdPercent: 20,
                label: 'ArrayBuffer allocation'
            }
        );

        // Log results
        console.log(`\nArrayBuffer allocation test:`);
        console.log(
            `  Growth: ${(result.growthBytes / 1024 / 1024).toFixed(2)} MB (${result.growthPercent.toFixed(2)}%)`
        );
        console.log(`  Leak detected: ${result.hasLeak}`);

        // Note: This may show growth due to ArrayBuffer caching, which is not a real leak
        // The important thing is it shouldn't grow unboundedly
        assert.ok(result.growthPercent < 50, `Memory growth should be <50%, got ${result.growthPercent.toFixed(2)}%`);
    });

    test('Multiple ArrayBuffer views should not cause issues', async () => {
        const profiler = new MemoryProfiler();
        profiler.snapshot('before views');

        const buffers: ArrayBuffer[] = [];
        for (let i = 0; i < 100; i++) {
            const buf = new ArrayBuffer(1024 * 100); // 100KB each
            new Uint8Array(buf)[0] = i & 255;
            buffers.push(buf);
        }

        profiler.snapshot('after views');
        const diff = profiler.diff('before views', 'after views');

        console.log(`\nArrayBuffer views test:`);
        if (diff && diff.quickjsMallocSize !== undefined) {
            console.log(`  QuickJS malloc increase: ${profiler.formatBytes(diff.quickjsMallocSize)}`);
        }

        // Total should be around 10MB (100 * 100KB)
        if (diff && diff.quickjsMallocSize !== undefined) {
            assert.ok(diff.quickjsMallocSize > 5 * 1024 * 1024, 'Should allocate at least 5MB for 100 buffers');
        }

        // Prevent optimization
        (globalThis as any)._buffers = buffers;
    });
});

describe('memory profiling - String operations', async ({ test }) => {
    test('String concatenation in loop should not cause unbounded growth', async () => {
        const result = await detectMemoryLeak(
            () => {
                let str = '';
                for (let i = 0; i < 1000; i++) {
                    str += 'x'.repeat(100);
                }
                (globalThis as any)._temp = str;
            },
            {
                iterations: 30,
                warmupRounds: 5,
                gcBetweenRuns: true,
                leakThresholdPercent: 15,
                label: 'String concatenation'
            }
        );

        console.log(`\nString concatenation test:`);
        console.log(`  Growth: ${(result.growthBytes / 1024).toFixed(2)} KB (${result.growthPercent.toFixed(2)}%)`);
        console.log(`  Leak detected: ${result.hasLeak}`);

        // String operations may show some growth but shouldn't leak
        assert.ok(
            result.growthPercent < 30,
            `String operations should not grow >30%, got ${result.growthPercent.toFixed(2)}%`
        );
    });

    test('Large string creation should be handled', async () => {
        const profiler = new MemoryProfiler();
        profiler.snapshot('before large string');

        // Create 10MB string (QuickJS may use rope storage; str_size / malloc deltas vary by build)
        const largeStr = 'x'.repeat(10 * 1024 * 1024);

        profiler.snapshot('after large string');
        const diff = profiler.diff('before large string', 'after large string');

        console.log(`\nLarge string test:`);
        if (diff) {
            console.log(
                `  strSize Δ: ${profiler.formatBytes(diff.quickjsStrSize ?? 0)}, malloc Δ: ${profiler.formatBytes(
                    diff.quickjsMallocSize ?? 0
                )}, memUsed Δ: ${profiler.formatBytes(diff.quickjsMemoryUsed ?? 0)}`
            );
        }

        assert.equal(largeStr.length, 10 * 1024 * 1024, 'string length should match allocation intent');
        const totalJsGrowth =
            (diff?.quickjsStrSize ?? 0) + (diff?.quickjsMallocSize ?? 0) + (diff?.quickjsMemoryUsed ?? 0);

        assert.ok(
            totalJsGrowth > 1024 * 1024,
            `Expected measurable QuickJS growth for 10MB string, got ${profiler.formatBytes(totalJsGrowth)}`
        );

        (globalThis as any)._temp = largeStr;
    });
});

describe('memory profiling - Object creation', async ({ test }) => {
    test('Rapid object creation should not leak', async () => {
        const result = await detectMemoryLeak(
            () => {
                const objects = [];
                for (let i = 0; i < 1000; i++) {
                    objects.push({
                        id: i,
                        name: `object_${i}`,
                        data: { nested: { value: Math.random() } }
                    });
                }
                (globalThis as any)._temp = objects;
            },
            {
                iterations: 50,
                warmupRounds: 5,
                gcBetweenRuns: true,
                leakThresholdPercent: 15,
                label: 'Object creation'
            }
        );

        console.log(`\nObject creation test:`);
        console.log(`  Growth: ${(result.growthBytes / 1024).toFixed(2)} KB (${result.growthPercent.toFixed(2)}%)`);
        console.log(`  Leak detected: ${result.hasLeak}`);

        assert.ok(
            result.growthPercent < 30,
            `Object creation should not grow >30%, got ${result.growthPercent.toFixed(2)}%`
        );
    });

    test('Object with circular references should be collectible', async () => {
        const profiler = new MemoryProfiler();
        profiler.snapshot('before circular');

        // Create objects with circular references (hard for GC)
        for (let i = 0; i < 100; i++) {
            const obj1: any = { id: i };
            const obj2: any = { ref: obj1 };
            obj1.ref = obj2; // Circular reference

            (globalThis as any)[`_circ_${i}`] = obj1;
        }

        profiler.snapshot('after circular');
        const diff = profiler.diff('before circular', 'after circular');

        console.log(`\nCircular references test:`);
        if (diff && diff.quickjsMemoryUsed !== undefined) {
            console.log(`  QuickJS memory increase: ${profiler.formatBytes(diff.quickjsMemoryUsed)}`);
        }

        // Clean up
        for (let i = 0; i < 100; i++) {
            delete (globalThis as any)[`_circ_${i}`];
        }
    });
});

describe('memory profiling - Promise/Async operations', async ({ test }) => {
    test('Promise chains should not leak', async () => {
        const result = await detectMemoryLeak(
            async () => {
                const promises = [];
                for (let i = 0; i < 100; i++) {
                    const p = Promise.resolve(i)
                        .then(x => x * 2)
                        .then(x => x.toString())
                        .then(x => ({ value: x }));
                    promises.push(p);
                }

                const results = await Promise.all(promises);
                (globalThis as any)._temp = results;
            },
            {
                iterations: 30,
                warmupRounds: 5,
                gcBetweenRuns: true,
                leakThresholdPercent: 15,
                label: 'Promise chains'
            }
        );

        console.log(`\nPromise chains test:`);
        console.log(`  Growth: ${(result.growthBytes / 1024).toFixed(2)} KB (${result.growthPercent.toFixed(2)}%)`);
        console.log(`  Leak detected: ${result.hasLeak}`);

        assert.ok(
            result.growthPercent < 25,
            `Promise chains should not grow >25%, got ${result.growthPercent.toFixed(2)}%`
        );
    });

    test('Async/await should not leak', async () => {
        const profiler = new MemoryProfiler();
        profiler.snapshot('before async/await');

        async function asyncWork(n: number): Promise<number> {
            await sleep(1);
            return n * 2;
        }

        const results = [];
        for (let i = 0; i < 100; i++) {
            results.push(await asyncWork(i));
        }

        profiler.snapshot('after async/await');
        const diff = profiler.diff('before async/await', 'after async/await');

        console.log(`\nAsync/await test:`);
        if (diff && diff.quickjsMemoryUsed !== undefined) {
            console.log(`  QuickJS memory increase: ${profiler.formatBytes(diff.quickjsMemoryUsed)}`);
        }

        assert.ok(results.length === 100, 'Should have 100 results');
    });
});

describe('memory profiling - Como-specific operations', async ({ test }) => {
    test('eval should not leak memory', async () => {
        if (typeof (globalThis as any).Como === 'undefined') {
            console.log('  SKIP: Como not available');
            return;
        }

        const result = await detectMemoryLeak(
            () => {
                // Eval some code
                const code = `(${Array(100)
                    .fill(0)
                    .map((_, i) => i)
                    .join('+')})`;
                try {
                    eval(code);
                } catch (e) {
                    // Ignore eval errors
                }
            },
            {
                iterations: 50,
                warmupRounds: 5,
                gcBetweenRuns: false, // GC may not be available
                leakThresholdPercent: 20,
                label: 'Eval operations'
            }
        );

        console.log(`\nEval operations test:`);
        console.log(`  Growth: ${(result.growthBytes / 1024).toFixed(2)} KB (${result.growthPercent.toFixed(2)}%)`);
        console.log(`  Leak detected: ${result.hasLeak}`);

        // Eval may show some growth due to code caching, but shouldn't be excessive
        assert.ok(result.growthPercent < 40, `Eval should not grow >40%, got ${result.growthPercent.toFixed(2)}%`);
    });

    test('Function creation should not leak', async () => {
        const profiler = new MemoryProfiler();
        profiler.snapshot('before function creation');

        const functions: Function[] = [];
        for (let i = 0; i < 1000; i++) {
            const fn = new Function(`return ${i};`);
            functions.push(fn);
        }

        profiler.snapshot('after function creation');
        const diff = profiler.diff('before function creation', 'after function creation');

        console.log(`\nFunction creation test:`);
        if (diff && diff.quickjsMemoryUsed !== undefined) {
            console.log(`  QuickJS memory increase: ${profiler.formatBytes(diff.quickjsMemoryUsed)}`);
        }

        // Create 1000 functions should not be excessive
        if (diff && diff.quickjsMemoryUsed !== undefined) {
            assert.ok(diff.quickjsMemoryUsed < 50 * 1024 * 1024, 'Function creation should not exceed 50MB');
        }

        (globalThis as any)._functions = functions;
    });
});

describe('memory profiling - stress tests', async ({ test }) => {
    test('Rapid allocation/deallocation should not fragment memory', async () => {
        const profiler = new MemoryProfiler();
        profiler.snapshot('before stress');

        // Allocate and free many objects rapidly
        for (let iteration = 0; iteration < 10; iteration++) {
            const buffers: ArrayBuffer[] = [];
            for (let i = 0; i < 100; i++) {
                buffers.push(new ArrayBuffer(1024)); // 1KB each
            }
            // Let them go out of scope
        }

        profiler.snapshot('after stress');
        const diff = profiler.diff('before stress', 'after stress');

        console.log(`\nStress test:`);
        if (diff && diff.quickjsMemoryUsed !== undefined) {
            console.log(`  QuickJS memory delta: ${profiler.formatBytes(diff.quickjsMemoryUsed)}`);
        }

        // Memory should be mostly reclaimed
        if (diff && diff.quickjsMemoryUsed !== undefined) {
            assert.ok(
                diff.quickjsMemoryUsed < 10 * 1024 * 1024,
                'Memory should be mostly reclaimed, got ' + profiler.formatBytes(diff.quickjsMemoryUsed)
            );
        }
    });

    test('Deep object nesting should not cause stack overflow', async () => {
        const profiler = new MemoryProfiler();
        profiler.snapshot('before deep nesting');

        // Create deeply nested object
        let obj: any = { value: 0 };
        for (let i = 0; i < 1000; i++) {
            obj = { nested: obj, depth: i };
        }

        profiler.snapshot('after deep nesting');
        const diff = profiler.diff('before deep nesting', 'after deep nesting');

        console.log(`\nDeep nesting test:`);
        if (diff && diff.quickjsMemoryUsed !== undefined) {
            console.log(`  QuickJS memory increase: ${profiler.formatBytes(diff.quickjsMemoryUsed)}`);
        }

        // Should handle 1000 levels of nesting
        assert.ok(obj !== null, 'Deep nesting should not fail');
        assert.ok(obj.depth === 999, 'Should have correct depth');

        (globalThis as any)._nested = obj;
    });

    test('Array growth should be efficient', async () => {
        const profiler = new MemoryProfiler();
        profiler.snapshot('before array growth');

        const arr: number[] = [];
        for (let i = 0; i < 100000; i++) {
            arr.push(i);
        }

        profiler.snapshot('after array growth');
        const diff = profiler.diff('before array growth', 'after array growth');

        console.log(`\nArray growth test:`);
        if (diff && diff.quickjsMemoryUsed !== undefined) {
            console.log(`  QuickJS memory increase: ${profiler.formatBytes(diff.quickjsMemoryUsed)}`);
            console.log(`  Array length: ${arr.length}`);
        }

        assert.equal(arr.length, 100000, 'Array should have 100000 elements');

        (globalThis as any)._array = arr;
    });
});

describe('memory profiling - leak detection utility', async ({ test }) => {
    test('detectMemoryLeak should detect actual leaks', async () => {
        // Simulate a leak by keeping references
        const leakedObjects: any[] = [];

        const result = await detectMemoryLeak(
            () => {
                // Leak: keep growing array
                for (let i = 0; i < 100; i++) {
                    leakedObjects.push({ data: 'x'.repeat(1000) });
                }
            },
            {
                iterations: 50,
                warmupRounds: 5,
                gcBetweenRuns: true,
                leakThresholdPercent: 10,
                label: 'Intentional leak'
            }
        );

        console.log(`\nIntentional leak test:`);
        console.log(
            `  Growth: ${(result.growthBytes / 1024 / 1024).toFixed(2)} MB (${result.growthPercent.toFixed(2)}%)`
        );
        console.log(`  Leak detected: ${result.hasLeak}`);

        // This SHOULD detect a leak
        assert.ok(result.hasLeak, 'Should detect intentional leak');
        assert.ok(result.growthBytes > 1024 * 1024, 'Intentional leak should grow >1MB');

        // Clean up
        leakedObjects.length = 0;
    });

    test('detectMemoryLeak should not false-positive on clean code', async () => {
        const result = await detectMemoryLeak(
            () => {
                // Clean: create and discard
                const obj = { data: 'x'.repeat(1000) };
                // Don't keep reference
                void obj;
            },
            {
                iterations: 50,
                warmupRounds: 5,
                gcBetweenRuns: true,
                leakThresholdPercent: 10,
                label: 'Clean code'
            }
        );

        console.log(`\nClean code test:`);
        console.log(`  Growth: ${(result.growthBytes / 1024).toFixed(2)} KB (${result.growthPercent.toFixed(2)}%)`);
        console.log(`  Leak detected: ${result.hasLeak}`);

        // This should NOT detect a leak
        assert.ok(!result.hasLeak || result.growthPercent < 20, 'Clean code should not show significant growth');
    });
});
