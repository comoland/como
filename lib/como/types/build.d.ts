/**
 * Native esbuild integration (in-process bundling via evanw/esbuild).
 *
 * Module: como:build
 * Runtime: `como/js/build.js` re-exports `build.go`
 *
 * ```ts
 * import * as esbuild from 'como:build';
 * const outputs = await esbuild.build({ entryPoints: ['./app.ts'], bundle: true });
 * ```
 */

declare module 'como:build' {
    /** esbuild loader id (re-exported from Go as integers). */
    export type Loader = number;

    /** esbuild source map mode. */
    export type SourceMap = number;

    /** Output format. */
    export type Format = number;

    /** Compile target. */
    export type Target = number;

    /** Platform hint (browser vs node). */
    export type Platform = number;

    export const loader: {
        readonly ts: Loader;
        readonly tsx: Loader;
        readonly js: Loader;
        readonly base64: Loader;
        readonly file: Loader;
        readonly copy: Loader;
        readonly css: Loader;
        readonly text: Loader;
        readonly json: Loader;
    };

    export const sourceMap: {
        readonly external: SourceMap;
        readonly inline: SourceMap;
        readonly linked: SourceMap;
        readonly none: SourceMap;
    };

    export const format: {
        readonly commonjs: Format;
        readonly default: Format;
        readonly esm: Format;
        readonly iife: Format;
    };

    export const target: {
        readonly ESNext: Target;
        readonly es2015: Target;
        readonly es2016: Target;
        readonly es5: Target;
    };

    export const platform: {
        readonly browser: Platform;
        readonly node: Platform;
    };

    export interface BuildOutputFile {
        /** Virtual output path (e.g. `/stdin.js`, `/bundle.js`). */
        path: string;
        /** Generated JavaScript (and inline source map when requested). */
        content: string;
    }

    export interface StdinOptions {
        /** Source passed to esbuild as stdin entry. */
        contents: string;
        resolveDir?: string;
        sourcefile?: string;
    }

    export interface OnResolveOptions {
        /** Path filter; string is treated as a RegExp source (same as esbuild). */
        filter: string | RegExp;
        namespace?: string;
    }

    export interface OnLoadOptions {
        filter: string | RegExp;
        namespace?: string;
    }

    export interface OnResolveArgs {
        path: string;
        importer: string;
        namespace: string;
        resolveDir: string;
        pluginData?: unknown;
        /** Optional esbuild-style resolve helper exposed by the Go bridge. */
        resolve?: (path: string, options?: { kind?: number; resolveDir?: string }) => string;
    }

    export interface OnResolveResult {
        path: string;
        pluginName?: string;
        namespace?: string;
        external?: boolean;
        pluginData?: unknown;
    }

    export interface OnLoadArgs {
        path: string;
        namespace: string;
        pluginData?: unknown;
        suffix?: string;
    }

    export interface OnLoadResult {
        contents: string;
        /** Lowercase key as used in tests and esbuild docs. */
        loader?: Loader;
        /**
         * Capitalized key accepted by the Go `GetMap` bridge (e.g. `packages/core/build.ts`).
         */
        Loader?: Loader;
        pluginName?: string;
        pluginData?: unknown;
        resolveDir?: string;
    }

    export interface PluginBuild {
        onResolve(
            options: OnResolveOptions,
            callback: (args: OnResolveArgs) => OnResolveResult | void | null
        ): void;
        onLoad(
            options: OnLoadOptions,
            callback: (args: OnLoadArgs) => OnLoadResult | void | null
        ): void;
    }

    export interface Plugin {
        name: string;
        setup: (build: PluginBuild) => void;
    }

    /**
     * Options accepted by `build()`. Field names follow JavaScript callers; the Go side
     * decodes them via mapstructure (case-insensitive for known esbuild fields).
     */
    export interface BuildOptions {
        entryPoints?: string[];
        define?: Record<string, string>;
        external?: string[];
        stdin?: StdinOptions;
        splitting?: boolean;
        minify?: boolean;
        bundle?: boolean;
        target?: Target;
        format?: Format;
        platform?: Platform;
        loader?: Record<string, Loader>;
        /** Preferred spelling; `sourcemap` is accepted by the Go bridge as well. */
        sourceMap?: SourceMap;
        sourcemap?: SourceMap;
        plugins?: Plugin[];
    }

    /**
     * Bundles a module graph starting at `filename` using the runtime's embedded esbuild
     * pipeline (no plugins). Returns the bundle source synchronously.
     */
    export function bundleModule(filename: string): string;

    /**
     * Runs esbuild with the given options. Output is always written to memory (`Write: false`);
     * returned paths are virtual (under `/`).
     *
     * Rejects on esbuild diagnostics, plugin throws, or JS exceptions from plugin callbacks.
     */
    export function build(options: BuildOptions): Promise<BuildOutputFile[]>;
}