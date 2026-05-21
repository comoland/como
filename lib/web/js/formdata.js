import * as ops from 'formdata.go';
import { Blob, File, getParts, blobFromPartIds } from 'web:blob';

const kFormDataId = Symbol('FormDataId');

const registry = new FinalizationRegistry(id => {
    if (ops.op_formdata_remove) {
        ops.op_formdata_remove(id);
    }
});

function assertUSVString(value, label) {
    if (typeof value !== 'string') {
        throw new TypeError(`Failed to execute '${label}': parameter 1 is not of type 'string'.`);
    }
}

function normalizeEntryValue(value, filename) {
    if (typeof value === 'string') {
        return {
            valueKind: 'text',
            text: value
        };
    }

    if (value instanceof URLSearchParams) {
        return {
            valueKind: 'text',
            text: value.toString()
        };
    }

    if (value instanceof Blob) {
        const blobParts = getParts(value);
        const entry = {
            valueKind: 'blob',
            blobParts,
            contentType: value.type || ''
        };

        if (value instanceof File) {
            entry.filename = value.name;
        } else if (filename !== undefined) {
            entry.filename = String(filename);
        } else {
            entry.filename = 'blob';
        }

        return entry;
    }

    throw new TypeError('Value must be string, Blob, or File');
}

function buildEntryPayload(name, value, filename) {
    const payload = normalizeEntryValue(value, filename);
    payload.name = name;
    return payload;
}

function valueFromDescriptor(descriptor) {
    if (!descriptor) {
        return null;
    }

    if (descriptor.kind === 'text') {
        return descriptor.value;
    }

    const blob = blobFromPartIds(descriptor.blobParts ?? [], descriptor.contentType ?? '');
    const fileName = descriptor.filename || 'blob';
    return new File([blob], fileName, { type: descriptor.contentType || '' });
}

function createFormDataFromId(id) {
    const instance = Object.create(FormData.prototype);
    instance[kFormDataId] = id;
    registry.register(instance, id);
    return instance;
}

class FormData {
    constructor(form) {
        if (form !== undefined) {
            throw new TypeError("Failed to construct 'FormData': parameter 1 is not of type 'HTMLFormElement'.");
        }

        this[kFormDataId] = ops.op_formdata_create();
        registry.register(this, this[kFormDataId]);
    }

    append(name, value, filename) {
        assertUSVString(name, 'FormData.append');
        const payload = buildEntryPayload(name, value, filename);
        ops.op_formdata_append(this[kFormDataId], payload);
    }

    set(name, value, filename) {
        assertUSVString(name, 'FormData.set');
        const payload = buildEntryPayload(name, value, filename);
        ops.op_formdata_set(this[kFormDataId], payload);
    }

    delete(name) {
        assertUSVString(name, 'FormData.delete');
        ops.op_formdata_delete(this[kFormDataId], name);
    }

    get(name) {
        assertUSVString(name, 'FormData.get');
        const descriptor = ops.op_formdata_get(this[kFormDataId], name);
        return valueFromDescriptor(descriptor);
    }

    getAll(name) {
        assertUSVString(name, 'FormData.getAll');
        const descriptors = ops.op_formdata_get_all(this[kFormDataId], name) ?? [];
        return descriptors.map(valueFromDescriptor);
    }

    has(name) {
        assertUSVString(name, 'FormData.has');
        return Boolean(ops.op_formdata_has(this[kFormDataId], name));
    }

    *entries() {
        const entries = ops.op_formdata_entries(this[kFormDataId]) ?? [];
        for (const entry of entries) {
            yield [entry.name, valueFromDescriptor(entry.value)];
        }
    }

    *keys() {
        for (const [name] of this.entries()) {
            yield name;
        }
    }

    *values() {
        for (const [, value] of this.entries()) {
            yield value;
        }
    }

    forEach(callback, thisArg) {
        if (typeof callback !== 'function') {
            throw new TypeError('FormData.forEach: callback must be a function');
        }

        for (const [name, value] of this.entries()) {
            callback.call(thisArg, value, name, this);
        }
    }

    [Symbol.iterator]() {
        return this.entries();
    }

    get [Symbol.toStringTag]() {
        return 'FormData';
    }
}

function encodeFormDataBody(formData) {
    if (!(formData instanceof FormData)) {
        throw new TypeError('encodeFormDataBody expects FormData instance');
    }

    const result = ops.op_formdata_encode(formData[kFormDataId]);
    const bytes = result.bytes instanceof ArrayBuffer ? new Uint8Array(result.bytes) : result.bytes;
    return {
        contentType: result.contentType,
        bytes
    };
}

function formDataFromId(id) {
    return createFormDataFromId(id);
}

export { FormData, encodeFormDataBody, formDataFromId, kFormDataId };
