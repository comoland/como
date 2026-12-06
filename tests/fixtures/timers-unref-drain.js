// Only unref'd timers — the event loop must drain and Free() without crashing.
setInterval(() => {}, 100).unref();