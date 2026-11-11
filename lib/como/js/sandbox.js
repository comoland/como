import * as op from 'como:sandbox.go';

const MIN_MEMORY = 5 * 1024 * 1024; // 5MB
export async function run(code, options = {}) {
    let { call, timeout = 10 * 1000, maxMemory = 10 * 1024 * 1024} = options;

    const isFunction = typeof code === 'function';

    if (typeof code !== 'string' && !isFunction) {
        throw new Error('code must be a non-empty string or a function');
    }

    if (call && typeof call !== 'function') {
        throw new Error('parent call option must be a function');
    }

    if (timeout && typeof timeout !== 'number') {
        throw new Error('timeout option must be a number');
    }

    if (maxMemory) {
        if (typeof maxMemory !== 'number') {
            throw new Error('maxMemory option must be a number');
        }

        if (options.maxMemory <= MIN_MEMORY) {
            throw new Error('maxMemory option must be greater than 0');
        }
    }



    code = typeof code === 'function' ? code.toString() : code;

    if (isFunction) {
        code = `
            return await (${code})()
        `;
    }

    code = JSON.stringify(code);

    const __callback = async (msg) => {
        const arg = JSON.parse(msg);
        try {
            const result = await call(...arg.msg);
            return {
                data: result,
            };
        } catch (err) {
            return {
                error: {
                    message: err.message,
                    stack: err.stack,
                    name: err.name
                }
            }
        }
    }

    const codeStr = `
       globalThis.__error = null;
       globalThis.__result = null;
       globalThis.__stdout = [];

       globalThis.console = {
            log: (...args) => {
                globalThis.__stdout.push(args.join('\\n'));
            }
       };

       globalThis.call = async (...args) => {
            const ret = await __callParent(JSON.stringify({msg: args}));
            if (ret.error) {
               globalThis.__error = ret.error;
               return null;
            } else {
                return ret.data;
            }
       }

       const AsyncFunction = async function () {}.constructor;
       const dynamicAsyncFn = new AsyncFunction(
            ${code}
        );

        try {
            globalThis.__result = await dynamicAsyncFn()
        } catch (err) {
            err.stack = err.stack ?? '';
            globalThis.__error = {
                message: err.message,
                stack: err.stack,
                name: err.name
            }
        }
    `;

    const result = await op.run(codeStr,
        __callback,
        {
            timeout,
            maxMemory,
        }
    );

    return result;
}

export default {
    run,
}
