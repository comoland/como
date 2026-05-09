declare module 'como:expect' {
    export type PropertyPath = string | Array<string | number>;

    export type ErrorClass = new (...args: any[]) => Error;
    export type ErrorPredicate = (err: unknown) => boolean;
    export type ThrowExpectation = string | RegExp | ErrorClass | ErrorPredicate;

    export interface ExpectationMeta {
        matcher: string;
        actual: unknown;
        expected: unknown;
        details?: string;
    }

    export class ExpectationError extends Error implements ExpectationMeta {
        matcher: string;
        actual: unknown;
        expected: unknown;
        details?: string;
        constructor(options: {
            matcher: string;
            actual: unknown;
            expected: unknown;
            message: string;
            details?: string;
        });
    }

    export interface Matchers<T> {
        toBe(expected: unknown): void;
        toEqual(expected: unknown): void;
        toStrictEqual(expected: unknown): void;

        toBeNull(): void;
        toBeUndefined(): void;
        toBeDefined(): void;
        toBeTruthy(): void;
        toBeFalsy(): void;

        toBeGreaterThan(expected: number): void;
        toBeGreaterThanOrEqual(expected: number): void;
        toBeLessThan(expected: number): void;
        toBeLessThanOrEqual(expected: number): void;
        toBeCloseTo(expected: number, precision?: number): void;

        toContain(expected: unknown): void;
        toContainEqual(expected: unknown): void;
        toHaveLength(expected: number): void;

        toMatch(expected: string | RegExp): void;
        toMatchObject(expected: Partial<T> | Record<string, unknown>): void;
        toHaveProperty(path: PropertyPath): void;
        toHaveProperty(path: PropertyPath, value: unknown): void;

        toThrow(): void;
        toThrow(expected: ThrowExpectation): void;
        toBeInstanceOf(expected: new (...args: any[]) => unknown): void;
    }

    export interface Expectation<T> extends Matchers<T> {
        not: Matchers<T>;
    }

    export default function expect<T = unknown>(received: T): Expectation<T>;
}
