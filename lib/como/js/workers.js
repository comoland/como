import * as ops from 'como:worker.go';

// "    at fn (/path/file.ts:12:5)" -> { file: '/path/file.ts', line: 12 }
const parseFrame = frame => {
    const match = frame.match(/\((.*?):(\d+):\d+\)\s*$/);
    return match ? { file: match[1], line: parseInt(match[2]) } : null;
};

// Caller file of createWorker / asyncWorker. Call it directly from them:
// frames are getFilePath, the api function, then the caller.
const getFilePath = () => parseFrame(new Error().stack.split('\n')[2]).file;

/**
 * Low level worker. `script` is a file path, or source code when `isCode` is set.
 * The worker script receives messages with `onmessage` and replies with `postMessage`.
 */
export const worker = (script, onMessage, options = {}) => {
    if (typeof script !== 'string' || script.length === 0) {
        throw new TypeError('worker script must be a non-empty string');
    }

    if (typeof onMessage !== 'function') {
        throw new TypeError('worker onMessage must be a function');
    }

    if (options === null || typeof options !== 'object') {
        throw new TypeError('worker options must be an object');
    }

    const { isCode = false, filename = isCode ? '<worker>' : script } = options;
    const handle = ops.op_spawn(script, onMessage, isCode, filename);

    return {
        postMessage(message) {
            if (typeof message === 'function') {
                throw new TypeError('functions cannot be sent to a worker');
            }

            handle.postMessage(message);
        },
        terminate() {
            handle.terminate();
        }
    };
};

// Points the stack of an error thrown inside a worker at the worker source line.
const addWorkerSource = (error, filename, workerCode) => {
    let stack = error.stack;
    if (!stack) return error;

    for (const frame of stack.split('\n')) {
        const position = parseFrame(frame);
        if (position?.file === filename) {
            stack += `\n (at) ===> ${workerCode.split('\n')[position.line - 1]}`;
        }

        if (frame.includes('_workerFunction')) break;
    }

    const err = new Error(error.message);
    err.stack = stack;
    return err;
};

/**
 * Runs `fn` in a pool of workers: `exec(data)` calls `fn(data)` in the first free worker.
 */
export const createWorker = (fn, options = {}) => {
    const filename = getFilePath();
    const { pool = 1 } = options;

    if (typeof fn !== 'function') {
        throw new TypeError('createWorker expects a function');
    }

    if (typeof pool !== 'number' || pool < 1) {
        throw new Error('pool must be a number greater than 0');
    }

    let lastMessageId = 0;
    let workerCount = 0;
    let terminated = false;

    const workers = [];
    const idle = [];
    const queue = [];
    const tasks = new Map();

    const spawn = () => {
        const workerId = ++workerCount;
        const workerCode = `
            (async () => {
                process.exit = status => postMessage({ workerId: ${workerId}, action: { exit: status } });
                const _workerFunction = ${fn.toString()};
                globalThis.onmessage = async ({ messageId, data }) => {
                    try {
                        const ret = await _workerFunction(data);
                        postMessage({ messageId, error: null, data: ret });
                    } catch (err) {
                        postMessage({ messageId, error: { message: err.message, stack: err.stack }, data: null });
                    }
                };
            })();
        `;

        const child = worker(
            workerCode,
            ({ messageId, error, data, action }) => {
                if (action) {
                    // process.exit() inside the worker
                    child.terminate();
                    workers.splice(workers.indexOf(child), 1);
                    const task = tasks.get(child.messageId);
                    tasks.delete(child.messageId);
                    task?.reject(new Error('worker exited'));
                    return;
                }

                const task = tasks.get(messageId);
                tasks.delete(messageId);

                if (error) {
                    task.reject(addWorkerSource(error, filename, workerCode));
                } else {
                    task.resolve(data);
                }

                if (queue.length > 0) {
                    child.messageId = queue[0].messageId;
                    child.postMessage(queue.shift());
                } else {
                    idle.push(child);
                }
            },
            { isCode: true, filename }
        );

        workers.push(child);
        idle.push(child);
    };

    for (let i = 0; i < pool; i++) {
        spawn();
    }

    return {
        exec: data => {
            if (terminated) {
                return Promise.reject(new Error('worker is terminated'));
            }

            return new Promise((resolve, reject) => {
                const job = { messageId: ++lastMessageId, data };
                tasks.set(job.messageId, { resolve, reject });

                const worker = idle.shift();
                if (worker) {
                    worker.messageId = job.messageId;
                    worker.postMessage(job);
                } else {
                    queue.push(job);
                }
            });
        },
        terminate: () => {
            terminated = true;
            workers.forEach(worker => worker.terminate());
            workers.length = 0;
            idle.length = 0;
        }
    };
};

/**
 * Runs `fn` once in a new worker and resolves with its result.
 */
export const asyncWorker = fn => {
    const filename = getFilePath();

    if (typeof fn !== 'function') {
        throw new TypeError('asyncWorker expects a function');
    }

    const workerCode = `
        globalThis.onmessage = async () => {
            try {
                const fn = ${fn.toString()}
                postMessage({ ret: await fn() });
            } catch (err) {
                postMessage({ err: { message: err.message, stack: err.stack } });
            }
        };
    `;

    return new Promise((resolve, reject) => {
        const child = worker(
            workerCode,
            ({ ret, err }) => {
                if (err) {
                    const error = new Error(err.message);
                    error.stack = err.stack;
                    reject(error);
                } else {
                    resolve(ret);
                }

                setTimeout(() => child.terminate());
            },
            { isCode: true, filename }
        );

        child.postMessage('');
    });
};

globalThis.Como = globalThis.Como ?? {};
Object.assign(globalThis.Como, { worker, createWorker, asyncWorker });
