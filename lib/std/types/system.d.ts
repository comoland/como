/**
 * System utilities: memory profiling, goroutines, GC, and pprof
 *
 * Module: std:system
 * Usage: import { memoryUsage, memoryStats, goroutineCount, gc } from 'std:system'
 *
 * Also available as:
 *   - process.memoryUsage() - Node.js compatible API
 *   - Como.memoryUsage() - Alternative global access
 */

declare module 'std:system' {
    /**
     * Memory usage information (Node.js compatible)
     */
    export interface MemoryUsage {
        /**
         * Resident Set Size - total memory allocated from the OS (bytes)
         */
        rss: number;

        /**
         * Total heap size allocated from the OS (bytes)
         */
        heapTotal: number;

        /**
         * Actual heap memory used by the application (bytes)
         */
        heapUsed: number;

        /**
         * Memory for binary objects (e.g. ArrayBuffer backing) as reported by QuickJS (bytes).
         */
        external: number;

        /**
         * Same as external in Como: QuickJS binary_object_size (ArrayBuffers / typed arrays).
         */
        arrayBuffers: number;

        /**
         * Total memory tracked by the QuickJS engine (bytes). Use this for JS-side growth;
         * heapUsed is the Go runtime heap and does not include large ArrayBuffer bodies.
         */
        quickjsMemoryUsed: number;

        /** Total size from QuickJS malloc pool — ArrayBuffer growth usually appears here */
        quickjsMallocSize: number;

        /** Total string storage in QuickJS — large string growth appears here */
        quickjsStrSize: number;

        /**
         * Current number of active goroutines (Como-specific)
         */
        goroutines?: number;

        /**
         * Number of garbage collection cycles completed (Como-specific)
         */
        numGC?: number;

        /**
         * Total memory allocated over the lifetime of the process (Como-specific)
         */
        totalAlloc?: number;

        /**
         * Total number of memory allocations (Como-specific)
         */
        mallocs?: number;

        /**
         * Total number of memory frees (Como-specific)
         */
        frees?: number;
    }

    /**
     * Detailed memory statistics (Go runtime.MemStats based)
     */
    export interface MemoryStats {
        /**
         * Allocated heap objects in use (bytes)
         */
        Alloc: number;

        /**
         * Cumulative bytes allocated for heap objects
         */
        TotalAlloc: number;

        /**
         * Total bytes of memory obtained from the OS
         */
        Sys: number;

        /**
         * Number of pointer lookups
         */
        Lookups: number;

        /**
         * Cumulative count of heap objects allocated
         */
        Mallocs: number;

        /**
         * Cumulative count of heap objects freed
         */
        Frees: number;

        /**
         * Allocated heap objects in use (bytes) - same as Alloc
         */
        HeapAlloc: number;

        /**
         * Total bytes of memory obtained from OS for heap (bytes)
         */
        HeapSys: number;

        /**
         * Heap bytes waiting to be allocated (bytes)
         */
        HeapIdle: number;

        /**
         * Heap bytes in span allocation (bytes)
         */
        HeapInuse: number;

        /**
         * Number of completed GC cycles
         */
        NumGC: number;
    }

    /**
     * Get detailed memory usage information (Node.js compatible API)
     * @returns Memory usage statistics
     *
     * @example
     * ```typescript
     * import { memoryUsage } from 'std:system';
     *
     * const mem = memoryUsage();
     * console.log(`Heap used: ${mem.heapUsed} bytes`);
     * console.log(`Goroutines: ${mem.goroutines}`);
     * ```
     */
    export function memoryUsage(): MemoryUsage;

    /**
     * Get simplified memory stats (Como-specific, more detailed)
     * @returns Detailed memory statistics from Go runtime
     *
     * @example
     * ```typescript
     * import { memoryStats } from 'std:system';
     *
     * const stats = memoryStats();
     * console.log(`GC cycles: ${stats.NumGC}`);
     * console.log(`Heap in use: ${stats.HeapAlloc}`);
     * ```
     */
    export function memoryStats(): MemoryStats;

    /**
     * Get current number of goroutines
     * @returns Number of active goroutines
     *
     * @example
     * ```typescript
     * import { goroutineCount } from 'std:system';
     *
     * const count = goroutineCount();
     * console.log(`Active goroutines: ${count}`);
     * ```
     */
    export function goroutineCount(): number;

    /**
     * Trigger garbage collection
     * Note: GC is automatic in Go, this is only for testing/profiling
     *
     * @example
     * ```typescript
     * import { gc } from 'std:system';
     *
     * // Force GC before taking memory snapshot
     * gc();
     * const mem = memoryUsage();
     * ```
     */
    export function gc(): void;

    /**
     * Format bytes to human-readable string
     * @param bytes - Number of bytes
     * @returns Formatted string (e.g., "1.50 MB")
     *
     * @example
     * ```typescript
     * import { formatBytes } from 'std:system';
     *
     * console.log(formatBytes(1024));        // "1.00 KB"
     * console.log(formatBytes(1024 * 1024)); // "1.00 MB"
     * ```
     */
    export function formatBytes(bytes: number): string;

    /**
     * Pprof profiling utilities
     */
    export namespace pprof {
        /**
         * Start the pprof HTTP server
         * @param port - Port number as string (e.g., "6060")
         * @returns Promise that resolves when server is started
         *
         * @example
         * ```typescript
         * import { pprof } from 'std:system';
         *
         * await pprof.start('6060');
         * console.log('pprof server started');
         * ```
         */
        function start(port: string): Promise<void>;

        /**
         * Stop the pprof HTTP server
         * @returns Promise that resolves when server is stopped
         */
        function stop(): Promise<void>;

        /**
         * Get a base64-encoded heap profile snapshot
         * @returns Promise that resolves to base64-encoded heap profile
         *
         * @example
         * ```typescript
         * import { pprof } from 'std:system';
         * import { writeFileSync } from 'fs';
         *
         * const heapProfile = await pprof.heapSnapshot();
         * // Decode and save
         * const buffer = Buffer.from(heapProfile, 'base64');
         * writeFileSync('heap.prof', buffer);
         * ```
         */
        function heapSnapshot(): Promise<string>;

        /**
         * Capture a CPU profile for the specified duration
         * @param durationMs - Duration in milliseconds (default: 1000)
         * @returns Promise that resolves to base64-encoded CPU profile
         *
         * @example
         * ```typescript
         * import { pprof } from 'std:system';
         *
         * // Profile for 5 seconds
         * const cpuProfile = await pprof.cpuProfile(5000);
         * const buffer = Buffer.from(cpuProfile, 'base64');
         * writeFileSync('cpu.prof', buffer);
         * ```
         */
        function cpuProfile(durationMs?: number): Promise<string>;
    }
}
