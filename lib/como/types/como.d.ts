declare namespace Como {
    type ICookie = {
        Name: string;
        Value: string;
        Path: string;
        Domain: string;
        Expires: string;
        RawExpires: string;
        MaxAge: number;
        Secure: boolean;
        HttpOnly: boolean;
        SameSite: number;
        Raw: string;
        Unparsed: any;
    };

    export type HTTPRequest = {
        id: number;
        method: string;
        body: () => string;
        buffer: () => ArrayBuffer;
        cookie: (key: string) => string | undefined;
        cookies: () => ICookie[];
        on: <k extends 'disconnect' | 'data'>(event: k) => k extends 'disconnect' ? Promise<true> : Promise<string>;
        query: (key: string) => string;
        header: (key: string) => string;
        headers: () => Record<string, string>;
        form: (maxSize?: number) => Promise<{
            fromValue: (name: string) => Promise<ArrayBuffer>;
            fromFile: (name: string) => Promise<{
                size: number;
                name: string;
                mime: string;
                data: ArrayBuffer;
            }>;
        }>;
        host: string;
        path: string;
        uri: string;
        ipInfo: () => Promise<{
            country: string;
            city: string;
            region: string;
        }>;
        file: (name: string) => Promise<{
            size: number;
            name: string;
            mime: string;
            data: ArrayBuffer;
        }>;
    };

    export type HTTPResponse = {
        status: (status: number) => void;
        header: (key: string, value: string) => void;
        body: (a: string | ArrayBuffer) => void;
        cookie: (key: string, val: string, options?: { maxAge?: number; path?: string; secure?: boolean }) => void;
        write: (a: string | ArrayBuffer) => void;
        stream: (a: string | ArrayBuffer) => void;
        flush: () => void;
        redirect: (utl: string, code?: number) => void;
        end: () => void;
        serve: any;
    };

    export function http(address: string): AsyncIterableIterator<{
        req: HTTPRequest;
        res: HTTPResponse;
    }>;

    export function Reflect(arg: any): any;

    export const path: {
        resolve: (...args: string[]) => string;
        join: (...args: string[]) => string;
        basename: (path: string) => string;
        dirname: (path: string) => string;
        walk: (
            path: string,
            callback: (path: string, info: { isDir: boolean; name: string }) => Promise<boolean | void> | void | boolean
        ) => void | Promise<void>;
        walkFS: (
            path: string,
            callback: (path: string, info: { isDir: boolean; name: string }) => Promise<boolean | void> | void | boolean
        ) => void | Promise<void>;
    };

    export interface WorkerOptions {
        /** `script` is source code instead of a file path */
        isCode?: boolean;
        /** Name (and import base) of an inline script, usually the caller file */
        filename?: string;
    }

    export interface WorkerHandle {
        /** Sends a message to the worker's `onmessage`. Functions cannot be sent. */
        postMessage: (message: unknown) => void;
        /** Stops the worker. Safe to call more than once. */
        terminate: () => void;
    }

    /**
     * Starts a worker on its own thread. The worker script talks back with the global
     * `postMessage` and receives messages with the global `onmessage`. It exits when
     * it has no `onmessage` handler and nothing is pending, or when terminated.
     */
    export function worker(
        script: string,
        onMessage: (message: any) => void,
        options?: WorkerOptions
    ): WorkerHandle;

    /**
     * Runs `cb` in a pool of workers. `cb` is serialized, so it cannot use
     * variables from its surrounding scope.
     */
    export function createWorker<T, R>(
        cb: (arg: T) => Promise<R> | R,
        options?: { pool?: number }
    ): {
        exec: <K = R>(arg: T) => Promise<K>;
        terminate: () => void;
    };

    /** Runs `cb` once in a new worker and resolves with its result. */
    export function asyncWorker<R>(cb: (arg?: unknown) => Promise<R> | R): Promise<R>;

    /**
     * Globals inside a worker script (`globalThis as Como.WorkerScope`). Declared as an
     * interface because `postMessage` and `onmessage` already exist in the DOM lib types.
     */
    export interface WorkerScope {
        /** Sends a message to the `onMessage` callback of `worker` */
        postMessage: (message: unknown) => void;
        /** Receives messages sent with `WorkerHandle.postMessage` */
        onmessage: ((message: any) => void) | null;
    }

    export const process: {
        suspense(fn: (done: Function) => void): void;
        registerAlias(alias: string, location: string): void;
    };
}
