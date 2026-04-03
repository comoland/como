# Como Memory Profiling Guide

This guide covers memory profiling utilities available in the Como runtime.

## Overview

Como provides comprehensive memory profiling tools through the `std:system` module:

- **memoryUsage()** - Node.js-compatible memory usage API
- **memoryStats()** - Detailed Go runtime statistics
- **gc()** - Manual garbage collection trigger
- **goroutineCount()** - Track active goroutines
- **formatBytes()** - Human-readable byte formatting

## Basic Usage

### Import the Module

```typescript
import { memoryUsage, gc, formatBytes, memoryStats, goroutineCount } from 'std:system';
```

### Check Current Memory

```typescript
const mem = memoryUsage();

console.log('Heap used:', formatBytes(mem.heapUsed));
console.log('Heap total:', formatBytes(mem.heapTotal));
console.log('RSS:', formatBytes(mem.rss));
console.log('Goroutines:', mem.goroutines);
```

### Force Garbage Collection

```typescript
// Allocate memory
const buf = new ArrayBuffer(10 * 1024 * 1024); // 10MB

// Remove reference
delete buf;

// Force GC
gc();

// Check memory after GC
const mem = memoryUsage();
console.log('Heap after GC:', formatBytes(mem.heapUsed));
```

## Memory Profiling Class

For detailed profiling over time, use the `MemoryProfiler` class:

```typescript
import { MemoryProfiler, detectMemoryLeak } from 'std:memory-profiler';

// Create profiler
const profiler = new MemoryProfiler();

// Take snapshots
profiler.snapshot('start');

// ... do some work ...
const data = new Array(10000).fill({});

profiler.snapshot('after work');

// Print report
profiler.printReport();

// Calculate differences
const diff = profiler.diff('start', 'after work');
console.log('Memory increased by:', formatBytes(diff.heapUsed));
```

## Memory Leak Detection

The `detectMemoryLeak` utility runs a function multiple times and checks for memory growth:

```typescript
import { detectMemoryLeak } from 'std:memory-profiler';

const result = await detectMemoryLeak(
    () => {
        // Your code here
        const arr = new Array(1000).fill({ data: 'x'.repeat(1000) });
        globalThis._temp = arr;
    },
    {
        iterations: 50,              // Run 50 times
        warmupRounds: 5,             // 5 warmup iterations
        gcBetweenRuns: true,         // GC after each run
        leakThresholdPercent: 15,    // Alert if growth > 15%
        label: 'Array allocation',
    }
);

if (result.hasLeak) {
    console.log('⚠️ Memory leak detected!');
    console.log('Growth:', result.growthPercent.toFixed(2) + '%');
    console.log('Bytes:', result.growthBytes);
} else {
    console.log('✅ No memory leak detected');
}
```

## API Reference

### memoryUsage()

Returns Node.js-compatible memory usage object.

**Returns:**
```typescript
{
    rss: number;           // Resident Set Size (bytes)
    heapTotal: number;     // Total heap size (bytes)
    heapUsed: number;      // Actual heap used (bytes)
    external: number;      // External memory (always 0 in Go)
    arrayBuffers: number;  // ArrayBuffer memory (always 0 in Go)
    goroutines?: number;   // Active goroutines (Como-specific)
    numGC?: number;        // GC cycles completed (Como-specific)
    totalAlloc?: number;   // Total allocated lifetime (Como-specific)
    mallocs?: number;      // Total allocations (Como-specific)
    frees?: number;        // Total frees (Como-specific)
}
```

**Example:**
```typescript
const mem = memoryUsage();
console.log(`Using ${formatBytes(mem.heapUsed)} of ${formatBytes(mem.heapTotal)}`);
console.log(`${mem.goroutines} goroutines active`);
```

### memoryStats()

Returns detailed Go runtime statistics.

**Returns:**
```typescript
{
    Alloc: number;      // Allocated heap objects (bytes)
    TotalAlloc: number; // Cumulative allocations (bytes)
    Sys: number;        // Total from OS (bytes)
    Lookups: number;    // Pointer lookups
    Mallocs: number;    // Total allocations
    Frees: number;      // Total frees
    HeapAlloc: number;  // Heap allocated (bytes)
    HeapSys: number;    // Heap from OS (bytes)
    HeapIdle: number;   // Heap idle (bytes)
    HeapInuse: number;  // Heap in use (bytes)
    NumGC: number;      // GC cycles completed
}
```

**Example:**
```typescript
const stats = memoryStats();
console.log(`GC cycles: ${stats.NumGC}`);
console.log(`Heap efficiency: ${(stats.HeapAlloc / stats.HeapSys * 100).toFixed(1)}%`);
```

### gc()

Trigger garbage collection.

**Note:** GC is automatic in Go. Only use this for testing/profiling.

**Example:**
```typescript
// Allocate and discard
const buf = new ArrayBuffer(100 * 1024 * 1024);
delete buf;

// Force collection
gc();
```

### goroutineCount()

Get number of active goroutines.

**Returns:** `number`

**Example:**
```typescript
const count = goroutineCount();
console.log(`Active goroutines: ${count}`);
```

### formatBytes()

Format bytes to human-readable string.

**Parameters:**
- `bytes: number` - Number of bytes

**Returns:** `string` - Formatted string

**Example:**
```typescript
formatBytes(1024);           // "1.00 KB"
formatBytes(1024 * 1024);    // "1.00 MB"
formatBytes(1536);           // "1.50 KB"
```

## MemoryProfiler Class

Track memory over time with detailed reports.

### Constructor

```typescript
const profiler = new MemoryProfiler();
```

### snapshot(label: string)

Take a memory snapshot.

**Parameters:**
- `label: string` - Descriptive label

**Returns:** `MemorySnapshot`

**Example:**
```typescript
profiler.snapshot('before operation');
doExpensiveOperation();
profiler.snapshot('after operation');
```

### getSnapshots()

Get all snapshots.

**Returns:** `MemorySnapshot[]`

### diff(label1, label2)

Calculate memory difference between snapshots.

**Parameters:**
- `label1: string` - First snapshot label
- `label2: string` - Second snapshot label

**Returns:** `{ [key: string]: number } | null`

**Example:**
```typescript
const diff = profiler.diff('start', 'end');
console.log('Heap increased by:', formatBytes(diff.heapUsed));
```

### printReport()

Print formatted memory report to console.

**Example:**
```typescript
profiler.printReport();
// Output:
// ======================================================================
// MEMORY PROFILING REPORT
// ======================================================================
// Total snapshots: 5
// Duration: 1234ms
// ======================================================================
// 
// [  0] start                          (t+     0ms)
//      Heap:    5.00 MB /    8.00 MB
//      RSS:    10.00 MB
// 
// [  1] after allocation               (t+   234ms)
//      Heap:   15.00 MB /   20.00 MB
//      RSS:    25.00 MB
//      Δ:   +10.00 MB
// ...
```

## LeakDetectionResult

Result from `detectMemoryLeak()`.

**Properties:**
```typescript
{
    hasLeak: boolean;       // Whether leak was detected
    baselineSize: number;   // Baseline memory (bytes)
    finalSize: number;      // Final memory (bytes)
    growthBytes: number;    // Growth in bytes
    growthPercent: number;  // Growth percentage
    samples: MemorySnapshot[]; // All snapshots
}
```

## Best Practices

### 1. Always GC Before Measurement

```typescript
// Bad
const mem1 = memoryUsage();
allocateStuff();
const mem2 = memoryUsage();
const growth = mem2.heapUsed - mem1.heapUsed; // Inaccurate

// Good
gc();
const mem1 = memoryUsage();
allocateStuff();
gc();
const mem2 = memoryUsage();
const growth = mem2.heapUsed - mem1.heapUsed; // Accurate
```

### 2. Use Warmup Rounds

```typescript
// Warmup to trigger JIT compilation, cache warming, etc.
for (let i = 0; i < 10; i++) {
    yourFunction();
    gc();
}

// Now measure
gc();
const baseline = memoryUsage();
```

### 3. Test Multiple Iterations

```typescript
// Single run is not representative
const result = await detectMemoryLeak(yourFunction, {
    iterations: 100,      // Multiple iterations
    warmupRounds: 10,     // Warmup first
    gcBetweenRuns: true,  // Clean state each run
});
```

### 4. Watch Goroutines

```typescript
const before = goroutineCount();

// Start async operations
startLongRunningOperations();

// Check later
const after = goroutineCount();
console.log(`Goroutine leak: ${after - before}`);
```

### 5. Use formatBytes for Logs

```typescript
// Bad
console.log(`Heap: ${mem.heapUsed} bytes`); // Hard to read

// Good
console.log(`Heap: ${formatBytes(mem.heapUsed)}`); // "15.50 MB"
```

## Example: Full Profiling Session

```typescript
import { memoryUsage, gc, formatBytes } from 'std:system';
import { MemoryProfiler } from 'std:memory-profiler';

// Create profiler
const profiler = new MemoryProfiler();

// Initial state
gc();
profiler.snapshot('initial');

// Test 1: ArrayBuffer allocation
const buffers = [];
for (let i = 0; i < 100; i++) {
    buffers.push(new ArrayBuffer(1024 * 1024)); // 1MB each
}
profiler.snapshot('after 100MB allocation');

// Test 2: Release and GC
buffers.length = 0;
gc();
profiler.snapshot('after release + GC');

// Print report
profiler.printReport();

// Check if memory was properly reclaimed
const initial = profiler.getSnapshots()[0];
const final = profiler.getSnapshots()[2];
const diff = final.heapUsed - initial.heapUsed;

console.log('\nSummary:');
console.log('Memory retained:', formatBytes(diff));
console.log('Reclamation efficiency:', ((1 - diff / (100 * 1024 * 1024)) * 100).toFixed(1) + '%');
```

## Troubleshooting

### Memory Not Decreasing After GC

This is normal. Go's runtime doesn't always return memory to the OS immediately. Focus on `heapUsed` rather than `heapTotal` or `rss`.

### High Goroutine Count

Check for goroutine leaks:
```typescript
const before = goroutineCount();
startOperations();
await waitForCompletion();
gc();
const after = goroutineCount();

if (after - before > 5) {
    console.warn('Possible goroutine leak:', after - before);
}
```

### Inconsistent Measurements

Always:
1. Run warmup rounds
2. Use GC before measurements
3. Take multiple measurements
4. Average the results

## Node.js Compatibility

Como provides `process.memoryUsage()` for compatibility:

```typescript
// Both work in Como
const mem1 = memoryUsage();
const mem2 = process.memoryUsage();

// They return the same data
console.log(mem1.heapUsed === mem2.heapUsed); // true
```

## Files

- `lib/std/system.go` - Go implementation
- `lib/std/js/system.js` - JavaScript wrapper
- `lib/std/js/memory-profiler.js` - Memory profiler utilities
- `lib/std/types/system.d.ts` - TypeScript types for system
- `lib/std/types/memory-profiler.d.ts` - TypeScript types for profiler
- `tests/system-memory.test.ts` - Basic system module tests
- `tests/memory-profiling.test.ts` - Comprehensive memory profiling tests

## See Also

- [Como Runtime Documentation](../AGENTS.md)
- [Memory Management Best Practices](https://go.dev/doc/gc-guide)
