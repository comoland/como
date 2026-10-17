function typeTag(value) {
    return Object.prototype.toString.call(value).slice(8, -1);
}

function isObject(value) {
    return value !== null && typeof value === 'object';
}

function isPlainObject(value) {
    if (!isObject(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

function isNumber(value) {
    return typeof value === 'number' && !Number.isNaN(value);
}

function isRegExp(value) {
    return value instanceof RegExp;
}

function stringify(value, seen = new Set()) {
    if (typeof value === 'string') return `"${value}"`;
    if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`;
    if (typeof value === 'symbol') return value.toString();
    if (typeof value === 'bigint') return `${value}n`;
    if (Number.isNaN(value)) return 'NaN';
    if (value === Infinity) return 'Infinity';
    if (value === -Infinity) return '-Infinity';
    if (!isObject(value)) return String(value);

    if (seen.has(value)) return '[Circular]';
    seen.add(value);

    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? 'Date(Invalid)' : `Date(${value.toISOString()})`;
    }
    if (value instanceof RegExp) return value.toString();
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (Array.isArray(value)) {
        return `[${value.map(v => stringify(v, seen)).join(', ')}]`;
    }
    if (value instanceof Set) {
        return `Set(${value.size}) { ${Array.from(value)
            .map(v => stringify(v, seen))
            .join(', ')} }`;
    }
    if (value instanceof Map) {
        return `Map(${value.size}) { ${Array.from(value.entries())
            .map(([k, v]) => `${stringify(k, seen)} => ${stringify(v, seen)}`)
            .join(', ')} }`;
    }

    const entries = Object.keys(value).map(k => `${k}: ${stringify(value[k], seen)}`);
    return `{ ${entries.join(', ')} }`;
}

function formatPath(path) {
    if (!path || path.length === 0) return 'value';
    return path
        .map((part, idx) => (typeof part === 'number' ? `[${part}]` : idx === 0 ? String(part) : `.${String(part)}`))
        .join('');
}

function deepEqualLoose(actual, expected, strict, path = []) {
    if (Object.is(actual, expected)) return null;

    if (
        !strict &&
        actual == expected &&
        (actual == null || expected == null || !isObject(actual) || !isObject(expected))
    ) {
        return null;
    }

    if (!isObject(actual) || !isObject(expected)) {
        return {
            path,
            reason: `Expected ${formatPath(path)} to ${strict ? 'strictly equal' : 'equal'} ${stringify(
                expected
            )}, received ${stringify(actual)}`
        };
    }

    if (typeTag(actual) !== typeTag(expected)) {
        return {
            path,
            reason: `Type mismatch at ${formatPath(path)}: ${typeTag(actual)} !== ${typeTag(expected)}`
        };
    }

    if (actual instanceof Date && expected instanceof Date) {
        if (actual.getTime() !== expected.getTime()) {
            return {
                path,
                reason: `Expected ${formatPath(path)} to equal ${stringify(expected)}, received ${stringify(actual)}`
            };
        }
        return null;
    }

    if (actual instanceof RegExp && expected instanceof RegExp) {
        if (actual.source !== expected.source || actual.flags !== expected.flags) {
            return {
                path,
                reason: `Expected ${formatPath(path)} to equal ${stringify(expected)}, received ${stringify(actual)}`
            };
        }
        return null;
    }

    if (Array.isArray(actual) && Array.isArray(expected)) {
        if (actual.length !== expected.length) {
            return {
                path,
                reason: `Expected ${formatPath(path)} length ${expected.length}, received ${actual.length}`
            };
        }

        for (let i = 0; i < actual.length; i++) {
            const mismatch = deepEqualLoose(actual[i], expected[i], strict, [...path, i]);
            if (mismatch) return mismatch;
        }
        return null;
    }

    const actualProto = Object.getPrototypeOf(actual);
    const expectedProto = Object.getPrototypeOf(expected);
    if (strict && actualProto !== expectedProto) {
        return {
            path,
            reason: `Prototype mismatch at ${formatPath(path)}`
        };
    }

    const actualKeys = Object.keys(actual);
    const expectedKeys = Object.keys(expected);

    if (strict && actualKeys.length !== expectedKeys.length) {
        return {
            path,
            reason: `Key length mismatch at ${formatPath(path)}: ${actualKeys.length} !== ${expectedKeys.length}`
        };
    }

    for (const key of expectedKeys) {
        if (!(key in actual)) {
            return {
                path: [...path, key],
                reason: `Missing key "${key}" at ${formatPath(path)}`
            };
        }

        const mismatch = deepEqualLoose(actual[key], expected[key], strict, [...path, key]);
        if (mismatch) return mismatch;
    }

    if (strict) {
        for (const key of actualKeys) {
            if (!(key in expected)) {
                return {
                    path: [...path, key],
                    reason: `Unexpected key "${key}" at ${formatPath(path)}`
                };
            }
        }
    }

    return null;
}

function isSubsetMatch(actual, expected, path = []) {
    if (Object.is(actual, expected)) return null;

    if (!isObject(actual) || !isObject(expected)) {
        return {
            path,
            reason: `Expected ${formatPath(path)} to match ${stringify(expected)}, received ${stringify(actual)}`
        };
    }

    if (Array.isArray(expected)) {
        if (!Array.isArray(actual)) {
            return { path, reason: `Expected ${formatPath(path)} to be an array` };
        }
        if (actual.length < expected.length) {
            return {
                path,
                reason: `Expected ${formatPath(path)} to have length >= ${expected.length}, received ${actual.length}`
            };
        }
        for (let i = 0; i < expected.length; i++) {
            const mismatch = isSubsetMatch(actual[i], expected[i], [...path, i]);
            if (mismatch) return mismatch;
        }
        return null;
    }

    for (const key of Object.keys(expected)) {
        if (!(key in actual)) {
            return { path: [...path, key], reason: `Missing key "${key}" at ${formatPath(path)}` };
        }
        const mismatch = isSubsetMatch(actual[key], expected[key], [...path, key]);
        if (mismatch) return mismatch;
    }
    return null;
}

function parsePath(path) {
    if (Array.isArray(path)) return path;
    if (typeof path !== 'string') return [path];
    if (path === '') return [''];

    return path
        .replace(/\[(\d+)\]/g, '.$1')
        .split('.')
        .filter(Boolean)
        .map(part => {
            const num = Number(part);
            return Number.isInteger(num) && String(num) === part ? num : part;
        });
}

function getByPath(source, path) {
    const segments = parsePath(path);
    let current = source;
    for (const segment of segments) {
        if (current == null || !(segment in Object(current))) {
            return { has: false, value: undefined };
        }
        current = current[segment];
    }
    return { has: true, value: current };
}

export class ExpectationError extends Error {
    constructor({ matcher, actual, expected, message, details }) {
        super(message);
        this.name = 'ExpectationError';
        this.matcher = matcher;
        this.actual = actual;
        this.expected = expected;
        this.details = details;
    }
}

const matcherFactories = {
    toBe(actual, expected) {
        const pass = Object.is(actual, expected);
        return {
            pass,
            message: `Expected ${stringify(actual)} to be ${stringify(expected)}`,
            details: pass ? undefined : 'Uses Object.is semantics'
        };
    },
    toEqual(actual, expected) {
        const mismatch = deepEqualLoose(actual, expected, false);
        return {
            pass: !mismatch,
            message: mismatch ? mismatch.reason : `Expected ${stringify(actual)} to equal ${stringify(expected)}`,
            details: mismatch ? `Mismatch path: ${formatPath(mismatch.path)}` : undefined
        };
    },
    toStrictEqual(actual, expected) {
        const mismatch = deepEqualLoose(actual, expected, true);
        return {
            pass: !mismatch,
            message: mismatch
                ? mismatch.reason
                : `Expected ${stringify(actual)} to strictly equal ${stringify(expected)}`,
            details: mismatch ? `Mismatch path: ${formatPath(mismatch.path)}` : undefined
        };
    },
    toBeNull(actual) {
        return { pass: actual === null, message: `Expected ${stringify(actual)} to be null` };
    },
    toBeUndefined(actual) {
        return { pass: actual === undefined, message: `Expected ${stringify(actual)} to be undefined` };
    },
    toBeDefined(actual) {
        return { pass: actual !== undefined, message: `Expected value to be defined` };
    },
    toBeTruthy(actual) {
        return { pass: !!actual, message: `Expected ${stringify(actual)} to be truthy` };
    },
    toBeFalsy(actual) {
        return { pass: !actual, message: `Expected ${stringify(actual)} to be falsy` };
    },
    toBeGreaterThan(actual, expected) {
        const pass = isNumber(actual) && isNumber(expected) && actual > expected;
        return { pass, message: `Expected ${stringify(actual)} to be greater than ${stringify(expected)}` };
    },
    toBeGreaterThanOrEqual(actual, expected) {
        const pass = isNumber(actual) && isNumber(expected) && actual >= expected;
        return { pass, message: `Expected ${stringify(actual)} to be greater than or equal to ${stringify(expected)}` };
    },
    toBeLessThan(actual, expected) {
        const pass = isNumber(actual) && isNumber(expected) && actual < expected;
        return { pass, message: `Expected ${stringify(actual)} to be less than ${stringify(expected)}` };
    },
    toBeLessThanOrEqual(actual, expected) {
        const pass = isNumber(actual) && isNumber(expected) && actual <= expected;
        return { pass, message: `Expected ${stringify(actual)} to be less than or equal to ${stringify(expected)}` };
    },
    toBeCloseTo(actual, expected, precision = 2) {
        if (!isNumber(actual) || !isNumber(expected)) {
            return {
                pass: false,
                message: `Expected both values to be numbers, received ${typeTag(actual)} and ${typeTag(expected)}`
            };
        }
        const threshold = Math.pow(10, -precision) / 2;
        const pass = Math.abs(expected - actual) < threshold;
        return {
            pass,
            message: `Expected ${stringify(actual)} to be close to ${stringify(expected)} with ${precision} digits`
        };
    },
    toContain(actual, expected) {
        if (typeof actual === 'string') {
            const pass = String(actual).includes(String(expected));
            return { pass, message: `Expected ${stringify(actual)} to contain ${stringify(expected)}` };
        }

        if (Array.isArray(actual)) {
            const pass = actual.some(item => Object.is(item, expected));
            return { pass, message: `Expected array to contain ${stringify(expected)}` };
        }

        return { pass: false, message: `Expected ${stringify(actual)} to be a string or array` };
    },
    toContainEqual(actual, expected) {
        if (!Array.isArray(actual)) {
            return { pass: false, message: `Expected ${stringify(actual)} to be an array` };
        }
        const pass = actual.some(item => !deepEqualLoose(item, expected, false));
        return { pass, message: `Expected array to contain an item equal to ${stringify(expected)}` };
    },
    toHaveLength(actual, expected) {
        const hasLength = actual != null && typeof actual.length === 'number';
        const pass = hasLength && actual.length === expected;
        return {
            pass,
            message: hasLength
                ? `Expected length ${expected}, received ${actual.length}`
                : `Expected ${stringify(actual)} to have a numeric length property`
        };
    },
    toMatch(actual, expected) {
        if (typeof actual !== 'string') {
            return { pass: false, message: `Expected ${stringify(actual)} to be a string` };
        }
        if (typeof expected === 'string') {
            return {
                pass: actual.includes(expected),
                message: `Expected ${stringify(actual)} to include ${stringify(expected)}`
            };
        }
        if (isRegExp(expected)) {
            return {
                pass: expected.test(actual),
                message: `Expected ${stringify(actual)} to match ${expected.toString()}`
            };
        }
        return { pass: false, message: `Expected matcher to be string or RegExp` };
    },
    toMatchObject(actual, expected) {
        if (!isObject(actual) || !isObject(expected)) {
            return { pass: false, message: `Expected both values to be objects` };
        }
        const mismatch = isSubsetMatch(actual, expected);
        return {
            pass: !mismatch,
            message: mismatch ? mismatch.reason : `Expected object to match subset`,
            details: mismatch ? `Mismatch path: ${formatPath(mismatch.path)}` : undefined
        };
    },
    toHaveProperty(actual, path, value) {
        const result = getByPath(actual, path);
        if (!result.has) {
            return { pass: false, message: `Expected object to have property ${stringify(path)}` };
        }
        if (arguments.length >= 3) {
            const mismatch = deepEqualLoose(result.value, value, false);
            return {
                pass: !mismatch,
                message: mismatch
                    ? `Property ${stringify(path)} expected ${stringify(value)}, received ${stringify(result.value)}`
                    : `Expected property ${stringify(path)} to equal ${stringify(value)}`
            };
        }
        return { pass: true, message: `Expected object to have property ${stringify(path)}` };
    },
    toThrow(actual, expected) {
        if (typeof actual !== 'function') {
            return { pass: false, message: `Expected ${stringify(actual)} to be a function` };
        }

        try {
            actual();
            return { pass: false, message: `Expected function to throw` };
        } catch (error) {
            if (expected === undefined) {
                return { pass: true, message: `Expected function to throw` };
            }

            const thrown = error instanceof Error ? error : new Error(String(error));
            if (typeof expected === 'string') {
                return {
                    pass: thrown.message.includes(expected),
                    message: `Expected thrown error message to include ${stringify(expected)}, received ${stringify(
                        thrown.message
                    )}`
                };
            }
            if (isRegExp(expected)) {
                return {
                    pass: expected.test(thrown.message),
                    message: `Expected thrown error message to match ${expected.toString()}, received ${stringify(
                        thrown.message
                    )}`
                };
            }
            if (typeof expected === 'function') {
                if (expected.prototype && expected.prototype instanceof Error) {
                    return {
                        pass: thrown instanceof expected,
                        message: `Expected thrown error to be instance of ${expected.name || 'provided error class'}`
                    };
                }
                return {
                    pass: !!expected(thrown),
                    message: `Expected thrown error to satisfy predicate`
                };
            }

            return { pass: false, message: `Unsupported toThrow expectation ${stringify(expected)}` };
        }
    },
    toBeInstanceOf(actual, expected) {
        if (typeof expected !== 'function') {
            return { pass: false, message: `Expected constructor must be a function` };
        }
        return {
            pass: actual instanceof expected,
            message: `Expected ${stringify(actual)} to be instance of ${expected.name || 'provided constructor'}`
        };
    },
    toHaveBeenCalled(actual) {
        const calls = getMockCalls(actual);
        if (!calls) return notAMock(actual, 'toHaveBeenCalled');
        return {
            pass: calls.length > 0,
            message: `Expected mock function ${mockName(actual)} to have been called`
        };
    },
    toHaveBeenCalledTimes(actual, expected) {
        const calls = getMockCalls(actual);
        if (!calls) return notAMock(actual, 'toHaveBeenCalledTimes');
        return {
            pass: calls.length === expected,
            message: `Expected mock function ${mockName(actual)} to have been called ${expected} time(s), but it was called ${calls.length} time(s)`
        };
    },
    toHaveBeenCalledWith(actual, ...expectedArgs) {
        const calls = getMockCalls(actual);
        if (!calls) return notAMock(actual, 'toHaveBeenCalledWith');
        const pass = calls.some(call => !deepEqualLoose(call, expectedArgs, false));
        return {
            pass,
            message: `Expected mock function ${mockName(actual)} to have been called with ${stringify(
                expectedArgs
            )}\nCalls: ${calls.length ? calls.map(call => stringify(call)).join(', ') : '(none)'}`
        };
    }
};

function getMockCalls(value) {
    if (typeof value !== 'function' || !value.mock || !Array.isArray(value.mock.calls)) {
        return null;
    }
    return value.mock.calls;
}

function mockName(value) {
    return typeof value.getMockName === 'function' ? value.getMockName() : value.name || 'mockFn';
}

function notAMock(actual, matcher) {
    return {
        pass: false,
        message: `Expected ${stringify(actual)} to be a mock function (received a ${typeTag(actual)}) in ${matcher}`
    };
}

function assertMatcher({ matcher, received, expectedArgs, isNot }) {
    const matcherFn = matcherFactories[matcher];
    const result = matcherFn(received, ...expectedArgs);
    const pass = isNot ? !result.pass : result.pass;

    if (!pass) {
        const notLabel = isNot ? 'not ' : '';
        throw new ExpectationError({
            matcher,
            actual: received,
            expected: expectedArgs.length <= 1 ? expectedArgs[0] : expectedArgs,
            message: `Expected ${stringify(received)} ${notLabel}${matcher}${
                expectedArgs.length ? `(${expectedArgs.map(arg => stringify(arg)).join(', ')})` : '()'
            }\n${result.message}`,
            details: result.details
        });
    }
}

function buildExpectation(received, isNot = false) {
    const expectation = {};

    for (const matcher of Object.keys(matcherFactories)) {
        expectation[matcher] = (...expectedArgs) => {
            assertMatcher({
                matcher,
                received,
                expectedArgs,
                isNot
            });
        };
    }

    Object.defineProperty(expectation, 'not', {
        enumerable: true,
        configurable: false,
        get() {
            return buildExpectation(received, !isNot);
        }
    });

    return expectation;
}

export default function expect(received) {
    return buildExpectation(received);
}
