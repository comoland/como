import * as op from 'como:sandbox.go';
// export * from 'como:sandbox.go';



// export function run(code, options) {
//     const { callback, max } = options ?? {};


//     return op.run(code,
//         callback
//     );
// }

export async function run(code, callback) {
    const isFunction = typeof code === 'function';
    code = typeof code === 'function' ? code.toString() : code;


    code = JSON.stringify(code);

    const codeStr = `
       globalThis.__error = null;
       globalThis.__result = null;

       const AsyncFunction = async function () {}.constructor;
       const dynamicAsyncFn = new AsyncFunction(
            ${code}
        );

        try {
            globalThis.__result = await dynamicAsyncFn()
        } catch (err) {
            console.log(err.message);
            globalThis.__error = globalThis.__error = err && err.message != null ? String(err.message) : String(err);
        }
    `;

    console.log(codeStr);

    try {
        const result = await op.run(codeStr,
            callback
        );

        return result;
    } catch (err) {
        return {
            ok: false,
            result: null,
            error: err.message,
            stack: err.stack,
        };
    }
}
