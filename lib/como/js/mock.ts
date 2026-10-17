import * as native from 'como:mock.go';

type MockResult = { type: 'return'; value: any } | { type: 'throw'; error: any };

type MockFunction = ((...args: any[]) => any) & {
    mock: {
        calls: any[][];
        results: MockResult[];
        callCount: () => number;
    };
    mockImplementation: (fn: (...args: any[]) => any) => MockFunction;
    mockReturnValue: (value: any) => MockFunction;
    mockResolvedValue: (value: any) => MockFunction;
    mockReset: () => MockFunction;
    mockRestore: () => MockFunction;
    mockName: (name: string) => MockFunction;
    getMockName: () => string;
};

type ModuleMockHandle = {
    namespace: Record<string, any>;
    restore: () => void;
};

type ModuleOverrides = Record<string, MockFunction | ((...args: any[]) => any) | any>;

type ModuleOptions = {
    /**
     * Filename of the importing module. Relative specifiers are resolved
     * against it (mirroring a static import from that file). Defaults to the
     * caller of mock.module, detected from the call stack.
     */
    importer?: string;
};

const callerFile = (): string | undefined => {
    const stack = new Error().stack;
    if (!stack) return undefined;

    for (const line of stack.split('\n')) {
        const match = line.match(/\(?([^()\s]+):\d+:\d+\)?\s*$/);
        if (!match) continue;

        const file = match[1];
        // Skip frames from the mock module itself (shown as "como:mock") and
        // native frames; the first real file is the caller.
        if (!file || file.startsWith('como:') || file === '<anonymous>' || file === 'native') {
            continue;
        }

        return file;
    }

    return undefined;
};

const restoreCallbacks = new Set<() => void>();

// Mocks created while a test scope is active are tracked here so they can be
// restored when that test finishes, without touching mocks owned by tests that
// are still running (tests may execute concurrently).
let activeScope: Set<() => void> | null = null;

const registerRestore = (restore: () => void) => {
    restoreCallbacks.add(restore);
    activeScope?.add(restore);
};

const unregisterRestore = (restore: () => void) => {
    restoreCallbacks.delete(restore);
    activeScope?.delete(restore);
};

/**
 * Run `fn` with a fresh mock scope and restore every module mocked during it
 * when `fn` settles. Used by the test runner so auto-restore only affects the
 * current test.
 */
const runInScope = async <T>(fn: () => Promise<T> | T): Promise<T> => {
    const previous = activeScope;
    const scope = new Set<() => void>();
    activeScope = scope;
    try {
        return await fn();
    } finally {
        activeScope = previous;
        for (const restore of Array.from(scope).reverse()) {
            restore();
        }
    }
};

const fn = (impl: (...args: any[]) => any = () => {}): MockFunction => {
    const original = impl;
    let current = impl;

    const mockFn: any = function (this: any, ...args: any[]) {
        mockFn.mock.calls.push(args);
        try {
            const value = current.apply(this, args);
            mockFn.mock.results.push({ type: 'return', value });
            return value;
        } catch (error) {
            mockFn.mock.results.push({ type: 'throw', error });
            throw error;
        }
    };

    mockFn.mock = {
        calls: [],
        results: [],
        callCount: () => mockFn.mock.calls.length
    };

    mockFn.mockImplementation = (next: any) => {
        current = next;
        return mockFn;
    };

    mockFn.mockReturnValue = (value: any) => {
        current = () => value;
        return mockFn;
    };

    mockFn.mockResolvedValue = (value: any) => {
        current = () => Promise.resolve(value);
        return mockFn;
    };

    mockFn.mockReset = () => {
        mockFn.mock.calls.length = 0;
        mockFn.mock.results.length = 0;
        current = original;
        return mockFn;
    };

    mockFn.mockRestore = mockFn.mockReset;

    mockFn.mockName = (name: string) => {
        mockFn._name = name;
        return mockFn;
    };

    mockFn.getMockName = () => mockFn._name || original?.name || 'mockFn';

    return mockFn as MockFunction;
};

const module = async (
    specifier: string,
    overrides: ModuleOverrides = {},
    options: ModuleOptions = {}
): Promise<ModuleMockHandle> => {
    // Resolve the specifier exactly the way the module loader normalizes a
    // static import from the caller, then import the resolved name so relative
    // specifiers point at the caller's module rather than this file.
    const base = options.importer ?? callerFile() ?? '';
    const resolved = native.resolve_module(specifier, base) as string;
    const ns: any = await import(resolved);
    const originals: Record<string, any> = {};

    for (const key of Object.keys(overrides)) {
        originals[key] = ns[key];
        let replacement = overrides[key];

        if (replacement === 'spy') {
            const target = originals[key];
            if (typeof target !== 'function') {
                throw new TypeError(`mock.module: cannot spy on "${key}" in "${specifier}" — not a function`);
            }
            replacement = fn(function (this: any, ...args: any[]) {
                return target.apply(this, args);
            });
            replacement.mockName(`${key} (spy)`);
        }

        native.set_module_export(resolved, key, replacement);
    }

    let restored = false;
    const restore = () => {
        if (restored) return;
        restored = true;
        for (const key of Object.keys(originals)) {
            native.set_module_export(resolved, key, originals[key]);
        }
        unregisterRestore(restore);
    };

    registerRestore(restore);

    return { namespace: ns, restore };
};

const restoreAll = () => {
    // Reverse order so nested mocks on the same export unwind to the
    // original value instead of to an intermediate mock.
    for (const restore of Array.from(restoreCallbacks).reverse()) {
        restore();
    }
};

const mock = { fn, module, restoreAll, runInScope };

export default mock;
export { fn, module, restoreAll, runInScope };
export type { MockFunction, ModuleMockHandle, ModuleOverrides, MockResult, ModuleOptions };
