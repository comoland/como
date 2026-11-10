import * as op from 'como:sandbox.go';

export async function run(code, callback) {
    const isFunction = typeof code === 'function';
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
            const result = await callback(...arg.msg);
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
            globalThis.__error = {
                message: err.message,
                stack: err.stack,
                name: err.name
            }
        }
    `;

    const result = await op.run(codeStr,
        __callback
    );

    return result;
}
