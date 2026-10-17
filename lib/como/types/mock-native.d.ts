declare module 'como:mock.go' {
    /**
     * Replace the value bound to an export of an already-instantiated module.
     * Writes through the module's live binding so all importers observe it.
     * Returns false if the module or export cannot be found.
     */
    export function set_module_export(filename: string, name: string, value: any): boolean;

    /**
     * Resolve a specifier the same way the module loader normalizes a static
     * import: relative specifiers resolve against `base` (the importing
     * module's filename), aliases and bare specifiers resolve globally.
     * Returns the normalized filename used as the loader's module key.
     */
    export function resolve_module(specifier: string, base?: string): string;
}
