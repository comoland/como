# Como JavaScript Runtime - Code Review Report

**Date:** April 2026  
**Reviewer:** OpenCode  
**Scope:** `./como/` - Go + QuickJS Bridge Runtime

---

## Executive Summary

This document reviews the Como JavaScript runtime - a custom JS engine built on Go and QuickJS with embedded C bridge. The runtime is designed for small, contained applications with efficient SQLite support and minimal dependencies.

**Key Design Decisions:**
- **NOT** Node.js/Bun/Deno replacement - intentionally constrained runtime
- **Go runtime + QuickJS** for native performance and goroutine-based concurrency
- **SQLite only** by design - efficient for intended scale
- **No npm ecosystem** - avoid dependency hell, keep binaries small
- **Single binary deployment** - `go build .` produces everything

---

## Architecture Overview

### Directory Structure

```
como/
├── js/                    # QuickJS Go bridge (core engine)
│   ├── context.go         # Main JS context, value conversion (1325 lines)
│   ├── promise.go         # Promise handling and async operations
│   ├── modules.go        # Module system (import/export)
│   ├── function.go       # Go function → JS function bridge
│   ├── value.go          # JS value wrapper
│   ├── arguments.go      # Argument parsing
│   ├── module_loader.go  # esbuild integration
│   ├── runtime.go        # QuickJS runtime initialization
│   ├── bridge.c          # CGO glue code
│   └── errors.go         # Error handling
├── lib/                   # Native Go modules exposed to JS
│   ├── como/             # Core modules (sql, path, crypto, build)
│   ├── node/             # Node.js compatibility (fs, buffer, process, os)
│   ├── std/              # Standard library (timers, server2, exec, system)
│   └── web/              # Web APIs (fetch, blob, url, crypto, textencoder)
├── core/                  # Core runtime primitives
├── runtime/               # Higher-level runtime API
├── tests/                 # Test files (*.test.ts)
├── examples/              # Example usage
└── docs/                  # Implementation docs
```

### Three-Layer Architecture

Most features use a three-layer design:

1. **Go Layer** (`*.go`) - Heavy lifting, native bindings
2. **JavaScript Layer** (`js/*.js`) - Class definitions, validation
3. **TypeScript Layer** (`types/*.d.ts`) - Type definitions

---

## Component Analysis

### 1. JS Bridge (`./js/`)

#### Core Files

| File | Lines | Purpose |
|------|-------|---------|
| `context.go` | 1325 | Main context, value conversion, event loop |
| `module_loader.go` | 576 | esbuild integration, module resolution |
| `value.go` | 387 | JS value wrapper |
| `function.go` | 207 | Go→JS function bridge |
| `promise.go` | 108 | Async/promise handling |
| `runtime.go` | 191 | QuickJS runtime initialization |
| `bridge.c` | ~200 | CGO glue, QuickJS C API bindings |

#### Key Mechanisms

**Event Loop** (`context.go`):
- Uses reference counting (`ctx.Ref()`/`ctx.UnRef()`)
- Channel-based communication (`ctx.Channel`) between goroutines and JS
- Loop exits when `refs == 0`

**Value Conversion** (`context.go`):
- `GoToJSValue()` - Go → JS (primitives, collections, time.Time, functions)
- `JsToGoValue()` - JS → Go (TypedArray, ArrayBuffer, Functions)

**Async Pattern** (`promise.go`):
```go
ctx.Async(func(async Promise) {
    // Runs in goroutine
    result, err := doWork()
    if err != nil {
        async.Reject(err.Error())
    } else {
        async.Resolve(result)
    }
})
```

**Thread Safety Rule**: QuickJS is NOT thread-safe. Go→JS communication must go through `ctx.Channel`.

---

### 2. Native Modules (`./lib/`)

#### como/ - Core Modules

| Module | File | Capabilities |
|--------|------|-------------|
| `como:sqlite` | `sql.go` | SQLite database, transactions, query |
| `como:path` | `path.go` | glob, walk, resolve, join |
| `como:crypto` | `crypto.go` | UUID, random bytes |
| `como:build` | `build.go` | esbuild integration |

#### node/ - Node.js Compatibility

| Module | File | Capabilities |
|--------|------|-------------|
| `node:fs` | `fs.go` | Comprehensive file operations |
| `node:buffer` | `buffer.go` | Binary operations, encoding |
| `node:process` | `process.go` | Process management |
| `node:os` | `os.go` | System information |

#### std/ - Standard Library

| Module | File | Capabilities |
|--------|------|-------------|
| `std:timers` | `timers.go` | setTimeout (no setInterval) |
| `std:server2` | `server2.go` | HTTP server |
| `std:exec` | `exec.go` | Command execution |
| `std:system` | `system.go` | Memory, GC, pprof |

#### web/ - Web APIs

| Module | File | Capabilities |
|--------|------|-------------|
| `web:fetch` | `fetch.go` | Fetch API, Headers, FormData |
| `web:crypto` | `crypto.go` | Subtle crypto (RSA, ECDSA, AES) |
| `web:blob` | `blob.go` | Blob, File, object URLs |
| `web:url` | `url.go` | URL parsing |
| `web:textencoder` | `textencoder.go` | Text encoding/decoding |

---

## Strengths

### 1. Performance Architecture

- **Go runtime + QuickJS**: Combines native Go performance with JavaScript ergonomics
- **Goroutine-based concurrency**: True parallel execution for I/O, not event-loop based
- **Channel-based thread safety**: Clean communication pattern between goroutines and JS
- **Native modules in Go**: Database, file system, crypto - all with native performance
- **esbuild integration**: Fast bundling with automatic code splitting

### 2. Clean Module System

- **Three-layer architecture**: Go for performance, JS for ergonomics, TS for types
- **ctx.NewModule pattern**: Consistent module registration
- **Async pattern**: Clean goroutine→JS communication via channels
- **ctx.Async**: Automatically handles ref counting and thread safety

### 3. Memory Management

- **Value wrapper**: Clean abstraction over C.JSValue
- **Reference counting**: Event loop stays alive while work is pending
- **Explicit Free()**: Clear ownership semantics
- **Finalizers**: Proper cleanup via FinalizationRegistry

### 4. TypeScript Integration

- **Comprehensive type definitions**: `lib/*/types/*.d.ts`
- **Module declarations**: `declare module 'como:sqlite'` etc.
- **Typed arguments**: `args.GetString()`, `args.GetMap()`

### 5. Developer Experience

- **Familiar patterns**: Promises, async/await, modules
- **SSR support**: Server-side rendering with hydration
- **Source maps**: Debugging support for bundled code
- **Embedded compilers**: TypeScript/Babel compiled into binary

---

## Weaknesses & Issues

### Critical (Reliability)

| Issue | Location | Impact |
|-------|----------|--------|
| CString leak in `SetRuntimeInfo` | `runtime.go:171` | Memory leak on repeated calls |
| Race condition on class registration | `function.go:186` | Potential crash on concurrent calls |

### Medium (Correctness)

| Issue | Location | Impact |
|-------|----------|--------|
| Inconsistent map locking | `module_loader.go` | Some global maps unguarded |
| Hardcoded constants | `errors.go` | `promiseWarningDelay = 25ms` not configurable |
| Commented code | `function.go:179` | Dead BUG comment should be resolved |
| `printf` debugging | `bridge.c:159` | Should use proper logging |

### Lower Priority (Features)

| Issue | Location | Impact |
|-------|----------|--------|
| No `setInterval` | `timers.go` | Only setTimeout exists |
| No `setImmediate` | `timers.go` | Missing standard API |
| No WebSocket | `server2.go` | Limited real-time support |
| No Worker threads | `context.go` | Single-threaded JS execution |
| No connection pooling | `sql.go` | Single SQLite connection |

---

## Missing Functionality

### Async/Concurrency
- [ ] Worker threads / Worker pool
- [ ] MessageChannel / SharedArrayBuffer
- [ ] `setInterval` (recurring timers)
- [ ] `setImmediate`

### File System
- [ ] `createReadStream` / `createWriteStream`
- [ ] FSWatcher with proper debouncing
- [ ] File locking

### Network
- [ ] TLS/HTTPS support
- [ ] WebSocket
- [ ] HTTP/2, HTTP/3

### Crypto
- [ ] ECDH key exchange
- [ ] HKDF, PBKDF2, scrypt
- [ ] ChaCha20-Poly1305

### Database
- [ ] Connection pooling
- [ ] Query builder
- [ ] Migration system
- [ ] Other databases (Postgres, MySQL)

### Time
- [ ] `requestAnimationFrame`
- [ ] High-resolution timer (`hrtime`)

---

## Configuration Gaps

### RuntimeOptions Missing

| Option | Why Important |
|--------|---------------|
| `LogLevel` | No runtime diagnostics |
| `LogWriter` | Hardcoded to stdout |
| `EnableProfiler` | No performance analysis |
| `OnPanic` | No panic recovery |
| `OnError` | No error event system |
| `ModuleTimeout` | No module loading timeout |
| `MemoryWarningThreshold` | No memory pressure handling |
| `MaxGoroutines` | No goroutine limiting |
| `InterruptHandler` | Cannot stop infinite loops |

### Lifecycle Hooks Missing

| Hook | Purpose |
|------|---------|
| `OnInit` | After context creation |
| `OnRegister` | Before/after module registration |
| `OnBeforeEval` | Before code evaluation |
| `OnAfterEval` | After code evaluation |
| `OnOOM` | On out-of-memory |
| `OnInterrupt` | Periodic interrupt check |

---

## Code Quality Observations

### Good Patterns

1. **Channel-based async**: Clean separation of goroutine and main thread
2. **Finalizer pattern**: Proper cleanup via JS FinalizationRegistry
3. **Three-layer modules**: Performance in Go, ergonomics in JS, types in TS
4. **Reference counting**: Event loop lifecycle managed correctly
5. **Source maps**: Debugging support for production

### Patterns to Improve

1. **Global state**: `internalModules`, `sourceMaps`, `savedFile` are package-level globals
2. **Error handling inconsistency**: Some throw, others return errors
3. **Hardcoded values**: Timeouts, delays, limits not configurable
4. **No logging infrastructure**: Debugging relies on `fmt.Println`
5. **No error recovery**: Goroutine panics can crash runtime

---

## Recommendations

### High Priority

1. **Fix race conditions**: Add mutex protection for class registration
2. **Add logging**: Structured logging with configurable levels/output
3. **Add panic recovery**: In `ctx.Async()` and module registration
4. **Add lifecycle hooks**: `OnError`, `OnExit`, `OnInterrupt`

### Medium Priority

1. **Remove dead code**: Commented BUG section in `function.go`
2. **Make constants configurable**: `promiseWarningDelay`, memory limits
3. **Add setInterval**: Missing standard timer API
4. **Improve error handling**: Consistent pattern across all modules

### Low Priority

1. **Add Worker threads**: Enable parallel JS execution
2. **Add WebSocket**: Real-time communication support
3. **Add crypto algorithms**: ECDH, HKDF, etc.
4. **Add connection pooling**: For SQLite
5. **Add module lazy loading**: Don't load all modules at startup

---

## Test Coverage

Tests are located in `./tests/*.test.ts` and run via:
```bash
go run . ./scripts/run-tests.ts
```

**Test Results:**
- Total: 414 tests
- Passed: 397
- Skipped: 17
- Duration: ~3.6s

**Coverage Areas:**
- Alias import resolution
- Blob/File handling
- CaptureStack error handling
- Type conversions
- Module loading

---

## Conclusion

Como is a well-architected custom JavaScript runtime with genuine technical merit:
- Clean goroutine→JS communication via channels
- Three-layer module design (Go/JS/TS)
- Native performance for critical operations
- Intentional constraints for small binary deployment

**Main concerns:**
- No logging/error recovery infrastructure
- Race conditions in class registration
- Missing standard APIs (setInterval, WebSocket)
- No configurable runtime behavior

**Verdict**: Production-ready for internal use cases. Address race conditions and add logging before external deployment.

---

*Report generated by OpenCode for Como JavaScript Runtime review.*
