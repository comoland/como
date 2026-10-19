# Mock Helpers (`como:mock` / `como:test`)

## Overview

Added a Jest-compatible mocking helper plus lifecycle hooks to the native test
runner. The mock module can:

- create call-tracking spy functions (`mock.fn`)
- replace/spy on exports of any imported module, visible to all importers (`mock.module`)
- restore originals manually (`handle.restore()`, `mock.restoreAll()`), or
  automatically at the end of the test that registered them

It is exposed both as its own module (`como:mock`) and re-exported from
`como:test`.

## Files

### Created
- `lib/como/js/mock.ts` — `fn`, `module`, `restoreAll`, mock registry.
- `lib/como/mock.go` — native op `como:mock.go#set_module_export`.
- `lib/como/types/mock.d.ts` — `declare module 'como:mock'` types.
- `tests/fixtures/mock/math.js`, `tests/fixtures/mock/calc.js` — SUT fixtures.
- `tests/test-mock.test.ts` — mock/spy/module-mocker coverage.
- `tests/test-hooks.test.ts` — lifecycle hook coverage.
- `docs/implementation/MOCK_SUMMARY.md` — this document.

### Modified
- `lib/como/js/test.ts` — re-export `mock`; add `beforeAll`/`afterAll`/
  `beforeEach`/`afterEach`; restore the mocks a test registered once that test
  finishes, and nothing else (see [Restoration scope](#restoration-scope)).
- `lib/como/js/expect.js` — add `toHaveBeenCalled`, `toHaveBeenCalledTimes`,
  `toHaveBeenCalledWith` (with `.not` support).
- `js/module_loader.go` — track loaded `JSModuleDef`s by filename; add
  `Context.SetModuleExportValue`.
- `lib/como/main.go` — register the native mock module.
- `lib/como/types/test.d.ts` — add mock/hooks/promiso/suites types; remove the
  stale bench declarations that belong to `como:bench`.
- `tsconfig.json` — add `como:mock` path mapping.

## Why a native op is required

QuickJS module namespaces are exotic objects whose exports are **read-only from
JavaScript**, even though their property descriptors report `writable: true`:

```
desc add: {"writable":true,"enumerable":true,"configurable":false}
ns.add = 42; // TypeError: 'add' is read-only
```

The C API `JS_SetModuleExport` writes through the module's live binding
(`var_ref`), bypassing the exotic namespace guard. So the JS layer snapshots the
current values by reading the namespace, then calls the native
`set_module_export(filename, name, value)` op. Restore re-applies the snapshots
in reverse (LIFO) order.

## API

```ts
import { describe, test, expect, mock } from 'como:test'
// or: import mock from 'como:mock'

// spies
const fn = mock.fn((a, b) => a + b)
fn(1, 2)
fn.mock.calls         // [[1, 2]]
fn.mock.results       // [{ type: 'return', value: 3 }]
fn.mock.callCount()   // 1
fn.mockImplementation / mockReturnValue / mockResolvedValue / mockReset / mockName

// module mocking
const h = await mock.module('/abs/path/to/mod.js', {
    fnName: mock.fn(),   // replace export with a spy
    other: 'spy',        // wrap the original, keep behavior, track calls
    value: 42            // replace a plain value export
})
h.restore()              // manual restore (idempotent)
mock.restoreAll()        // bulk restore
```

Matchers:

```ts
expect(fn).toHaveBeenCalled()
expect(fn).toHaveBeenCalledTimes(2)
expect(fn).toHaveBeenCalledWith('a', 1)
expect(fn).not.toHaveBeenCalled()
```

Lifecycle hooks (suite-scoped via the `describe` context, or top-level as
global defaults):

```ts
import { describe, beforeEach, afterEach, beforeAll, afterAll } from 'como:test'

beforeEach(() => {})            // global: runs before every test
describe('s', ({ test, beforeEach }) => {
    beforeEach(() => {})        // suite-only
    test('t', () => {})
})
```

Execution order: root `beforeAll` → suite `beforeAll` → root `beforeEach` →
suite `beforeEach` → test → suite `afterEach` → root `afterEach` → the scope
that test registered (see below).

## Restoration scope

A test's mocks are restored when that test finishes: the runner runs each test
body in a scope and unwinds what was registered inside it. Nothing else is
unwound, deliberately. A blanket `mock.restoreAll()` after every test also
undid

- the mocks a suite installed for the whole run — a `tests/setup.ts` that
  redirects the database, the clock or the file system — and
- the mocks of tests still running alongside it, when
  `TEST_PARALLEL > 1`.

So a mock that is meant to outlive one test belongs to the suite, and the suite
restores it:

```ts
// tests/setup.ts — installed once, in effect for every test in the run
const handle = await mock.module('some/module', { overrides })
// ...
afterAll(() => handle.restore())   // or mock.restoreAll()
```

A module mock is process-global, so two tests cannot mock the same module while
running at the same time: whichever restores it first wins, and the other sees
the original back. Keep module-mocking tests in one test, or in a file that runs
alone. Mocks that are not module-wide — `mock.fn()` and plain spies — have no
such constraint.

## Tests

`go run . ./tests/test-mock.test.ts` → 8 passed.
`go run . ./tests/test-hooks.test.ts` → 3 passed.
Full suite: 467 tests, 458 passed, 9 skipped, 0 failed.

## Known limitations

- **Parallelism.** Tests within a run execute up to `TEST_PARALLEL` (default 5)
  concurrently. Module mocking mutates global module state, so two tests that
  mock the same module at the same time will interfere. Keep such tests in
  dedicated files or run with `TEST_PARALLEL=1`.
- **Specifier matching.** `mock.module` matches the same normalized filename the
  loader used. Absolute paths work directly; relative specifiers should be
  resolved to absolute paths by the caller (bare specifiers like `node:path`
  work as-is).
- **Indirect/re-exported exports** (`export * from ...`) may not be settable
  because their live binding is resolved to another module's entry; only local
  exports are guaranteed.
- **CJS `require`d modules** keep their own cache/registry and are not covered;
  only ES modules (and native `.go` C modules) are.
- Mocking relies on Como's QuickJS build exposing `JS_SetModuleExport` writes to
  linked modules; this is engine-specific (not portable to V8/JSC).
