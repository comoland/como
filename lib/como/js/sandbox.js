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

    const codeStr = `
       globalThis.__error = null;
       globalThis.__result = null;
        try {
            globalThis.__result = await (${code})()
        } catch (error) {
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
