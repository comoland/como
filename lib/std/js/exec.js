import * as ops from 'std:exec.go'

export function command(command, args) {
    const cmd = ops.command(command, args)

    let stdout = null;
    let stderr = null;

    const start = async () => {
        const buf = []
        cmd.stdout((xx) => {
            buf.push(Buffer.from(xx))
        })

        await cmd.run()
        return Buffer.concat(buf)
    }

    return {
        async start() {
            return start()
        },
        timeout(ms) {
            setTimeout(() => {
                cmd.kill()
            }, ms)
            return this;
        },
        env(values) {
            cmd.env(values)
            return this
        },
        stdout(target) {
            stdout = target
            return this
        },
        stderr(target) {
            stderr = target
            return this
        },
        info() {
            return cmd.info();
        },
        async run() {
            if (stdout) {
                cmd.stdout(stdout)
            }
            if (stderr) {
                cmd.stderr(stderr)
            }

            return cmd.run()
        },
    }
}

export function configure(names) {
    return ops.configure(names);
}

export default {
    command,
    configure,
}
