import { describe, sleep } from 'como:test';

const fixtures = Como.path.resolve(import.meta.dir, './fixtures/worker');

// Starts a worker and resolves with the first `count` messages it posts
const collect = (script: string, count: number, options?: Como.WorkerOptions, send?: unknown[]) => {
    return new Promise<{ messages: any[]; worker: Como.WorkerHandle }>(resolve => {
        const messages: any[] = [];
        const worker = Como.worker(
            script,
            message => {
                messages.push(message);
                if (messages.length === count) {
                    resolve({ messages, worker });
                }
            },
            options
        );

        send?.forEach(message => worker.postMessage(message));
    });
};

describe('worker', async ({ test }) => {
    test('file script can post a message while loading', async ({ expect }) => {
        const { messages, worker } = await collect(`${fixtures}/hello.ts`, 1);
        worker.terminate();
        expect(messages).toEqual(['Hi']);
    });

    test('onmessage receives messages and postMessage replies', async ({ expect }) => {
        const { messages, worker } = await collect(`${fixtures}/echo.ts`, 1, undefined, ['Bar']);
        worker.terminate();
        expect(messages).toEqual([{ foo: 'Bar' }]);
    });

    test('inline code with isCode', async ({ expect }) => {
        const { messages, worker } = await collect(
            `globalThis.onmessage = n => postMessage(n * 2)`,
            1,
            { isCode: true, filename: 'inline.js' },
            [21]
        );
        worker.terminate();
        expect(messages).toEqual([42]);
    });

    test('messages arrive in order', async ({ expect }) => {
        const numbers = Array.from(Array(500).keys());
        const { messages, worker } = await collect(
            `globalThis.onmessage = n => postMessage(n)`,
            numbers.length,
            { isCode: true },
            numbers
        );
        worker.terminate();
        expect(messages).toEqual(numbers);
    });

    test('objects, arrays and null are copied', async ({ expect }) => {
        const message = { a: 1, b: ['x', 2, true], c: null, d: { e: 'f' } };
        const { messages, worker } = await collect(
            `globalThis.onmessage = m => postMessage(m)`,
            1,
            { isCode: true },
            [message]
        );
        worker.terminate();
        expect(messages).toEqual([message]);
    });

    test('a worker can post the string "exit"', async ({ expect }) => {
        const { messages, worker } = await collect(
            `globalThis.onmessage = () => { postMessage('exit'); postMessage('after') }`,
            2,
            { isCode: true },
            [1]
        );
        worker.terminate();
        expect(messages).toEqual(['exit', 'after']);
    });

    test('worker without onmessage exits by itself', async ({ assert }) => {
        let ran = false;
        Como.worker(`postMessage('done')`, () => (ran = true), { isCode: true });
        await sleep(300);
        assert.ok(ran, 'worker should have posted');
    });

    test('worker uses timers and Como globals', async ({ expect }) => {
        const { messages, worker } = await collect(
            `setTimeout(() => postMessage(typeof Como.createWorker), 10)`,
            1,
            { isCode: true }
        );
        worker.terminate();
        expect(messages).toEqual(['function']);
    });

    test('terminate can be called many times and before messages', async ({ assert }) => {
        const worker = Como.worker(`globalThis.onmessage = () => postMessage(1)`, () => {}, { isCode: true });
        worker.postMessage('x');
        worker.terminate();
        worker.terminate();
        worker.terminate();
        worker.postMessage('after terminate');
        await sleep(50);
        assert.ok(true);
    });

    test('terminate stops a worker that is waiting for messages', async ({ expect }) => {
        const messages: unknown[] = [];
        const worker = Como.worker(`globalThis.onmessage = m => postMessage(m)`, m => messages.push(m), {
            isCode: true
        });
        worker.postMessage(1);
        await sleep(100);
        worker.terminate();
        await sleep(50);
        expect(messages).toEqual([1]);
    });

    test('an error inside a worker does not stop the main thread', async ({ expect }) => {
        Como.worker(`throw new Error('error from worker')`, () => {}, { isCode: true });
        await sleep(100);

        const { messages, worker } = await collect(`${fixtures}/echo.ts`, 1, undefined, ['still alive']);
        worker.terminate();
        expect(messages).toEqual([{ foo: 'still alive' }]);
    });

    test('an exception in onmessage stops only that worker', async ({ expect }) => {
        const worker = Como.worker(
            `globalThis.onmessage = () => { throw new Error('bad message') }`,
            () => {},
            { isCode: true }
        );
        worker.postMessage(1);
        await sleep(100);
        worker.terminate();

        const next = await collect(`${fixtures}/echo.ts`, 1, undefined, ['ok']);
        next.worker.terminate();
        expect(next.messages).toEqual([{ foo: 'ok' }]);
    });

    test('nested worker', async ({ expect }) => {
        const { messages, worker } = await collect(
            `
            globalThis.onmessage = msg => {
                const inner = Como.worker(
                    'globalThis.onmessage = m => postMessage(m + "!")',
                    reply => { postMessage(reply); inner.terminate(); },
                    { isCode: true }
                );
                inner.postMessage(msg);
            }
            `,
            1,
            { isCode: true },
            ['hey']
        );
        worker.terminate();
        expect(messages).toEqual(['hey!']);
    });

    test('rejects invalid arguments', async ({ expect }) => {
        expect(() => Como.worker('', () => {})).toThrow();
        // @ts-expect-error script must be a string
        expect(() => Como.worker(1, () => {})).toThrow();
        // @ts-expect-error callback must be a function
        expect(() => Como.worker('x.js', 'nope')).toThrow();
        // @ts-expect-error options must be an object
        expect(() => Como.worker('x', () => {}, null)).toThrow();
    });

    test('functions cannot be posted', async ({ expect }) => {
        const worker = Como.worker(`globalThis.onmessage = () => {}`, () => {}, { isCode: true });
        expect(() => worker.postMessage(() => {})).toThrow();
        worker.terminate();
    });
});

describe('asyncWorker', async ({ test }) => {
    test('resolves with the function result', async ({ expect }) => {
        const result = await Como.asyncWorker(async () => ({ data: 'worker ran perfectly' }));
        expect(result).toEqual({ data: 'worker ran perfectly' });
    });

    test('rejects with the error thrown in the worker', async ({ expect }) => {
        const error = await Como.asyncWorker(() => {
            throw new Error('test');
        }).catch((e: Error) => e);

        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe('test');
    });

    test('worker runs as a main module of the caller file', async ({ expect }) => {
        const meta = await Como.asyncWorker(async () => ({ ...import.meta }));
        expect(meta).toEqual({ ...import.meta, main: true });
    });

    test('relative imports resolve from the caller file', async ({ expect }) => {
        const result = await Como.asyncWorker(async () => {
            const { increment } = await import('./fixtures/worker/increment');
            return increment(1);
        });
        expect(result).toBe(2);
    });

    test('waits for async work', async ({ expect }) => {
        const result = await Como.asyncWorker(() => new Promise(resolve => setTimeout(() => resolve('late'), 100)));
        expect(result).toBe('late');
    });

    test('rejects invalid arguments', async ({ expect }) => {
        // @ts-expect-error fn must be a function
        expect(() => Como.asyncWorker('nope')).toThrow();
    });
});

describe('createWorker', async ({ test }) => {
    test('exec runs the function in a worker', async ({ expect }) => {
        const worker = Como.createWorker(async (args: { data: string }) => args);
        const first = await worker.exec({ data: 'one' });
        const second = await worker.exec({ data: 'two' });
        worker.terminate();

        expect(first).toEqual({ data: 'one' });
        expect(second).toEqual({ data: 'two' });
    });

    test('a pool runs many tasks', async ({ expect }) => {
        const worker = Como.createWorker(async (n: number) => n, { pool: 5 });
        const numbers = Array.from(Array(200).keys());
        const results = await Promise.all(numbers.map(n => worker.exec(n)));
        worker.terminate();
        expect(results).toEqual(numbers);
    });

    test('a single worker handles a large queue', async ({ expect }) => {
        const worker = Como.createWorker(async (n: number) => n, { pool: 1 });
        const numbers = Array.from(Array(5000).keys());
        const results = await Promise.all(numbers.map(n => worker.exec(n)));
        worker.terminate();
        expect(results).toEqual(numbers);
    });

    test('tasks are dispatched to free workers', async ({ expect }) => {
        const worker = Como.createWorker(async (action: string) => action, { pool: 3 });
        worker.exec('a');
        worker.exec('a');
        const a = worker.exec('a');
        worker.exec('a');
        const b = worker.exec('b');

        expect(await b).toBe('b');
        expect(await a).toBe('a');
        worker.terminate();
    });

    test('errors keep message and worker source in the stack', async ({ expect }) => {
        const worker = Como.createWorker(async (_arg: { data: string }) => {
            const nested = () => {
                throw new Error('some error xxx');
            };

            nested();
            return { p: 9 };
        });

        const error = await worker.exec({ data: 'x' }).catch((e: Error) => e);
        worker.terminate();

        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toContain('some error xxx');
        expect((error as Error).stack).toContain('throw new Error("some error xxx")');
    });

    test('a failed task does not break the worker', async ({ expect }) => {
        const worker = Como.createWorker(async (n: number) => {
            if (n < 0) throw new Error('negative');
            return n;
        });

        const failed = await worker.exec(-1).catch((e: Error) => e.message);
        const ok = await worker.exec(3);
        worker.terminate();

        expect(failed).toBe('negative');
        expect(ok).toBe(3);
    });

    test('nested pools', async ({ expect }) => {
        const worker = Como.createWorker(
            async (arg: string) => {
                const inner = Como.createWorker(async (arg: string) => arg + 'b', { pool: 2 });
                const result = await inner.exec(arg);
                inner.terminate();
                return result;
            },
            { pool: 3 }
        );

        const result = await worker.exec('a');
        worker.terminate();
        expect(result).toBe('ab');
    });

    test('process.exit in a worker rejects the running task', async ({ expect }) => {
        const worker = Como.createWorker(async () => {
            process.exit(1);
            return new Promise(() => {});
        });

        const error = await worker.exec(undefined).catch((e: Error) => e.message);
        worker.terminate();
        expect(error).toBe('worker exited');
    });

    test('exec after terminate rejects', async ({ expect }) => {
        const worker = Como.createWorker(async (n: number) => n);
        worker.terminate();
        worker.terminate();
        const error = await worker.exec(1).catch((e: Error) => e.message);
        expect(error).toBe('worker is terminated');
    });

    test('rejects invalid arguments', async ({ expect }) => {
        // @ts-expect-error fn must be a function
        expect(() => Como.createWorker('nope')).toThrow();
        expect(() => Como.createWorker(async () => 1, { pool: 0 })).toThrow();
        // @ts-expect-error pool must be a number
        expect(() => Como.createWorker(async () => 1, { pool: '2' })).toThrow();
    });

    test('worker runs native modules on its own runtime', async ({ expect }) => {
        const file = `${fixtures}/hello.ts`;
        const worker = Como.createWorker(async (filename: string) => {
            const fs = await import('fs');
            const text = await fs.readFile(filename, 'utf8');
            let rejected = false;
            try {
                await fs.readFile(1);
            } catch (err) {
                rejected = err instanceof Error && err.message.includes('must be a string');
            }
            return { text, rejected };
        });

        const result = await worker.exec(file);
        worker.terminate();
        expect(result.rejected).toBe(true);
        expect(result.text).toContain('Hi');
    });
});
