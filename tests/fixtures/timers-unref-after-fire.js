// Unref'd one-shot fires and self-clears; a ref'd timer ends the process.
setTimeout(() => {}, 10).unref();
setTimeout(() => {}, 40);