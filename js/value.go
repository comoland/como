package js

// #include "quickjs.h"
// #include "bridge.c"
import "C"

import (
	"unsafe"
)

type Value struct {
	isFree bool
	ctx    *Context
	c      C.JSValue
}

func int64FromValue(value interface{}) int64 {
	switch v := value.(type) {
	case int:
		return int64(v)
	case int8:
		return int64(v)
	case int16:
		return int64(v)
	case int32:
		return int64(v)
	case int64:
		return v
	case uint:
		return int64(v)
	case uint8:
		return int64(v)
	case uint16:
		return int64(v)
	case uint32:
		return int64(v)
	case uint64:
		if v > uint64(^uint64(0)>>1) {
			return int64(^uint64(0) >> 1)
		}
		return int64(v)
	case float32:
		return int64(v)
	case float64:
		return int64(v)
	default:
		return 0
	}
}

func (ctx *Context) Value(v C.JSValue) Value {
	return Value{c: v, ctx: ctx}
}

func (val Value) AutoFree() Value {
	val.ctx.OnExit(func() {
		val.Free()
	})

	return val
}

func (f Value) Call(args ...interface{}) interface{} {
	var a Arguments
	i := len(args)

	if i == 1 {
		if argType, ok := args[0].(Arguments); ok {
			a = argType.Dup()
		} else {
			a = f.ctx.NewArguments(args[0])
		}
	} else if i > 1 {
		a = f.ctx.NewArguments(args...)
	} else {
		a = f.ctx.NewArguments(nil)
	}

	defer a.Free()
	return f.CallArgs(a)
}

func (fn Value) SafeCall(args ...interface{}) interface{} {
	var a Arguments
	i := len(args)

	ctx := fn.ctx

	if i == 1 {
		if argType, ok := args[0].(Arguments); ok {
			a = argType.Dup()
		} else {
			a = fn.ctx.NewArguments(args[0])
		}
	} else if i > 1 {
		a = ctx.NewArguments(args...)
	} else {
		a = ctx.NewArguments(nil)
	}

	defer a.Free()
	cArgs := (*C.JSValueConst)(unsafe.Pointer(&a.argv[0]))
	ret := C.JS_Call(ctx.c, fn.c, a.This.c, C.int(len(a.argv)), cArgs)
	defer ctx.FreeValue(ret)

	var goRet = ctx.JsToGoValue(ret)
	return goRet
}

func (v Value) CallArgs(args Arguments) interface{} {
	if !v.IsFunction() {
		panic("only works on function value")
	}

	ctx := v.ctx
	fn := v.c
	a0, a1, a2 := args.toCArgs()
	ret := C.JS_Call(ctx.c, fn, a0, a1, a2)
	defer ctx.FreeValue(ret)

	var goRet = ctx.JsToGoValue(ret)
	goVal, ok := goRet.(Value)
	if ok && goVal.IsException() {
		return ctx.ScriptError()
	}

	return goRet
}

func (v Value) toCArgs() (C.JSValue, C.int, *C.JSValueConst) {
	cArgs := (*C.JSValueConst)(unsafe.Pointer(&v.c))
	return v.c, 1, cArgs
}

type CallableArg interface {
	toCArgs() (C.JSValue, C.int, *C.JSValueConst)
}

func (v Value) JsCall(args CallableArg) Value {
	if !v.IsFunction() {
		panic("only works on function value")
	}

	ctx := v.ctx
	fn := v.c
	a0, a1, a2 := args.toCArgs()
	ret := C.JS_Call(ctx.c, fn, a0, a1, a2)
	return ctx.Value(ret)
}

func (v Value) ToGo() any {
	ctx := v.ctx
	return ctx.JsToGoValue(v)
}

func (v Value) Set(name string, value interface{}) Value {
	ctx := v.ctx
	obj := v.c

	namePtr := C.CString(name)
	defer C.free(unsafe.Pointer(namePtr))

	jsVal := ctx.goToJSValue(value)
	C.JS_SetPropertyStr(ctx.c, obj, namePtr, jsVal)
	return ctx.Value(jsVal)
}

func (v Value) SetInt(i uint, value interface{}) Value {
	ctx := v.ctx
	arr := v.c

	jsVal := ctx.goToJSValue(value)
	C.JS_SetPropertyUint32(ctx.c, arr, C.uint32_t(i), jsVal)
	return ctx.Value(jsVal)
}

func (v Value) Push(value interface{}) Value {
	ctx := v.ctx
	arr := v.c

	len := v.Length()
	jsVal := ctx.goToJSValue(value)
	C.JS_SetPropertyUint32(ctx.c, arr, C.uint32_t(uint(len)), jsVal)
	return ctx.Value(jsVal)
}

func (v Value) Get(name string) interface{} {
	namePtr := C.CString(name)
	defer C.free(unsafe.Pointer(namePtr))
	jsVal := C.JS_GetPropertyStr(v.ctx.c, v.c, namePtr)
	defer v.ctx.FreeValue(jsVal)
	return v.ctx.JsToGoValue(jsVal)
}

func (v Value) ToString() (string, error) {
	jsVal := C.JS_ToString(v.ctx.c, v.c)
	if C.JS_IsException(jsVal) == 1 {
		v.ctx.FreeValue(jsVal)
		return "", v.ctx.readException()
	}
	defer v.ctx.FreeValue(jsVal)
	text, ok := v.ctx.JsToGoValue(jsVal).(string)
	if !ok {
		return "", &Error{Name: "TypeError", Cause: "toString did not return a string"}
	}
	return text, nil
}

func (val Value) GetUnsafeBuffer() ([]byte, error) {
	if val.IsObject() {
		ctx := val.ctx
		namePtr := C.CString("buffer")
		defer C.free(unsafe.Pointer(namePtr))
		jsVal := C.JS_GetPropertyStr(ctx.c, val.c, namePtr)
		defer ctx.FreeValue(jsVal)

		if C.JS_IsNull(jsVal) == 0 && C.JS_IsUndefined(jsVal) == 0 {
			length := C.size_t(0)
			buf := C.JS_GetArrayBuffer(ctx.c, &length, jsVal)
			if buf != nil {
				n := int(length)
				if n == 0 {
					return []byte{}, nil
				}
				// The JS object still owns this memory. Callers must not keep the slice after the value is freed.
				return unsafe.Slice((*byte)(unsafe.Pointer(buf)), n), nil
			}
		}

		buf, isBuf := val.ToGo().([]byte)
		if !isBuf {
			return nil, &Error{Cause: "not a buffer"}
		}

		return buf, nil
	}

	return nil, &Error{Cause: "not a buffer"}
}

func (val Value) GetBuffer() ([]byte, error) {
	buf, err := val.GetUnsafeBuffer()

	if buf != nil {
		s := make([]byte, len(buf))
		copy(s, buf)
		return s, err
	}

	return buf, err
}

func (val Value) GetSafeBuffer() ([]byte, error) {
	return val.GetBuffer()
}

// GetUnsafeTypedArray returns a slice over the typed array's bytes in engine memory
// (zero-copy, unsafe: invalid if the backing ArrayBuffer is detached or collected).
// Unlike GetUnsafeBuffer on a typed array, this respects byteOffset/byteLength for all element sizes.
func (val Value) GetUnsafeTypedArray() ([]byte, error) {
	if !val.IsObject() {
		return nil, &Error{Cause: "not a typed array"}
	}

	ctx := val.ctx
	var byteOffset, byteLength, bytesPerElement C.size_t
	typedArrayBuf := C.JS_GetTypedArrayBuffer(ctx.c, val.c, &byteOffset, &byteLength, &bytesPerElement)
	if C.JS_IsException(typedArrayBuf) == 0 {
		if C.JS_IsNull(typedArrayBuf) == 0 && C.JS_IsUndefined(typedArrayBuf) == 0 {
			defer ctx.FreeValue(typedArrayBuf)
			bufLen := C.size_t(0)
			bufPtr := C.JS_GetArrayBuffer(ctx.c, &bufLen, typedArrayBuf)
			if bufPtr != nil {
				start := int(byteOffset)
				end := start + int(byteLength)
				if end > int(bufLen) {
					end = int(bufLen)
				}
				if start < 0 {
					start = 0
				}
				if start < end {
					b := (*[1 << 30]byte)(unsafe.Pointer(bufPtr))[start:end:end]
					return b, nil
				}
				return []byte{}, nil
			}
		} else {
			ctx.FreeValue(typedArrayBuf)
		}
	} else {
		ctx.FreeValue(typedArrayBuf)
	}

	return val.unsafeTypedArrayFromProperties()
}

// unsafeTypedArrayFromProperties handles cases JS_GetTypedArrayBuffer does not cover
// (e.g. proxies) using .buffer / byteLength / length * BYTES_PER_ELEMENT.
func (val Value) unsafeTypedArrayFromProperties() ([]byte, error) {
	rawBuf, ok := val.Get("buffer").([]byte)
	if ok {
		if len(rawBuf) == 0 {
			return []byte{}, nil
		}

		byteOffset := int64FromValue(val.Get("byteOffset"))
		if byteOffset < 0 {
			byteOffset = 0
		}
		if byteOffset > int64(len(rawBuf)) {
			byteOffset = int64(len(rawBuf))
		}

		byteLength := int64FromValue(val.Get("byteLength"))
		if byteLength <= 0 {
			lengthElems := int64FromValue(val.Get("length"))
			if lengthElems > 0 {
				bytesPerElem := int64FromValue(val.Get("BYTES_PER_ELEMENT"))
				if bytesPerElem <= 0 {
					bytesPerElem = 1
				}
				byteLength = lengthElems * bytesPerElem
			}
		}

		if byteLength <= 0 || byteOffset+byteLength > int64(len(rawBuf)) {
			byteLength = int64(len(rawBuf)) - byteOffset
		}

		if byteLength <= 0 {
			return []byte{}, nil
		}

		start := int(byteOffset)
		end := start + int(byteLength)
		if end > len(rawBuf) {
			end = len(rawBuf)
		}

		return rawBuf[start:end], nil
	}

	// JsToGoValue already applies typed-array view bounds when exporting as []byte.
	fallback, isBuf := val.ToGo().([]byte)
	if !isBuf {
		return nil, &Error{Cause: "not a typed array"}
	}
	if len(fallback) == 0 {
		return []byte{}, nil
	}
	return fallback, nil
}

// GetTypedArray gets a TypedArray (Uint8Array, etc.) respecting its view bounds
// Unlike GetBuffer, this returns only the bytes the TypedArray view represents,
// not the entire underlying ArrayBuffer. Returns a copy; use GetUnsafeTypedArray for zero-copy.
func (val Value) GetTypedArray() ([]byte, error) {
	buf, err := val.GetUnsafeTypedArray()
	if err != nil {
		return nil, err
	}
	if len(buf) == 0 {
		return []byte{}, nil
	}
	out := make([]byte, len(buf))
	copy(out, buf)
	return out, nil
}

func (v Value) GetValue(name string) Value {
	namePtr := C.CString(name)
	defer C.free(unsafe.Pointer(namePtr))
	return Value{ctx: v.ctx, c: C.JS_GetPropertyStr(v.ctx.c, v.c, namePtr)}
}

func (v Value) GetInt(i uint) interface{} {
	ctx := v.ctx
	arr := v.c

	jsVal := C.JS_GetPropertyUint32(ctx.c, arr, C.uint32_t(i))
	defer v.ctx.FreeValue(jsVal)
	return v.ctx.JsToGoValue(jsVal)
}

func (v Value) Length() int64 {
	switch n := v.Get("length").(type) {
	case int64:
		return n
	case float64:
		return int64(n)
	case int:
		return int64(n)
	default:
		return 0
	}
}

func (v Value) SetFunction(name string, fn func(args Arguments) interface{}) *Function {
	ctx := v.ctx
	val := ctx.Function(fn)
	v.Set(name, val)
	return val
}

func (v Value) SetConstructor(name string, fn func(args Arguments) interface{}) *Function {
	ctx := v.ctx
	val := ctx.Function(fn)
	v.Set(name, val)

	args := ctx.NewArguments(v, name, val)
	constructor, err := ctx.EvalFunction("<constructor>", `(obj, name, fn) => {
		const _old = obj[name];
		obj[name] = function (...init) {
			const _this = this;
			Object.assign(_this, _old(...init));
			return _this;
		}
	}`)
	if err != nil {
		return val
	}

	defer constructor.Free()
	constructor.Call(args)
	return val
}

func (v Value) String() string {
	var length C.size_t
	ptr := C.JS_ToCStringLen(v.ctx.c, &length, v.c)
	if ptr == nil {
		return ""
	}
	defer C.JS_FreeCString(v.ctx.c, ptr)
	return string(C.GoBytes(unsafe.Pointer(ptr), C.int(length)))
}

func (v Value) Dup() Value {
	return Value{ctx: v.ctx, c: v.ctx.DupValue(v.c)}
}

// Arguments passed into a host call are borrowed. A returned value is owned by
// the caller. A setter steals the reference it is given.
func (val Value) Free() Value {
	if val.isFree || val.ctx == nil {
		return val
	}
	val.isFree = true
	val.ctx.FreeValue(val.c)
	return val
}

func (v Value) Error() error {
	if !v.IsError() {
		return nil
	}
	cause := v.String()

	stack := v.GetValue("stack")
	defer stack.Free()

	name, _ := v.Get("name").(string)
	if name == "" {
		name = "Error"
	}

	if stack.IsUndefined() {
		return &Error{Name: name, Cause: cause}
	}

	return &Error{Name: name, Cause: cause, Stack: stack.String()}
}

func (v Value) promiseState() C.int {
	if !v.IsObject() {
		return -1
	}
	state := C.JS_PromiseState(v.ctx.c, v.c)
	return C.int(state)
}

func (v Value) IsPromise() bool {
	state := v.promiseState()
	return state == C.int(C.GetPromisePending()) ||
		state == C.int(C.GetPromiseFulfilled()) ||
		state == C.int(C.GetPromiseRejected())
}

func (v Value) IsPromiseFulfilled() bool {
	return v.promiseState() == C.int(C.GetPromiseFulfilled())
}

func (v Value) IsPromiseRejected() bool {
	return v.promiseState() == C.int(C.GetPromiseRejected())
}

func (v Value) PromiseResult() Value {
	if !v.IsPromise() {
		return v.ctx.Undefined()
	}
	return v.ctx.Value(C.JS_PromiseResult(v.ctx.c, v.c))
}

func (v Value) IsNumber() bool        { return C.JS_IsNumber(v.c) == 1 }
func (v Value) IsBigInt() bool        { return C.JS_IsBigInt(v.ctx.c, v.c) == 1 }
func (v Value) IsBool() bool          { return C.JS_IsBool(v.c) == 1 }
func (v Value) IsNull() bool          { return C.JS_IsNull(v.c) == 1 }
func (v Value) IsUndefined() bool     { return C.JS_IsUndefined(v.c) == 1 }
func (v Value) IsException() bool     { return C.JS_IsException(v.c) == 1 }
func (v Value) IsUninitialized() bool { return C.JS_IsUninitialized(v.c) == 1 }
func (v Value) IsString() bool        { return C.JS_IsString(v.c) == 1 }
func (v Value) IsSymbol() bool        { return C.JS_IsSymbol(v.c) == 1 }
func (v Value) IsObject() bool        { return C.JS_IsObject(v.c) == 1 }
func (v Value) IsArray() bool         { return C.JS_IsArray(v.ctx.c, v.c) == 1 }
func (v Value) IsError() bool         { return C.JS_IsError(v.ctx.c, v.c) == 1 }
func (v Value) IsFunction() bool      { return C.JS_IsFunction(v.ctx.c, v.c) == 1 }
func (v Value) IsConstructor() bool   { return C.JS_IsConstructor(v.ctx.c, v.c) == 1 }
