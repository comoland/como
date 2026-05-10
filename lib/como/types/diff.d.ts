// diff.d.ts

declare module 'como:diff' {
    export type DiffPath = Array<string | number>;

    export type DiffType = 'ADD' | 'REMOVE' | 'CHANGE';

    export interface BaseChange {
        type: DiffType;
        path: DiffPath;
    }

    export interface AddChange extends BaseChange {
        type: 'ADD';
        value: unknown;
    }

    export interface RemoveChange extends BaseChange {
        type: 'REMOVE';
        value: unknown;
    }

    export interface ChangeChange extends BaseChange {
        type: 'CHANGE';
        before: unknown;
        after: unknown;
    }

    export type DiffChange = AddChange | RemoveChange | ChangeChange;

    /**
     * Deep diff between two values
     */
    export function diff(a: unknown, b: unknown, path?: DiffPath): DiffChange[];

    /**
     * Mask function used when masking values
     */
    export type MaskFn = (value: unknown) => string;

    /**
     * Options for pretty diff output
     */
    export interface PrettyDiffOptions {
        /**
         * Enable ANSI colors
         * @default true
         */
        colors?: boolean;

        /**
         * Compact (single-line) vs verbose (multi-line)
         * @default true
         */
        compact?: boolean;

        /**
         * Ignore fields by key name (last path segment)
         */
        ignore?: Array<string | number>;

        /**
         * Mask values (useful for sensitive data)
         * @default false
         */
        mask?: boolean;

        /**
         * Custom masking function
         */
        maskFn?: MaskFn;

        /**
         * Group output by top-level key
         * @default false
         */
        group?: boolean;
    }

    /**
     * Returns formatted diff lines (does NOT print)
     */
    export function prettyDiffLines(changes: DiffChange[], options?: PrettyDiffOptions): string[];

    /**
     * ANSI color map
     */
    export const color: {
        reset: string;
        red: string;
        green: string;
        yellow: string;
        gray: string;
        cyan: string;
    };

    /**
     * Apply color if enabled
     */
    export function paint(colorCode: string, text: string, useColor?: boolean): string;
}
