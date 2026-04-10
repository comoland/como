import * as ops from 'std:system.go';

export const pprof = ops.pprof;

/**
 * Get detailed memory usage information (Node.js compatible API)
 * @returns {Object} Memory usage statistics
 * @returns {number} rss - Resident Set Size (bytes)
 * @returns {number} heapTotal - Total heap size (bytes)
 * @returns {number} heapUsed - Go runtime heap (bytes); does not include large QuickJS ArrayBuffer bodies
 * @returns {number} quickjsMemoryUsed - QuickJS-reported JS heap (bytes)
 * @returns {number} external - ArrayBuffer / binary object size (QuickJS)
 * @returns {number} arrayBuffers - Same as external in Como
 */
export function memoryUsage() {
    return ops.processMemory();
}

/**
 * Get simplified memory stats (Como-specific, more detailed)
 * @returns {Object} Detailed memory statistics
 */
export function memoryStats() {
    return ops.memory();
}

/**
 * Get current number of goroutines
 * @returns {number} Number of active goroutines
 */
export function goroutineCount() {
    return ops.goroutines();
}

/**
 * Trigger garbage collection
 */
export function gc() {
    return ops.gc();
}

/**
 * Format bytes to human-readable string
 * @param {number} bytes - Number of bytes
 * @returns {string} Formatted string (e.g., "1.50 MB")
 */
export function formatBytes(bytes) {
    if (bytes === 0) return '0 B';

    const units = ['B', 'KB', 'MB', 'GB'];
    const k = 1024;
    const i = Math.floor(Math.log(Math.abs(bytes)) / Math.log(k));

    return (bytes / Math.pow(k, i)).toFixed(2) + ' ' + units[i];
}

// Set up global process.memoryUsage() to match Node.js API
if (typeof globalThis.process !== 'undefined') {
    const originalProcess = globalThis.process;

    // Only add if not already present
    if (!originalProcess.memoryUsage) {
        originalProcess.memoryUsage = memoryUsage;
    }
} else {
    // Create minimal process object if it doesn't exist
    globalThis.process = {
        memoryUsage: memoryUsage
        // Add other Node.js-compatible APIs as needed
    };
}

// Export for explicit imports
export { ops };
