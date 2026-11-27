import assert from 'como:assert';
import colors from 'como:colors';
import expect from 'como:expect';
import mock from 'como:mock';

export { assert, expect, mock };
export function timeThis() {
    const start = Date.now();

    let final = 0;

    return {
        end: () => {
            final = Date.now() - start;
            return final;
        },
        get: () => {
            return final;
        }
    };
}

export function bench() {
    const start = Date.now();

    return () => {
        const end = Date.now();
        console.log('ended in ===> ', end - start);
    };
}

export const promiso = () => {
    let resolve: (value: void | PromiseLike<void>) => void = () => {};
    let reject: (value: void | PromiseLike<void>) => void = () => {};

    const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
    });

    return {
        promise,
        resolve,
        reject
    };
};

export function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export const awaitFor = async (condition: () => boolean) => {
    return new Promise((resolve, reject) => {
        const interval = setInterval(() => {
            if (condition()) {
                clearInterval(interval);
                resolve(void 0);
            }
        }, 10);
    });
};

type TestFunction = (ctx: { expect: typeof expect; assert: typeof assert; done: () => void }) => Promise<any> | any;
export const test = (name: string, fn: TestFunction, options?: { timeout?: number }) => {
    describe('X', async ({ test }) => {
        test(name, fn, options);
    });
};

test.only = test;
test.skip = test;

type Hook = () => Promise<any> | any;
type HookSet = { beforeAll: Hook[]; afterAll: Hook[]; beforeEach: Hook[]; afterEach: Hook[] };

const createHookSet = (): HookSet => ({ beforeAll: [], afterAll: [], beforeEach: [], afterEach: [] });

const rootHooks = createHookSet();
const rootState = { beforeAllDone: false };
let currentHooks: HookSet | null = null;

const addHook = (kind: keyof HookSet) => (hook: Hook) => {
    (currentHooks ?? rootHooks)[kind].push(hook);
};

export const beforeAll = addHook('beforeAll');
export const afterAll = addHook('afterAll');
export const beforeEach = addHook('beforeEach');
export const afterEach = addHook('afterEach');

const runHooks = async (hooks: HookSet, kind: keyof HookSet) => {
    for (const hook of hooks[kind]) {
        await hook();
    }
};

const clearLastLine = (num = 1) => {
    process.stdout.write(`\x1b[${num}A`); // Move cursor up one line
    process.stdout.write('\x1b[2K'); // Clear the entire line
};

type ITest = {
    name: string;
    id: number;
    status: 'pending' | 'running' | 'done' | 'error' | 'skipped';
    duration: number;
    error?: Error;
    only?: boolean;
    suiteName?: string;
    reported?: boolean;
    fn: (...args: any[]) => Promise<any>;
    startTime: number;
};

export let suites: Array<{ name: string; tests: ITest[]; hooks?: HookSet; afterAllRun?: boolean }> = [];

const write = (str: string) => {
    process.stdout.write(str);
};

let GLOBAL_PARALL_TESTS = Number(process.env.TEST_PARALLEL ?? 5);
let allTestsFinished = false;
const startTime = Date.now();
let tim: any = null;
let currentRunningTests: ITest[] = [];

const statuses = {
    done: {
        symbol: () => colors.green('✓')
    },
    error: {
        symbol: () => colors.red('✗')
    },
    pending: {
        symbol: () => colors.red('|')
    },
    running: {
        symbol: () => colors.cyan(['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'][Math.floor(Date.now() / 100) % 10])
    },
    skipped: {
        symbol: () => colors.gray('⊘')
    }
};

function printTestResult(test: ITest) {
    let formatTestName = colors.white(test.name);
    let suiteName = test.suiteName ? colors.gray(` ${test.suiteName} > `) : ' ';

    if (test.status === 'skipped') {
        formatTestName = colors.gray().strikethrough(test.name);
    } else if (test.status === 'running') {
        formatTestName = colors.gray(test.name);
    }

    let duration = test.status === 'skipped' || test.status === 'running' ? '' : colors.gray(` (${test.duration}ms)`);

    write(` ${statuses[test.status].symbol()}` + suiteName + formatTestName + duration + '\n');

    if (test.error) {
        write('\n');
        const errorMessage = test.error.message || String(test.error);
        write(colors.red('    ' + errorMessage) + '\n');

        const { message, ...rest } = (test.error ?? {}) as any;
        const err = test.error as any;
        const { details } = err;
        delete err.details;
        console.log(err);
        if (details) {
            console.log(details);
        }
    }
}

function printFinalSummary() {
    const totalTests = suites.map(suite => suite.tests).flat();
    const passedTests = totalTests.filter(t => t.status === 'done');
    const failedTests = totalTests.filter(t => t.status === 'error');
    const skippedTests = totalTests.filter(t => t.status === 'skipped');
    const totalDuration = Date.now() - startTime;

    write('\n' + '─'.repeat(70) + '\n');
    write(colors.bold('\nTest Summary:\n'));
    write(`  Total:    ${totalTests.length}\n`);
    write(`  ${colors.green('✓ Passed:')}  ${passedTests.length}\n`);

    if (failedTests.length > 0) {
        write(`  ${colors.red('✗ Failed:')}  ${failedTests.length}\n`);
    }

    if (skippedTests.length > 0) {
        write(`  ${colors.gray('⊘ Skipped:')} ${skippedTests.length}\n`);
    }

    write(`  Duration: ${totalDuration}ms\n\n`);

    if (failedTests.length > 0) {
        write(colors.red('Tests failed!\n\n'));
        process.exitCode = 1;
    } else {
        write(colors.green('All tests passed!\n\n'));
    }

    clearInterval(tim);
}

export function run(parallel = GLOBAL_PARALL_TESTS) {
    if (allTestsFinished) {
        return;
    }

    const onlySuites = suites
        .filter(s => s.tests.find(t => t.only))
        .map(s => {
            return { name: s.name, tests: s.tests.filter(t => t.only) };
        });

    if (onlySuites.length) {
        suites = onlySuites;
    }

    let totalTests = suites.map(suite => suite.tests).flat();
    let runningTests = totalTests.filter(t => t.status === 'running');
    let runningTestsCounter = runningTests.length;

    const clearRunning = () => {
        if (tim) clearInterval(tim);
        currentRunningTests.forEach(() => {
            clearLastLine();
        });
    };

    const printRunning = () => {
        currentRunningTests.forEach(test => {
            printTestResult(test);
        });

        if (tim) clearInterval(tim);
        tim = setInterval(() => {
            currentRunningTests.forEach(() => {
                clearLastLine();
            });

            currentRunningTests.forEach(test => {
                printTestResult(test);
            });
        }, 250);
    };

    const handleTestRun = async (test: ITest, error?: Error) => {
        if (error) {
            test.error = error;
            test.status = 'error';
        } else {
            test.status = 'done';
        }

        test.duration = Date.now() - test.startTime;

        // Run afterAll hooks for suites whose tests have all settled
        for (const suite of suites) {
            if (suite.afterAllRun || suite.tests.length === 0) {
                continue;
            }

            const active = suite.tests.filter(t => t.status === 'pending' || t.status === 'running');
            if (active.length > 0) {
                continue;
            }

            suite.afterAllRun = true;
            try {
                if (suite.hooks) {
                    await runHooks(suite.hooks, 'afterAll');
                }
            } catch (hookError) {
                if (!test.error) {
                    test.error = hookError as Error;
                    test.status = 'error';
                }
            }
        }

        // Recalculate after this test finishes
        const allTests = suites.map(suite => suite.tests).flat();
        const stillRunning = allTests.filter(t => t.status === 'running');
        const stillPending = allTests.filter(t => t.status === 'pending' && test.only !== true);

        clearRunning();

        // Print result immediately
        printTestResult(test);

        printRunning();

        if (stillPending.length > 0) {
            process.nextTick(run);
        } else if (stillRunning.length === 0) {
            // All tests done
            allTestsFinished = true;
            try {
                await runHooks(rootHooks, 'afterAll');
            } catch (hookError) {
                console.log(hookError);
            }
            printFinalSummary();
        }
    };

    clearRunning();
    for (let suite of suites) {
        for (let test of suite.tests) {
            if (test.status !== 'pending' && test.status !== 'skipped') {
                continue;
            }

            if (runningTestsCounter >= parallel) {
                break;
            }

            if (test.status === 'skipped') {
                if (test.reported) {
                    continue;
                }

                test.reported = true;
                printTestResult(test);
                continue;
            }

            test.status = 'running';
            ++runningTestsCounter;
            test.startTime = Date.now();
            test.duration = 0;

            currentRunningTests.push(test);
            let error: any = null;
            test.fn({ expect, assert })
                .catch((err: any) => {
                    error = err;
                })
                .finally(async () => {
                    const previousRunning = currentRunningTests.length;
                    currentRunningTests = currentRunningTests.filter(t => t !== test);
                    if (previousRunning - currentRunningTests.length === 1) {
                        clearLastLine();
                    }

                    await handleTestRun(test, error);
                });
        }
    }

    printRunning();
}

export async function describe(
    name: string,
    fn: (ctx: {
        test: typeof test;
        assert: typeof assert;
        expect: typeof expect;
        mock: typeof mock;
        beforeEach: typeof beforeEach;
        afterEach: typeof afterEach;
        beforeAll: typeof beforeAll;
        afterAll: typeof afterAll;
    }) => Promise<void>
) {
    let suiteName = name;
    let _id = 0;
    const tests: any[] = [];
    const suiteHooks = createHookSet();
    const suiteState = { beforeAllDone: false };

    const test = function (this: any, name: string, testFn: TestFunction, options?: { timeout?: number }) {
        const binds = this || {};
        const fnCopy = testFn;
        const fn = async (ctx: any) => {
            const p = promiso();
            let promise = Promise.resolve<any>(void 0);

            const done = () => {
                p.resolve();
            };

            ctx.done = done;
            const proxiedObject = new Proxy(ctx, {
                get: function (target: any, prop: any, receiver: any) {
                    if (prop === 'done') {
                        promise = p.promise;
                    }
                    return Reflect.get(target, prop, receiver);
                }
            });

            return new Promise(async (resolve, reject) => {
                const t = setTimeout(() => {
                    reject(new Error('timedout'));
                }, options?.timeout ?? 5000);

                let error: any = null;
                try {
                    if (!rootState.beforeAllDone) {
                        rootState.beforeAllDone = true;
                        await runHooks(rootHooks, 'beforeAll');
                    }
                    if (!suiteState.beforeAllDone) {
                        suiteState.beforeAllDone = true;
                        await runHooks(suiteHooks, 'beforeAll');
                    }
                    await runHooks(rootHooks, 'beforeEach');
                    await runHooks(suiteHooks, 'beforeEach');
                    await mock.runInScope(async () => {
                        await fnCopy(proxiedObject);
                        await promise;
                    });
                } catch (e) {
                    error = e;
                }

                try {
                    await runHooks(suiteHooks, 'afterEach');
                    await runHooks(rootHooks, 'afterEach');
                } catch (hookError) {
                    if (!error) error = hookError;
                }

                // Mocks a test registered are restored with its scope by runInScope. Nothing
                // global is unwound here on purpose: a blanket restoreAll would also undo the
                // mocks a suite installed for the whole run (a tests/setup.ts), and the mocks of
                // tests that are still running alongside this one.
                clearTimeout(t);

                if (error) {
                    reject(error);
                } else {
                    resolve(null);
                }
            });
        };

        tests.push({ name, fn, id: _id++, status: 'pending', duration: 0, startTime: 0, suiteName, ...binds });
    };

    test.only = test.bind({ only: true });
    test.skip = test.bind({ status: 'skipped' });

    const previousHooks = currentHooks;
    currentHooks = suiteHooks;
    try {
        await fn({ test, assert, expect, mock, beforeEach, afterEach, beforeAll, afterAll });
    } finally {
        currentHooks = previousHooks;
    }

    suites.push({
        name,
        tests,
        hooks: suiteHooks
    });

    process.nextTick(run);
}
