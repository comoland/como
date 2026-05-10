import color from 'como:colors';

export function diff(a, b, path = []) {
    const changes = [];

    // same reference or equal
    if (a === b) return changes;

    const isObject = v => v && typeof v === 'object';

    // if types differ → replace
    if (!isObject(a) || !isObject(b)) {
        changes.push({
            type: 'CHANGE',
            path,
            before: a,
            after: b
        });
        return changes;
    }

    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);

    for (const key of keys) {
        const newPath = [...path, key];

        if (!(key in a)) {
            changes.push({
                type: 'ADD',
                path: newPath,
                value: b[key]
            });
            continue;
        }

        if (!(key in b)) {
            changes.push({
                type: 'REMOVE',
                path: newPath,
                value: a[key]
            });
            continue;
        }

        changes.push(...diff(a[key], b[key], newPath));
    }

    return changes;
}

const paint = (c, str, useColor) => {
    if (useColor) {
        return c(str) + color.reset('');
    }
    return str;
};

function formatPath(path) {
    return path.join('.');
}

function defaultMask(v) {
    if (typeof v === 'string') return `"***"`;
    return JSON.stringify(v);
}

export function prettyDiffLines(changes, options = {}) {
    const { colors = true, compact = true, ignore = [], mask = false, maskFn = defaultMask, group = false } = options;

    const lines = [];
    const groups = {};

    const shouldIgnore = path => ignore.includes(path[path.length - 1]);

    const formatVal = v => (mask ? maskFn(v) : JSON.stringify(v));

    for (const change of changes) {
        if (shouldIgnore(change.path)) continue;

        const pathStr = formatPath(change.path);
        const topKey = change.path[0] || 'root';

        let line;

        if (change.type === 'ADD') {
            line = [
                paint(color.green, '+', colors),
                paint(color.cyan, pathStr, colors),
                paint(color.gray, '=', colors),
                paint(color.green, formatVal(change.value), colors)
            ].join(' ');
        } else if (change.type === 'REMOVE') {
            line = [
                paint(color.red, '-', colors),
                paint(color.cyan, pathStr, colors),
                paint(color.gray, '=', colors),
                paint(color.red, formatVal(change.value), colors)
            ].join(' ');
        } else if (change.type === 'CHANGE') {
            if (compact) {
                line = [
                    paint(color.yellow, '~', colors),
                    paint(color.cyan, pathStr, colors),
                    paint(color.red, formatVal(change.before), colors),
                    paint(color.gray, '→', colors),
                    paint(color.green, formatVal(change.after), colors)
                ].join(' ');
            } else {
                line = [
                    paint(color.yellow, `~ ${pathStr}`, colors),
                    `  ${paint(color.red, '- ' + formatVal(change.before), colors)}`,
                    `  ${paint(color.green, '+ ' + formatVal(change.after), colors)}`
                ].join('\n');
            }
        }

        if (group) {
            if (!groups[topKey]) groups[topKey] = [];
            groups[topKey].push(line);
        } else {
            lines.push(line);
        }
    }

    if (group) {
        for (const key of Object.keys(groups)) {
            lines.push(paint(color.gray, `\n# ${key}`, colors), ...groups[key]);
        }
    }

    return lines;
}
