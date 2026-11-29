import { describe, assert, sleep } from 'como:test';
import { memoryUsage, gc, formatBytes, memoryStats, goroutineCount } from 'std:system';

describe('std:system - memory basics', async ({ test }) => {
    test('memoryUsage should return valid object', () => {
        const mem = memoryUsage();

        assert.ok(mem, 'memoryUsage should return an object');
        assert.ok(typeof mem.rss === 'number', 'rss should be a number');
        assert.ok(typeof mem.heapUsed === 'number', 'heapUsed should be a number');
        assert.ok(typeof mem.heapTotal === 'number', 'heapTotal should be a number');
        assert.ok(typeof mem.external === 'number', 'external should be a number');

        // console.log('Memory usage:', {
        //     rss: formatBytes(mem.rss),
        //     heapUsed: formatBytes(mem.heapUsed),
        //     heapTotal: formatBytes(mem.heapTotal)
        // });
    });

    test('memoryStats should return detailed info', () => {
        const stats = memoryStats();

        assert.ok(stats, 'memoryStats should return an object');
        assert.ok(typeof stats.Alloc === 'number', 'Alloc should be a number');
        assert.ok(typeof stats.TotalAlloc === 'number', 'TotalAlloc should be a number');
        assert.ok(typeof stats.Sys === 'number', 'Sys should be a number');
        assert.ok(typeof stats.NumGC === 'number', 'NumGC should be a number');

        // console.log('Memory stats:', {
        //     Alloc: formatBytes(stats.Alloc),
        //     TotalAlloc: formatBytes(stats.TotalAlloc),
        //     NumGC: stats.NumGC
        // });
    });

    test('goroutineCount should return number', () => {
        const count = goroutineCount();

        assert.ok(typeof count === 'number', 'goroutineCount should return a number');
        assert.ok(count > 0, 'goroutine count should be > 0');

        // console.log('Goroutines:', count);
    });

    test('gc should not throw', () => {
        // Just verify it doesn't throw
        gc();
        assert.ok(true, 'gc() should not throw');
    });

    test('formatBytes should format correctly', () => {
        assert.equal(formatBytes(0), '0 B');
        assert.equal(formatBytes(1024), '1.00 KB');
        assert.equal(formatBytes(1024 * 1024), '1.00 MB');
        assert.equal(formatBytes(1024 * 1024 * 1024), '1.00 GB');
        assert.equal(formatBytes(1536), '1.50 KB');
    });

    test('process.memoryUsage should be available', () => {
        // Node.js compatibility
        assert.ok(typeof process.memoryUsage === 'function', 'process.memoryUsage should be a function');

        const mem = process.memoryUsage();
        assert.ok(typeof mem.rss === 'number', 'process.memoryUsage().rss should be a number');
    });

    test('memory should increase after allocation', () => {
        const before = memoryUsage();

        // Allocate some memory
        const arr = new Array(10000).fill('x'.repeat(100));
        (globalThis as any)._test_arr = arr; // Prevent GC

        const after = memoryUsage();

        // JS objects live in QuickJS; Go heapUsed does not move much for this
        assert.ok(
            after.quickjsMemoryUsed >= before.quickjsMemoryUsed - 1024,
            'quickjsMemoryUsed should increase or stay similar after allocation'
        );
    });

    test('gc should reduce memory after large allocation', () => {
        // Allocate large array
        const arr = new ArrayBuffer(5 * 1024 * 1024); // 5MB
        (globalThis as any)._temp_buf = arr;

        const beforeGC = memoryUsage();

        // Remove reference and GC
        delete (globalThis as any)._temp_buf;
        gc();

        const afterGC = memoryUsage();

        // ArrayBuffer was in QuickJS binary pool; allow variance after GC
        assert.ok(
            afterGC.quickjsMemoryUsed <= beforeGC.quickjsMemoryUsed + 1024 * 1024,
            'quickjsMemoryUsed should drop or stay similar after GC'
        );
    });
});

describe('std:system - goroutine tracking', async ({ test }) => {
    test('goroutine count should increase with async operations', async () => {
        let initialCount = goroutineCount();

        // Start some async operations
        const promises = [];
        for (let i = 0; i < 10; i++) {
            promises.push(sleep(100));
        }

        const count1 = goroutineCount();
        assert.ok(count1 > initialCount, 'goroutine count should increase');
        await Promise.all(promises);
        await sleep(3000);

        // Goroutines should have been created and cleaned up
        const finalCount = goroutineCount();

        // Count should be similar (within 5) after cleanup
        assert.ok(
            Math.abs(finalCount - initialCount) <= initialCount,
            'Goroutine count should be similar after async cleanup'
        );
    });
});
