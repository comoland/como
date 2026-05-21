/**
 * FormData Web API types
 *
 * Module: web:formdata
 * Usage: import { FormData, encodeFormDataBody } from 'web:formdata'
 */

declare module 'web:formdata' {
    export interface EncodedFormDataBody {
        contentType: string;
        bytes: Uint8Array;
    }

    export class FormData {
        constructor(form?: never);
        append(name: string, value: string | Blob, filename?: string): void;
        set(name: string, value: string | Blob, filename?: string): void;
        delete(name: string): void;
        get(name: string): string | File | null;
        getAll(name: string): Array<string | File>;
        has(name: string): boolean;
        entries(): IterableIterator<[string, string | File]>;
        keys(): IterableIterator<string>;
        values(): IterableIterator<string | File>;
        forEach(callback: (value: string | File, key: string, parent: FormData) => void, thisArg?: any): void;
        [Symbol.iterator](): IterableIterator<[string, string | File]>;
    }

    export function encodeFormDataBody(formData: FormData): EncodedFormDataBody;
    export function formDataFromId(id: string): FormData;
}
