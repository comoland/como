const kAborted = Symbol('aborted');
const kReason = Symbol('reason');
const kListeners = Symbol('listeners');
const kOnAbort = Symbol('onabort');

function defaultAbortReason() {
    if (typeof DOMException === 'function') {
        return new DOMException('signal is aborted without reason', 'AbortError');
    }

    const error = new Error('signal is aborted without reason');
    error.name = 'AbortError';
    return error;
}

function abortEvent(signal) {
    return {
        type: 'abort',
        target: signal,
        currentTarget: signal,
        timeStamp: Date.now()
    };
}

function listenerList(signal, type) {
    let listeners = signal[kListeners].get(type);
    if (!listeners) {
        listeners = [];
        signal[kListeners].set(type, listeners);
    }
    return listeners;
}

function callListener(listener, signal, event) {
    try {
        listener.call(signal, event);
    } catch (error) {
        queueMicrotask(() => {
            throw error;
        });
    }
}

class AbortSignal {
    constructor() {
        this[kAborted] = false;
        this[kReason] = undefined;
        this[kListeners] = new Map();
        this[kOnAbort] = null;
    }

    get aborted() {
        return this[kAborted];
    }

    get reason() {
        return this[kReason];
    }

    get onabort() {
        return this[kOnAbort];
    }

    set onabort(handler) {
        if (typeof handler !== 'function' && handler !== null) {
            throw new TypeError('onabort must be a function or null');
        }
        this[kOnAbort] = handler;
    }

    addEventListener(type, listener, options = {}) {
        if (!listener) return;
        if (typeof listener !== 'function') {
            throw new TypeError('listener must be a function');
        }

        const once = typeof options === 'object' && options !== null && Boolean(options.once);
        const listeners = listenerList(this, type);
        if (listeners.some(entry => entry.listener === listener)) return;

        const entry = { listener, once };
        listeners.push(entry);

        const optionSignal = typeof options === 'object' && options !== null ? options.signal : null;
        if (optionSignal) {
            if (optionSignal.aborted) {
                listeners.splice(listeners.indexOf(entry), 1);
                return;
            }
            optionSignal.addEventListener(
                'abort',
                () => {
                    this.removeEventListener(type, listener);
                },
                { once: true }
            );
        }
    }

    removeEventListener(type, listener) {
        const listeners = this[kListeners].get(type);
        if (!listeners) return;
        const index = listeners.findIndex(entry => entry.listener === listener);
        if (index !== -1) listeners.splice(index, 1);
    }

    dispatchEvent(event) {
        if (!event || typeof event.type !== 'string') {
            throw new TypeError('event must have a type');
        }
        if (event.target === undefined) event.target = this;
        if (event.currentTarget === undefined) event.currentTarget = this;

        if (event.type === 'abort' && typeof this[kOnAbort] === 'function') {
            callListener(this[kOnAbort], this, event);
        }

        const listeners = [...(this[kListeners].get(event.type) ?? [])];
        for (const entry of listeners) {
            if (entry.once) this.removeEventListener(event.type, entry.listener);
            callListener(entry.listener, this, event);
        }
        return true;
    }

    throwIfAborted() {
        if (this[kAborted]) throw this[kReason];
    }

    _abort(reason) {
        if (this[kAborted]) return;
        this[kAborted] = true;
        this[kReason] = reason === undefined ? defaultAbortReason() : reason;
        this.dispatchEvent(abortEvent(this));
    }

    static abort(reason) {
        const signal = new AbortSignal();
        signal._abort(reason);
        return signal;
    }

    static timeout(milliseconds) {
        const signal = new AbortSignal();
        const delay = Number(milliseconds);
        if (!Number.isFinite(delay) || delay < 0) {
            throw new RangeError('milliseconds must be a non-negative number');
        }
        setTimeout(() => {
            const error = typeof DOMException === 'function'
                ? new DOMException('signal timed out', 'TimeoutError')
                : Object.assign(new Error('signal timed out'), { name: 'TimeoutError' });
            signal._abort(error);
        }, delay);
        return signal;
    }

    static any(signals) {
        const controller = new AbortController();
        for (const signal of signals) {
            if (!(signal instanceof AbortSignal)) {
                throw new TypeError('signals must be AbortSignal instances');
            }
            if (signal.aborted) {
                controller.abort(signal.reason);
                return controller.signal;
            }
            signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
        }
        return controller.signal;
    }
}

class AbortController {
    constructor() {
        this._signal = new AbortSignal();
    }

    get signal() {
        return this._signal;
    }

    abort(reason) {
        this._signal._abort(reason);
    }
}

export { AbortController, AbortSignal };
