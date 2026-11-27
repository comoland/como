import { describe, assert } from 'como:test';
import exec from 'std:exec';

describe('std:exec - Security', async ({ test }) => {
    // Note: Go's exec.Command does NOT invoke a shell.
    // Shell metacharacters (;, |, &&, $(), etc.) are passed as literal
    // arguments and are harmless. These tests verify the actual security
    // controls that exist.

    test('should execute command', async () => {
        const cmd = exec.command('ls', ['-l']);
        assert.ok(
            typeof cmd === 'object' && typeof cmd.run === 'function',
            'ls should return methods object. Got: ' + JSON.stringify(cmd)
        );

        await cmd.run();
    });

    test('invalid command should reject', async () => {
        await exec
            .command('lsxxx', ['-l'])
            .start()
            .catch((err: any) => {
                throw err;
            })
            .then(() => {
                assert.ok(false, 'should reject but resolved');
            })
            .catch((err: any) => {
                assert.ok(
                    err.message?.includes('exec: "lsxxx": executable file not found in $PATH'),
                    'should reject with correct message'
                );
            });
    });

    test('start should return output', async () => {
        const str = 'helloشﻻطيف'.repeat(1000);
        const output = await exec
            .command('echo', ['-n', str])
            .start()
            .catch((err: any) => {
                throw err;
            });

        assert.equal(output.toString('utf-8'), str, 'should return output');
    });

    test('should reject empty command', async () => {
        assert.throws(
            () => {
                exec.command('', []);
            },
            (err: any) => {
                return err.message?.includes('must not be empty');
            }
        );
    });

    test('should validate environment variable names', async () => {
        const cmd = exec.command('ls', []);

        assert.throws(
            () => {
                cmd.env(['INVALID-NAME=value', 'PATH=/usr/bin']);
            },
            (err: any) => {
                return err.message?.includes('Invalid environment variable name');
            }
        );
    });

    test('should allow valid environment variable names', async () => {
        const cmd = exec.command('echo', ['hello']);
        const result = cmd.env(['MY_VAR=value', 'PATH=/usr/bin', '_TEST=ok']);
        assert.ok(
            typeof result === 'object' && typeof result.run === 'function',
            'Valid env names should be accepted. Got: ' + JSON.stringify(result)
        );
    });

    test('an allowlisted name does not match a path with that basename', async () => {
        exec.configure(['ls']);
        try {
            await assert.throws(
                () => {
                    exec.command('/tmp/evil/ls', []);
                },
                (err: any) => err.message?.includes('not allowed')
            );
            const cmd = exec.command('ls', []);
            assert.equal(typeof cmd.run, 'function');
        } finally {
            exec.configure([]);
        }
    });

    test('env entries need a name before =', async () => {
        const cmd = exec.command('ls', []);
        await assert.throws(
            () => {
                cmd.env(['=x']);
            },
            (err: any) => err.message?.includes('TypeError')
        );
    });

    test('should execute safe command', async () => {
        const cmd = exec.command('echo', ['security', 'test']);
        assert.ok(
            typeof cmd === 'object' && typeof cmd.run === 'function',
            'echo should return methods object. Got: ' + JSON.stringify(cmd)
        );
        await cmd.run();
    });
});
