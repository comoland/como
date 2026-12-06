import { sleep, describe, assert, timeThis, promiso, awaitFor } from 'como:test';
import exec from 'std:exec';
import path from 'path';

const runComo = async (script: string) => {
    const chunks: Buffer[] = [];
    const collect = (chunk: Uint8Array) => {
        chunks.push(Buffer.from(chunk));
    };
    try {
        await exec.command('go', ['run', '.', script]).stdout(collect).stderr(collect).run();
        return { code: 0, output: Buffer.concat(chunks).toString() };
    } catch (e) {
        return {
            code: (e as { code?: number }).code ?? 1,
            output: Buffer.concat(chunks).toString()
        };
    }
};

const assertCleanShutdown = (output: string) => {
    assert.ok(!/gc_obj_list|SIGABRT|SIGSEGV|Assertion `list_empty/.test(output), `must not crash on shutdown: ${output}`);
};

describe('timers', async ({ test }) => {
    test('setTimeout should execute callback after delay', async () => {
        let executed = false;
        setTimeout(() => {
            executed = true;
        }, 10);

        await sleep(20);
        assert.ok(executed, 'setTimeout callback should execute');
    });

    test('setTimeout should return a timer ID', () => {
        const timerId = setTimeout(() => {}, 100);
        assert.ok(timerId !== undefined, 'setTimeout should return a value');
        assert.ok(timerId !== null, 'timer ID should not be null');
        clearTimeout(timerId);
    });

    test('clearTimeout should prevent callback execution', async () => {
        let executed = false;
        const timerId = setTimeout(() => {
            executed = true;
        }, 50);

        clearTimeout(timerId);
        await sleep(60);
        assert.ok(!executed, 'clearTimeout should prevent callback execution');
    });

    test('setInterval should execute callback repeatedly', async () => {
        let count = 0;
        const intervalId = setInterval(() => {
            count++;
        }, 10);

        await awaitFor(() => count >= 3);
        clearInterval(intervalId);
        assert.ok(count >= 3, 'setInterval should execute multiple times');
    });

    test('clearInterval should stop interval execution', async () => {
        let count = 0;
        const intervalId = setInterval(() => {
            count++;
        }, 10);

        await sleep(25);
        clearInterval(intervalId);
        const initialCount = count;
        await sleep(20);
        assert.equal(count, initialCount, 'clearInterval should stop execution');
    });

    test('multiple clearTimeout calls should be safe', () => {
        const timerId = setTimeout(() => {
            assert.ok(0, 'This should not execute');
        }, 100);

        clearTimeout(timerId);
        clearTimeout(timerId);
        clearTimeout(timerId);

        // Test passes if no assertion error is thrown
        assert.ok(true, 'Multiple clearTimeout calls should be safe');
    });

    test('setImmediate should execute callback on next tick', async () => {
        let executed = false;
        setImmediate(() => {
            executed = true;
        });

        await sleep(5);
        assert.ok(executed, 'setImmediate should execute on next tick');
    });

    test('clearImmediate should prevent immediate execution', async () => {
        let executed = false;
        const immediateId = setImmediate(() => {
            executed = true;
        });

        clearImmediate(immediateId);
        await sleep(5);
        assert.ok(!executed, 'clearImmediate should prevent execution');
    });

    test('timer IDs should be unique', () => {
        const timer1 = setTimeout(() => {}, 100);
        const timer2 = setTimeout(() => {}, 100);
        const interval1 = setInterval(() => {}, 100);
        const interval2 = setInterval(() => {}, 100);

        assert.ok(timer1 !== timer2, 'setTimeout IDs should be unique');
        assert.ok(interval1 !== interval2, 'setInterval IDs should be unique');
        assert.ok(timer1 !== interval1, 'Different timer types should have different IDs');

        clearTimeout(timer1);
        clearTimeout(timer2);
        clearInterval(interval1);
        clearInterval(interval2);
    });

    test('timers should handle zero delay', async () => {
        let executed = false;
        setTimeout(() => {
            executed = true;
        }, 0);

        await sleep(5);
        assert.ok(executed, 'setTimeout with zero delay should execute');
    });

    test('it should time out', () => {
        const timer = setTimeout(() => {
            assert.ok(0);
        });

        const timer2 = setInterval(() => {
            assert.ok(0);
        });

        setInterval(function (this: any) {
            clearTimeout(this);
        });

        clearTimeout(timer);
        clearInterval(timer2);
    });

    test('nested timers', async () => {
        const results: any = [];
        const expected = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        setTimeout(() => {
            results.push(1);
            setTimeout(
                (arg: number) => {
                    results.push(arg);
                    let b = arg + 1;
                    let int = setInterval(function (this: any) {
                        if (b === 10) {
                            clearInterval(int);
                        }
                        results.push(b++);
                    }, 10);
                },
                10,
                2
            );
        }, 10);

        await awaitFor(() => results.length === expected.length);
        assert.equal(results, expected);
    });

    test('nested correct time', async () => {
        const t = timeThis();
        setTimeout(() => {
            setTimeout(() => {
                setTimeout(() => {
                    setTimeout(() => {
                        setTimeout(() => {
                            setTimeout(() => {
                                t.end();
                            }, 100);
                        }, 100);
                    }, 100);
                }, 100);
            }, 100);
        }, 100);

        await awaitFor(() => t.get() > 600);
        assert.ok(t.get() > 600);
        // assert.ok(t.get() < 650, 'time should be between 600 and 650');
    });

    test('it should be called on Timeout', async () => {
        const msg = await new Promise(resolve => {
            setTimeout(() => {
                resolve('called');
            }, 1);
        });

        assert.equal(msg, 'called');
    });

    test('it should access arguments', async () => {
        const arr = Array.from(Array(10).keys());
        const result: any = [];
        arr.forEach(key => {
            setTimeout(
                (arg: number) => {
                    result.push(arg);
                },
                key * 2,
                key
            );
        });

        await sleep(60);
        assert.equal(result, arr);
    });

    test('unref should not prevent timer callback', async () => {
        let executed = false;
        const timer = setTimeout(() => {
            executed = true;
        }, 20);
        timer.unref();
        await sleep(50);
        assert.ok(executed, 'unref should not cancel the timer');
        clearTimeout(timer);
    });

    test('multiple unref calls should be safe', async () => {
        let executed = false;
        const timer = setTimeout(() => {
            executed = true;
        }, 20);
        timer.unref();
        timer.unref();
        await sleep(50);
        assert.ok(executed, 'timer should still fire after multiple unref calls');
        clearTimeout(timer);
    });

    test('ref after unref should restore timer handle', async () => {
        let executed = false;
        const timer = setTimeout(() => {
            executed = true;
        }, 20);
        timer.unref();
        timer.ref();
        await sleep(50);
        assert.ok(executed, 'timer should fire after ref restores the handle');
        clearTimeout(timer);
    });

    test('unref on interval should not stop repeats', async () => {
        let count = 0;
        const intervalId = setInterval(() => {
            count++;
        }, 10);
        intervalId.unref();
        await awaitFor(() => count >= 3);
        clearInterval(intervalId);
        assert.ok(count >= 3, 'unref on interval should not stop execution');
    });

    test('clearTimeout after unref should still prevent callback', async () => {
        let executed = false;
        const timer = setTimeout(() => {
            executed = true;
        }, 50);
        timer.unref();
        clearTimeout(timer);
        await sleep(60);
        assert.ok(!executed, 'clearTimeout should still cancel after unref');
    });

    test('clear before unref should be safe', async () => {
        let executed = false;
        const timer = setTimeout(() => {
            executed = true;
        }, 50);
        clearTimeout(timer);
        timer.unref();
        await sleep(60);
        assert.ok(!executed, 'clear before unref should prevent callback');
    });

    test('ref without prior unref should be a no-op', async () => {
        let executed = false;
        const timer = setTimeout(() => {
            executed = true;
        }, 20);
        timer.ref();
        await sleep(40);
        assert.ok(executed, 'ref without unref should not break the timer');
        clearTimeout(timer);
    });

    test('unref ref unref should still fire the callback', async () => {
        let executed = false;
        const timer = setTimeout(() => {
            executed = true;
        }, 30);
        timer.unref();
        timer.ref();
        timer.unref();
        await sleep(50);
        assert.ok(executed, 'timer should fire after unref/ref/unref');
    });

    test('double ref after unref should be safe', async () => {
        let executed = false;
        const timer = setTimeout(() => {
            executed = true;
        }, 25);
        timer.unref();
        timer.ref();
        timer.ref();
        await sleep(45);
        assert.ok(executed, 'timer should fire after unref then multiple ref calls');
        clearTimeout(timer);
    });

    test('unref on setImmediate should still run callback', async () => {
        let executed = false;
        const handle = setImmediate(() => {
            executed = true;
        });
        handle.unref();
        await awaitFor(() => executed);
        assert.ok(executed, 'unref on setImmediate should not skip the callback');
    });

    test('unref timers not cleared before test end should not crash process shutdown', async () => {
        setInterval(() => {}, 120_000).unref();
        setTimeout(() => {}, 120_000).unref();
        await sleep(5);
    });

    test('unref-only script should exit without runtime teardown crash', async () => {
        const script = path.resolve(import.meta.dir, './fixtures/timers-unref-drain.js');
        const { code, output } = await runComo(script);
        assert.equal(code, 0, `expected clean exit, got ${code}: ${output}`);
        assertCleanShutdown(output);
    }, { timeout: 30_000 });

    test('unref one-shot after fire should exit cleanly', async () => {
        const script = path.resolve(import.meta.dir, './fixtures/timers-unref-after-fire.js');
        const { code, output } = await runComo(script);
        assert.equal(code, 0, `expected clean exit, got ${code}: ${output}`);
        assertCleanShutdown(output);
    }, { timeout: 30_000 });

    test('async timers', async () => {
        const p = promiso();

        const prom = (ms: number) =>
            new Promise((resolve, reject) => {
                setTimeout(() => {
                    resolve('done');
                }, ms);
            });

        let r = 0;
        setInterval(async function (this: any) {
            await prom(1000);
            clearInterval(this);
            if (++r === 10) {
                p.resolve();
            }
        }, 100);

        await p.promise;
        assert.equal(r, 10);
    });
});
