/**
 * Memory profiling utilities for Como runtime
 *
 * Module: std:memory-profiler
 * Usage: import { MemoryProfiler, detectMemoryLeak } from 'std:memory-profiler'
 */

declare module 'std:memory-profiler' {
    /**
     * Memory snapshot with timestamp and usage data
     */
    export interface MemorySnapshot {
        /**
         * Time elapsed since profiler creation (milliseconds)
         */
        timestamp: number;

        /**
         * Descriptive label for this snapshot
         */
        label: string;

        /**
         * Resident Set Size - total memory allocated from OS (bytes)
         */
        rss?: number;

        /**
         * Actual heap memory used (bytes)
         */
        heapUsed?: number;

        /**
         * Total heap size allocated from OS (bytes)
         */
        heapTotal?: number;

        /**
         * QuickJS binary object size (ArrayBuffers, etc.)
         */
        external?: number;

        /**
         * Same as external in Como
         */
        arrayBuffers?: number;

        /**
         * Total memory reported by QuickJS (use for JS-side diffs)
         */
        quickjsMemoryUsed?: number;

        quickjsMallocSize?: number;

        quickjsStrSize?: number;

        /**
         * Number of active goroutines
         */
        goroutines?: number;

        /**
         * Additional custom fields
         */
        [key: string]: any;
    }

    /**
     * Result of memory leak detection
     */
    export interface LeakDetectionResult {
        /**
         * Whether a memory leak was detected
         */
        hasLeak: boolean;

        /**
         * Baseline memory size (bytes)
         */
        baselineSize: number;

        /**
         * Final memory size after tests (bytes)
         */
        finalSize: number;

        /**
         * Memory growth in bytes
         */
        growthBytes: number;

        /**
         * Memory growth as percentage
         */
        growthPercent: number;

        /**
         * All memory snapshots taken during test
         */
        samples: MemorySnapshot[];
    }

    /**
     * Configuration for leak detection
     */
    export interface LeakDetectionOptions {
        /**
         * Number of test iterations (default: 100)
         */
        iterations?: number;

        /**
         * Number of warmup rounds before baseline (default: 10)
         */
        warmupRounds?: number;

        /**
         * Whether to run GC between runs (default: true)
         */
        gcBetweenRuns?: boolean;

        /**
         * Threshold percentage to consider a leak (default: 10)
         */
        leakThresholdPercent?: number;

        /**
         * Label for this test (default: 'unnamed test')
         */
        label?: string;
    }

    /**
     * Memory profiler class for tracking memory usage over time
     *
     * @example
     * ```typescript
     * import { MemoryProfiler } from 'std:memory-profiler';
     *
     * const profiler = new MemoryProfiler();
     * profiler.snapshot('start');
     *
     * // ... do some work ...
     *
     * profiler.snapshot('end');
     * profiler.printReport();
     * ```
     */
    export class MemoryProfiler {
        /**
         * Create a new memory profiler
         */
        constructor();

        /**
         * Take a memory snapshot
         * @param label - Descriptive label for this snapshot
         * @returns The snapshot object
         */
        snapshot(label: string): MemorySnapshot;

        /**
         * Get all snapshots
         */
        getSnapshots(): MemorySnapshot[];

        /**
         * Calculate memory difference between two snapshots
         * @param label1 - First snapshot label
         * @param label2 - Second snapshot label
         * @returns Object with memory deltas, or null if snapshots not found
         */
        diff(label1: string, label2: string): { [key: string]: number } | null;

        /**
         * Format byte count as a human-readable string (e.g. "1.50 MB")
         */
        formatBytes(bytes: number): string;

        /**
         * Print formatted memory report to console
         */
        printReport(): void;
    }

    /**
     * Detect memory leaks by running a function multiple times and checking growth
     *
     * @param fn - Function to test for memory leaks
     * @param options - Configuration options
     * @returns Leak detection result
     *
     * @example
     * ```typescript
     * import { detectMemoryLeak } from 'std:memory-profiler';
     *
     * const result = await detectMemoryLeak(
     *     () => {
     *         const arr = new Array(1000).fill({});
     *         globalThis._temp = arr;
     *     },
     *     {
     *         iterations: 50,
     *         leakThresholdPercent: 15,
     *     }
     * );
     *
     * if (result.hasLeak) {
     *     console.log('Memory leak detected:', result.growthPercent + '%');
     * }
     * ```
     */
    export function detectMemoryLeak(
        fn: () => void | Promise<void>,
        options?: LeakDetectionOptions
    ): Promise<LeakDetectionResult>;
}
