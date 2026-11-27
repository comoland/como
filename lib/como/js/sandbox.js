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

       const __userSourceLines = ${userSourceLines};
       const __LINE_ADJUST = 2;

       function __formatSandboxError(message, name, stackStr) {
            let line = null;
            let column = null;
            const frames = String(stackStr ?? '').split('\\n');
            const stack = frames.map(frame => {
                const isUser = frame.includes('<input>');
                const close = frame.endsWith(')') ? ')' : '';
                const body = close ? frame.slice(0, -1) : frame;
                const lastColon = body.lastIndexOf(':');
                if (lastColon < 0) return frame;
                const col = body.slice(lastColon + 1);
                const before = body.slice(0, lastColon);
                const prevColon = before.lastIndexOf(':');
                if (prevColon < 0) return frame;
                const rawLine = Number(before.slice(prevColon + 1));
                const colNo = Number(col);
                const lineNo = rawLine - __LINE_ADJUST;
                if (isUser && line === null && !Number.isNaN(lineNo) && !Number.isNaN(colNo)) {
                    line = lineNo;
                    column = colNo;
                }
                if (!isUser) return frame;
                return before.slice(0, prevColon + 1) + String(lineNo) + ':' + col + close;
            }).join('\\n');

            if (line === null) {
                for (const frame of frames) {
                    if (frame.includes('<sandbox>')) continue;
                    const close = frame.endsWith(')') ? ')' : '';
                    const body = close ? frame.slice(0, -1) : frame;
                    const lastColon = body.lastIndexOf(':');
                    if (lastColon < 0) continue;
                    const col = body.slice(lastColon + 1);
                    const before = body.slice(0, lastColon);
                    const prevColon = before.lastIndexOf(':');
                    if (prevColon < 0) continue;
                    const lineNo = Number(before.slice(prevColon + 1)) - __LINE_ADJUST;
                    const colNo = Number(col);
                    if (!Number.isNaN(lineNo) && !Number.isNaN(colNo)) {
                        line = lineNo;
                        column = colNo;
                        break;
                    }
                }
            }

            const codeLine = line !== null ? (__userSourceLines[line - 1] ?? null) : null;
            return {
                message,
                name,
                stack,
                line,
                column,
                code: codeLine
            };
       }

       globalThis.call = async (...args) => {
            const callSite = new Error();
            const ret = await __callParent(JSON.stringify({msg: args}));
            if (ret.error) {
                const err = new Error(ret.error.message);
                err.name = ret.error.name ?? 'Error';
                err.stack = callSite.stack;
                throw err;
            }
            return ret.data;
       }

       const AsyncFunction = async function () {}.constructor;

        ${injectSandboxCode}

        try {
            const dynamicAsyncFn = new AsyncFunction(
                ${code}
            );
            globalThis.__result = await dynamicAsyncFn();
        } catch (err) {
            globalThis.__error = __formatSandboxError(err.message, err.name, err.stack);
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
