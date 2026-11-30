import { describe, assert } from 'como:test';

type WptCase = {
    input: string;
    base: string | null;
    failure?: boolean;
    href?: string;
    origin?: string;
    protocol?: string;
    username?: string;
    password?: string;
    host?: string;
    hostname?: string;
    port?: string;
    pathname?: string;
    search?: string;
    hash?: string;
};

const cases: WptCase[] = JSON.parse(Como.readFileSync('tests/fixtures/wpt-url/urltestdata.json'));

const fields = [
    'href',
    'origin',
    'protocol',
    'username',
    'password',
    'host',
    'hostname',
    'port',
    'pathname',
    'search',
    'hash'
] as const;

function parseCase(c: WptCase): URL | null {
    try {
        return c.base === null ? new URL(c.input) : new URL(c.input, c.base);
    } catch {
        return null;
    }
}

describe('WHATWG URL parsing', async ({ test }) => {
    test('matches the WPT urltestdata cases', () => {
        const failures: string[] = [];
        let checked = 0;

        for (let i = 0; i < cases.length; i++) {
            const c = cases[i];
            if (typeof c !== 'object' || c === null) {
                continue;
            }

            const url = parseCase(c);
            const label = `#${i} input=${JSON.stringify(c.input)} base=${JSON.stringify(c.base)}`;

            if (c.failure) {
                if (url !== null) {
                    failures.push(`${label}: expected failure, got ${JSON.stringify(url.href)}`);
                }
                continue;
            }

            if (url === null) {
                failures.push(`${label}: expected success, got failure`);
                continue;
            }

            for (const field of fields) {
                if (c[field] === undefined) {
                    continue;
                }
                const actual = (url as any)[field];
                if (actual !== c[field]) {
                    failures.push(`${label}: ${field} expected ${JSON.stringify(c[field])}, got ${JSON.stringify(actual)}`);
                }
            }
            checked++;
        }

        if (failures.length > 0) {
            const shown = failures.slice(0, 200).join('\n');
            const more = failures.length > 200 ? `\n... and ${failures.length - 200} more` : '';
            throw new Error(`${failures.length} WPT URL case failures (${checked} expected-success cases checked):\n${shown}${more}`);
        }

        assert.ok(checked > 0, 'the WPT fixture should contain parsing cases');
    });
});
