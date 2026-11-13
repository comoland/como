import * as op from 'como:sandbox.go';

const MIN_MEMORY = 5 * 1024 * 1024; // 5MB
export async function run(code, options = {}) {
    let { call, timeout = 10 * 1000, maxMemory = 10 * 1024 * 1024, injectSandboxCode = ''} = options;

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

    const userSourceLines = JSON.stringify(code.split('\n'));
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
       globalThis.__stdout = '';

       function log(...args) {
            const parts = args.map(a => {
                if (typeof a === 'string') return a;
                try {
                    return JSON.stringify(a);
                } catch {
                    return String(a);
                }
            });

            return parts.join(' ') + '\\n';
        }

       globalThis.console = {
            log: (...args) => {
                const line = log(...args);
                globalThis.__stdout += line;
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

       const __userSourceLines = ${userSourceLines};

       const AsyncFunction = async function () {}.constructor;
       const dynamicAsyncFn = new AsyncFunction(
            ${code}
        );

        ${injectSandboxCode}

        try {
            globalThis.__result = await dynamicAsyncFn();
        } catch (err) {
            let line = null;
            let column = null;
            const stack = String(err.stack ?? '').split('\\n').map(frame => {
                const close = frame.endsWith(')') ? ')' : '';
                const body = close ? frame.slice(0, -1) : frame;
                const lastColon = body.lastIndexOf(':');
                if (lastColon < 0) return frame;
                const col = body.slice(lastColon + 1);
                const before = body.slice(0, lastColon);
                const prevColon = before.lastIndexOf(':');
                if (prevColon < 0) return frame;
                const lineNo = Number(before.slice(prevColon + 1)) - 2;
                const colNo = Number(col);
                if (line === null && !Number.isNaN(lineNo) && !Number.isNaN(colNo)) {
                    line = lineNo;
                    column = colNo;
                }
                return before.slice(0, prevColon + 1) + String(lineNo) + ':' + col + close;
            }).join('\\n');

            const codeLine = line !== null ? (__userSourceLines[line - 1] ?? null) : null;
            globalThis.__error = {
                message: err.message,
                stack,
                name: err.name,
                line,
                column,
                code: codeLine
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
