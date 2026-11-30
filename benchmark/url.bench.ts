import { benchmarkSuite, timeThese } from 'como:bench';

const ITERATIONS = Number(process.env.BENCH_URL_ITERATIONS ?? 5000);
const BASE = 'https://user:pass@example.com:8443/a/b/c?query=1#frag';

const inputs = [
    'https://example.com/',
    'https://example.com/a/b/c?query=value#fragment',
    'http://0x7f.1/foo/../bar',
    'http://[2001:db8::1]:8080/a/b',
    'file:///C:/Users/test/file.txt',
    'data:text/plain;base64,SGVsbG8=',
    'non-special://example.com/a/b?c#d'
];

await benchmarkSuite('WHATWG URL', async () => {
    const parsed = new URL(BASE);
    const qualified = new URL('/relative/path?x=1#y', 'https://example.com/base/');
    let index = 0;

    await timeThese(
        {
            'parse absolute URL': () => {
                new URL(inputs[index++ % inputs.length]);
            },
            'parse relative URL': () => {
                new URL('/relative/path?x=1#y', 'https://example.com/base/');
            },
            'parse URL with base object': () => {
                new URL('../sibling', parsed);
            },
            'read all components': () => {
                parsed.href;
                parsed.origin;
                parsed.protocol;
                parsed.username;
                parsed.password;
                parsed.host;
                parsed.hostname;
                parsed.port;
                parsed.pathname;
                parsed.search;
                parsed.hash;
            },
            'set search': () => {
                qualified.search = 'page=2&sort=name';
            },
            'set pathname': () => {
                qualified.pathname = '/new/path/segment';
            },
            'set hash': () => {
                qualified.hash = 'section-2';
            },
            'set hostname': () => {
                qualified.hostname = 'api.example.com';
            },
            'parse URLSearchParams': () => {
                new URLSearchParams('a=1&b=two&c=three&a=again');
            }
        },
        { title: 'Parsing and component access', iterations: ITERATIONS }
    );
});
