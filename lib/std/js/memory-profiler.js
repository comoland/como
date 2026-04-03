/**
 * Memory profiling utilities for Como runtime
 *
 * import { MemoryProfiler, detectMemoryLeak } from 'std:memory-profiler';
 */

import { memoryUsage, gc } from 'std:system';

export class MemoryProfiler {
    constructor() {
        this.snapshots = [];
        this.startTime = Date.now();
    }

    /**
     * Take a memory snapshot
     * @param {string} label
     */
    snapshot(label) {
        const snapshot = {
            timestamp: Date.now() - this.startTime,
            label
        };

        try {
            const mem = memoryUsage();
            snapshot.rss = mem.rss;
            snapshot.heapUsed = mem.heapUsed;
            snapshot.heapTotal = mem.heapTotal;
            snapshot.external = mem.external;
            snapshot.arrayBuffers = mem.arrayBuffers;
            snapshot.quickjsMallocSize = mem.quickjsMallocSize;
            snapshot.quickjsStrSize = mem.quickjsStrSize;
            snapshot.quickjsMemoryUsed = mem.quickjsMemoryUsed;
            snapshot.goroutines = mem.goroutines;
        } catch (e) {
            console.warn('Warning: memoryUsage not available');
        }

        this.snapshots.push(snapshot);
        return snapshot;
    }

    getSnapshots() {
        return [...this.snapshots];
    }

    /**
     * @param {string} label1
     * @param {string} label2
     * @returns {Record<string, number> | null}
     */
    diff(label1, label2) {
        const snap1 = this.snapshots.find(s => s.label === label1);
        const snap2 = this.snapshots.find(s => s.label === label2);

        if (!snap1 || !snap2) {
            return null;
        }

        const diff = {};
        const numericKeys = [
            'rss',
            'heapUsed',
            'heapTotal',
            'external',
            'arrayBuffers',
            'quickjsMemoryUsed',
            'quickjsMallocSize',
            'quickjsStrSize'
        ];

        for (const key of numericKeys) {
            if (snap1[key] !== undefined && snap2[key] !== undefined) {
                diff[key] = snap2[key] - snap1[key];
            }
        }

        return diff;
    }

    /**
     * @param {number} bytes
     * @returns {string}
     */
    formatBytes(bytes) {
        if (bytes === 0) return '0 B';

        const units = ['B', 'KB', 'MB', 'GB'];
        const k = 1024;
        const i = Math.floor(Math.log(Math.abs(bytes)) / Math.log(k));

        return (bytes / Math.pow(k, i)).toFixed(2) + ' ' + units[i];
    }

    printReport() {
        console.log('\n' + '='.repeat(70));
        console.log('MEMORY PROFILING REPORT');
        console.log('='.repeat(70));
        console.log(`Total snapshots: ${this.snapshots.length}`);
        console.log(
            `Duration: ${this.snapshots.length > 0 ? this.snapshots[this.snapshots.length - 1].timestamp : 0}ms`
        );
        console.log('='.repeat(70) + '\n');

        for (let i = 0; i < this.snapshots.length; i++) {
            const snap = this.snapshots[i];
            console.log(
                `[${i.toString().padStart(3, '0')}] ${snap.label.padEnd(30)} (t+${snap.timestamp
                    .toString()
                    .padStart(6, ' ')}ms)`
            );

            if (snap.heapUsed !== undefined) {
                console.log(
                    `     Heap: ${this.formatBytes(snap.heapUsed).padStart(10)} / ${this.formatBytes(
                        snap.heapTotal || 0
                    )}`
                );
            }

            if (snap.rss !== undefined) {
                console.log(`     RSS:  ${this.formatBytes(snap.rss).padStart(10)}`);
            }

            if (i > 0) {
                const prev = this.snapshots[i - 1];
                if (snap.heapUsed !== undefined && prev.heapUsed !== undefined) {
                    const delta = snap.heapUsed - prev.heapUsed;
                    const sign = delta >= 0 ? '+' : '';
                    console.log(`     Δ:    ${sign}${this.formatBytes(delta)}`);
                }
            }

            console.log('');
        }
    }
}

/**
 * @param {() => void | Promise<void>} fn
 * @param {object} [options]
 * @param {number} [options.iterations]
 * @param {number} [options.warmupRounds]
 * @param {boolean} [options.gcBetweenRuns]
 * @param {number} [options.leakThresholdPercent]
 * @param {string} [options.label]
 */
export async function detectMemoryLeak(fn, options = {}) {
    const {
        iterations = 100,
        warmupRounds = 10,
        gcBetweenRuns = true,
        leakThresholdPercent = 10,
        label = 'unnamed test'
    } = options;

    const samples = [];
    const profiler = new MemoryProfiler();

    for (let i = 0; i < warmupRounds; i++) {
        await fn();
        if (gcBetweenRuns) {
            gc();
        }
    }

    profiler.snapshot(`${label} - baseline`);
    const baselineMem = memoryUsage().quickjsMemoryUsed;

    for (let i = 0; i < iterations; i++) {
        await fn();

        if (gcBetweenRuns) {
            gc();
        }

        if (i % 10 === 0) {
            profiler.snapshot(`${label} - iter ${i + 1}/${iterations}`);
        }
    }

    profiler.snapshot(`${label} - final`);
    const finalMem = memoryUsage().quickjsMemoryUsed;

    const growthBytes = finalMem - baselineMem;
    const growthPercent = baselineMem > 0 ? (growthBytes / baselineMem) * 100 : 0;

    return {
        hasLeak: growthPercent > leakThresholdPercent,
        baselineSize: baselineMem,
        finalSize: finalMem,
        growthBytes,
        growthPercent,
        samples
    };
}
