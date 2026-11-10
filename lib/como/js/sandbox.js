import * as op from 'como:sandbox.go';
// export * from 'como:sandbox.go';



// export function run(code, options) {
//     const { callback, max } = options ?? {};


//     return op.run(code,
//         callback
//     );
// }

export function run(code, callback) {
    const isFunction = typeof code === 'function';
    code = typeof code === 'function' ? code.toString() : code;


    code = JSON.stringify(code);

    const codeStr = `
       globalThis.__error = null;
       globalThis.__result = null;

       const AsyncFunction = async function () {}.constructor;
       const dynamicAsyncFn = new AsyncFunction(
            void 0,
            ${code}
        );

        try {
            globalThis.__result = await dynamicAsyncFn()
        } catch (error) {
            console.log(error.message);
            globalThis.__error = {
                message: error.message,
                stack: error.stack,
            };
        }
    `;

    console.log(codeStr);

    return op.run(codeStr,
        callback
    );
}
