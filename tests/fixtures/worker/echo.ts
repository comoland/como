globalThis.onmessage = arg => {
    postMessage({ foo: arg });
};
