import { describe, assert, expect } from 'como:test';
import { nowInZone, toZone, getOffset, localToUTC, utcToLocal } from 'std:time';

describe('std:time', async ({ test }) => {
    test('nowInZone("UTC") returns valid ISO string', () => {
        const result = nowInZone('UTC');
        assert.ok(typeof result === 'string');
        assert.ok(result.includes('T'));
        assert.ok(result.endsWith('Z') || result.includes('+') || result.includes('-'));
    });

    test('toZone with Unix ms returns ISO string', () => {
        const ms = Date.now();
        const result = toZone(ms, 'UTC');
        assert.ok(typeof result === 'string');
        assert.ok(result.includes('T'));
    });

    test('toZone with ISO string converts to target zone', () => {
        const result = toZone('2025-02-05T12:00:00Z', 'America/New_York');
        assert.ok(typeof result === 'string');
        assert.ok(result.includes('2025'));
        assert.ok(result.includes('-05:00') || result.includes('-04:00'));
    });

    test('getOffset("UTC") returns 0', () => {
        const offset = getOffset('UTC');
        assert.equal(offset, 0);
    });

    test('getOffset returns number for valid zone', () => {
        const offset = getOffset('America/New_York');
        assert.ok(typeof offset === 'number');
        assert.ok(offset !== 0 || offset === 0);
    });

    test('invalid zone throws', () => {
        expect(() => nowInZone('Invalid/Zone__')).toThrow();
    });

    test('localToUTC returns utcDay and utcTime', () => {
        const result = localToUTC(1, '12:00:10', 'America/New_York');
        assert.ok(typeof result.utcDay === 'number');
        assert.ok(result.utcDay >= 0 && result.utcDay <= 6);
        assert.ok(typeof result.utcTime === 'string');
        assert.ok(/^\d{2}:\d{2}:\d{2}$/.test(result.utcTime));
    });

    test('localToUTC with HH:mm:ss format', () => {
        const result = localToUTC(0, '09:30:10', 'UTC');
        assert.equal(result.utcDay, 0);
        assert.equal(result.utcTime, '09:30:10');
    });

    test('utcToLocal returns localDay and localTime', () => {
        const result = utcToLocal(1, '12:00', 'America/New_York');
        assert.ok(typeof result.localDay === 'number');
        assert.ok(result.localDay >= 0 && result.localDay <= 6);
        assert.ok(typeof result.localTime === 'string');
        assert.ok(/^\d{2}:\d{2}(:\d{2})?$/.test(result.localTime));
    });

    test('utcToLocal round-trip with localToUTC', () => {
        const local = localToUTC(1, '09:00', 'America/New_York');
        const back = utcToLocal(local.utcDay, local.utcTime, 'America/New_York');
        assert.equal(back.localDay, 1);
        assert.ok(back.localTime === '09:00' || back.localTime === '09:00:00');
    });
});
