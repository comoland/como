import { describe, test, assert, sleep } from 'como:test';

describe('lifecycle hooks', async ({ test, beforeAll, beforeEach }) => {
    const events: string[] = [];

    beforeAll(() => events.push('beforeAll'));
    beforeEach(() => events.push('beforeEach'));

    test('beforeAll runs before beforeEach', () => {
        assert.equal(events.join(','), 'beforeAll,beforeEach');
    });
});

describe('afterEach hook', async ({ test, afterEach }) => {
    let first: () => void = () => {};
    const gate = new Promise<void>(resolve => {
        first = resolve;
    });
    let afterCount = 0;

    afterEach(() => {
        afterCount++;
    });

    test('first', () => {
        first();
    });

    test('afterEach runs after the previous test settled', async () => {
        await gate;
        await sleep(50);
        assert.ok(afterCount >= 1, 'afterEach should have run');
    });
});
