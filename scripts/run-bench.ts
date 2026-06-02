const { path } = Como;

(async () => {
    const benchPath = path.resolve('./bench');
    let matched = 0;

    await path.walk(benchPath, async (filePath, info) => {
        if (info.isDir) {
            return;
        }

        if (!filePath.endsWith('.bench.ts') && !filePath.endsWith('.stress.ts')) {
            return;
        }

        matched++;
        console.log(`\nRunning ${filePath}\n`);

        try {
            await import(filePath);
        } catch (error: any) {
            console.error(error);
            process.exit(1);
        }
    });

    if (!matched) {
        console.log('No bench files found in ./bench (*.bench.ts, *.stress.ts)');
    }
})();
