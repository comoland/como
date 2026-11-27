package js

// #include "quickjs.h"
// #include "bridge.c"
import "C"

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math"
	"runtime"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/mattn/go-pointer"
)

type MapValue struct {
	Path string
	FS   fs.FS
}

type Finalizers struct {
	list    sync.Map
	counter atomic.Uint64
}

// Context is the interface that describes javascript context.
type Context struct {
	// js main context
	rt           *C.JSRuntime
	runtime      *JSRunTime
	c            *C.JSContext
	wg           *sync.WaitGroup
	mutex        *sync.Mutex
	isTerminated bool

	// modules
	modules map[string]*Module

	// this will hold already processed modules as externals
	// if esbuild handled a file
	externals []string

	// functions list to be called when the context is terminated
	onExit []func()

	finalizers *Finalizers

	// pass embed.FS to js ctx
	// if Embed is set then module resolution will be searched
	// from the embedded embed.FS
	// this will enable you to build a stand alone executable
	//
	// ex:
	//  //go:embed src/*
	//  var src embed.FS
	//  ctx.Embed = &src
	FSEmbedder *Embedder

	NodeModulesLib fs.FS
	CoreModules    map[string]CoreModule
	ModuleLoader   *ModuleLoader

	// InitWorkerContext called when a new worker created
	// this will enable you initiate go modules on workers separately
	//
	// ex:
	//  ctx.InitWorkerContext = func(workerCtx *js.Context, filename string) {
	//     initModels(threadCtx)
	//  }
	InitWorkerContext func(ctx *Context, filename string)

	// IsWorker is set on worker runtimes. An uncaught error then terminates
	// this context only, instead of exiting the whole process.
	IsWorker bool

	// hostErr is the first uncaught script error. Loop returns it to the host.
	hostErr *Error

	// Channel: go -> js communication channel
	// used to send go values to js context, interface{}
	// will be converted to js values
	// interface{} also can hold a function that executed
	// on js main thread
	Channel chan interface{}

	// promise holds js promise class, that will be used to
	// manage creating promises in go land
	promise C.JSValue

	// asyncIterator holds asyncIterator promise class, that will be used to
	// manage creating asyncIterator in go land
	asyncIterator C.JSValue
	proxy         C.JSValue

	StackFormatter func(string) string

	// internal refs count, javascript loop exit
	// if this refs count == 0
	refs uint64
}

func (ctx *Context) GetOwnPropertyNames(v C.JSValue) (map[string]interface{}, error) {
	var len C.uint32_t
	var tab *C.JSPropertyEnum
	if C.JS_GetOwnPropertyNames(ctx.c, &tab, &len, v, C.JS_GPN_STRING_MASK|C.JS_GPN_ENUM_ONLY) < 0 {
		return nil, fmt.Errorf("failed to get property names")
	}
	// Ensure tab and its atoms are freed when done
	defer func() {
		if tab != nil {
			for i := 0; i < int(len); i++ {
				C.JS_FreeAtom(ctx.c, (*[1 << 30]C.JSPropertyEnum)(unsafe.Pointer(tab))[i].atom)
			}
			C.js_free(ctx.c, unsafe.Pointer(tab))
		}
	}()

	values := make(map[string]interface{}, len)
	for i := 0; i < int(len); i++ {
		prop := (*[1 << 30]C.JSPropertyEnum)(unsafe.Pointer(tab))[i]

		// Convert atom to C string
		keyPtr := C.JS_AtomToCString(ctx.c, prop.atom)
		if keyPtr == nil {
			return nil, fmt.Errorf("failed to convert atom to string at index %d", i)
		}
		key := C.GoString(keyPtr)
		C.JS_FreeCString(ctx.c, keyPtr)

		// Get the property value
		val := C.JS_GetProperty(ctx.c, v, prop.atom)
		// if C.JS_IsException(val) {
		//     return nil, fmt.Errorf("exception occurred while getting property at index %d", i)
		// }

		ret := ctx.JsToGoValue(val)
		values[key] = ret

		// Free the JSValue if not managed by JsToGoValue
		if _, ok := ret.(Value); !ok {
			C.JS_FreeValue(ctx.c, val)
		}
	}

	return values, nil
}

func (ctx *Context) JsToGoValue2(value interface{}) (interface{}, error) {
	var v C.JSValue
	switch valueType := value.(type) {
	case Value:
		v = valueType.c
	case C.JSValue:
		v = valueType
	default:
		return value, nil
	}

	// Check for exceptions early
	if C.JS_IsException(v) == 1 {
		C.JS_FreeValue(ctx.c, v)
		return nil, fmt.Errorf("JSValue is an exception")
	}

	if C.JS_IsBool(v) == 1 {
		return C.como_get_val_int(v) == 1, nil
	}

	valueTag := C.como_js_type(v)

	if valueTag == C.JS_TAG_FLOAT64 {
		var val C.double
		if err := C.JS_ToFloat64(ctx.c, &val, v); err != 0 {
			C.JS_FreeValue(ctx.c, v)
			return nil, fmt.Errorf("failed to convert to float64")
		}
		return float64(val), nil
	}

	if valueTag == C.JS_TAG_INT {
		var val C.int64_t
		if err := C.JS_ToInt64(ctx.c, &val, v); err != 0 {
			C.JS_FreeValue(ctx.c, v)
			return nil, fmt.Errorf("failed to convert to int64")
		}
		return int64(val), nil
	}

	if valueTag == C.JS_TAG_STRING {
		ptr := C.JS_ToCString(ctx.c, v)
		if ptr == nil {
			C.JS_FreeValue(ctx.c, v)
			return nil, fmt.Errorf("failed to convert string")
		}
		s := C.GoString(ptr)
		C.JS_FreeCString(ctx.c, ptr)
		return s, nil
	}

	if valueTag == C.JS_TAG_NULL {
		return nil, nil
	}

	if valueTag == C.JS_TAG_OBJECT {
		len := C.size_t(0)
		buf := C.JS_GetArrayBuffer(ctx.c, &len, v)
		if buf != nil {
			if len > 1<<30 {
				C.JS_FreeValue(ctx.c, v)
				return nil, fmt.Errorf("ArrayBuffer length exceeds maximum safe size")
			}
			b := (*[1 << 30]byte)(unsafe.Pointer(buf))[:len:len]
			s := make([]byte, len)
			copy(s, b)
			return s, nil
		}
		// Check if it's a TypedArray (Uint8Array, etc.)
		var byteOffset, byteLength, bytesPerElement C.size_t
		typedArrayBuf := C.JS_GetTypedArrayBuffer(ctx.c, v, &byteOffset, &byteLength, &bytesPerElement)
		if C.JS_IsException(typedArrayBuf) == 0 {
			// Not an exception, check if it's a valid value
			if C.JS_IsNull(typedArrayBuf) == 0 && C.JS_IsUndefined(typedArrayBuf) == 0 {
				defer C.JS_FreeValue(ctx.c, typedArrayBuf)
				bufLen := C.size_t(0)
				bufPtr := C.JS_GetArrayBuffer(ctx.c, &bufLen, typedArrayBuf)
				if bufPtr != nil {
					// Calculate the actual view bounds
					start := int(byteOffset)
					end := start + int(byteLength)
					if end > int(bufLen) {
						end = int(bufLen)
					}
					if start >= 0 && start < end {
						viewLen := end - start
						if viewLen > 1<<30 {
							C.JS_FreeValue(ctx.c, v)
							return nil, fmt.Errorf("TypedArray length exceeds maximum safe size")
						}
						b := (*[1 << 30]byte)(unsafe.Pointer(bufPtr))[start:end:end]
						s := make([]byte, viewLen)
						copy(s, b)
						return s, nil
					}
				}
			} else {
				// Free null/undefined values
				C.JS_FreeValue(ctx.c, typedArrayBuf)
			}
		} else {
			// Exception occurred, free it
			C.JS_FreeValue(ctx.c, typedArrayBuf)
		}

		if C.JS_IsFunction(ctx.c, v) == 1 {
			return ctx.JsFunction(v), nil
		}

		if C.JS_IsArray(ctx.c, v) == 1 {
			arr := ctx.Value(v)
			len := arr.Length()
			if len > 1<<30 {
				C.JS_FreeValue(ctx.c, v)
				return nil, fmt.Errorf("array length exceeds maximum safe size")
			}
			values := make([]interface{}, len)

			for i := 0; i < int(len); i++ {
				val := C.JS_GetPropertyUint32(ctx.c, arr.c, C.uint32_t(i))
				if C.JS_IsException(val) == 1 {
					C.JS_FreeValue(ctx.c, val)
					C.JS_FreeValue(ctx.c, v)
					return nil, fmt.Errorf("exception getting array element at index %d", i)
				}
				ret, err := ctx.JsToGoValue2(val)
				C.JS_FreeValue(ctx.c, val) // Always free val, assuming JsToGoValue duplicates if needed
				if err != nil {
					C.JS_FreeValue(ctx.c, v)
					return nil, fmt.Errorf("failed to convert array element at index %d: %w", i, err)
				}
				values[i] = ret
			}
			return values, nil
		}

		var propLen C.uint32_t
		var tab *C.JSPropertyEnum
		if C.JS_GetOwnPropertyNames(ctx.c, &tab, &propLen, v, C.JS_GPN_STRING_MASK|C.JS_GPN_ENUM_ONLY) < 0 {
			C.JS_FreeValue(ctx.c, v)
			return nil, fmt.Errorf("failed to get object property names")
		}
		defer func() {
			if tab != nil {
				for i := 0; i < int(propLen); i++ {
					C.JS_FreeAtom(ctx.c, (*[1 << 30]C.JSPropertyEnum)(unsafe.Pointer(tab))[i].atom)
				}
				C.js_free(ctx.c, unsafe.Pointer(tab))
			}
		}()

		if propLen > 1<<30 {
			C.JS_FreeValue(ctx.c, v)
			return nil, fmt.Errorf("property enum length exceeds maximum safe size")
		}
		values := make(map[string]interface{}, propLen)

		for i := 0; i < int(propLen); i++ {
			prop := (*[1 << 30]C.JSPropertyEnum)(unsafe.Pointer(tab))[i]
			keyPtr := C.JS_AtomToCString(ctx.c, prop.atom)
			if keyPtr == nil {
				C.JS_FreeValue(ctx.c, v)
				return nil, fmt.Errorf("failed to convert property name at index %d", i)
			}
			key := C.GoString(keyPtr)
			C.JS_FreeCString(ctx.c, keyPtr)

			val := C.JS_GetProperty(ctx.c, v, prop.atom)
			if C.JS_IsException(val) == 1 {
				C.JS_FreeValue(ctx.c, val)
				C.JS_FreeValue(ctx.c, v)
				return nil, fmt.Errorf("exception getting property %s", key)
			}
			ret, err := ctx.JsToGoValue2(val)
			C.JS_FreeValue(ctx.c, val) // Always free val, assuming JsToGoValue duplicates if needed
			if err != nil {
				C.JS_FreeValue(ctx.c, v)
				return nil, fmt.Errorf("failed to convert property %s: %w", key, err)
			}
			values[key] = ret
		}

		return values, nil
	}

	// Fallback: treat as Value if it's a JSValue
	js, ok := value.(C.JSValue)
	if ok {
		return ctx.Value(js), nil
	}

	return value, nil
}

// convert js values to their go equivalent
func (ctx *Context) JsToGoValue(value interface{}) interface{} {
	// v2, e2 := ctx.JsToGoValue2(value)

	// if e2 != nil {
	// 	panic(e2.Error())

	// }

	// return v2

	var v C.JSValue
	switch valueType := value.(type) {
	case Value:
		v = valueType.c
	case C.JSValue:
		v = valueType
	default:
		return value
	}

	if C.JS_IsBool(v) == 1 {
		if C.como_get_val_int(v) == 1 {
			return true
		}
		return false
	}

	if C.JS_IsString(v) == 1 {
		ptr := C.JS_ToCString(ctx.c, v)
		defer C.JS_FreeCString(ctx.c, ptr)
		return C.GoString(ptr)
	}

	valueTag := C.como_js_type(v)

	if valueTag == C.JS_TAG_FLOAT64 {
		val := C.double(0)
		C.JS_ToFloat64(ctx.c, &val, v)
		return float64(val)
	}

	if valueTag == C.JS_TAG_INT {
		val := C.int64_t(0)
		C.JS_ToInt64(ctx.c, &val, v)
		return int64(val)
	}

	// if C.JS_IsBigInt(ctx.c, v) == 1 {
	// 	val := C.uint64_t(0)
	// 	C.Js(ctx.c, &val, v)
	// }

	if valueTag == C.JS_TAG_NULL {
		return nil
	}

	if valueTag == C.JS_TAG_EXCEPTION {
		// fall through
	} else if valueTag == C.JS_TAG_OBJECT {
		len := C.size_t(0)
		buf := C.JS_GetArrayBuffer(ctx.c, &len, v)
		if buf != nil {
			n := int(len)
			s := make([]byte, n)
			copy(s, unsafe.Slice((*byte)(unsafe.Pointer(buf)), n))
			return s
		}
		// Check if it's a TypedArray (Uint8Array, etc.)
		var byteOffset, byteLength, bytesPerElement C.size_t
		typedArrayBuf := C.JS_GetTypedArrayBuffer(ctx.c, v, &byteOffset, &byteLength, &bytesPerElement)
		if C.JS_IsException(typedArrayBuf) == 0 {
			// Not an exception, check if it's a valid value
			if C.JS_IsNull(typedArrayBuf) == 0 && C.JS_IsUndefined(typedArrayBuf) == 0 {
				defer ctx.FreeValue(typedArrayBuf)
				bufLen := C.size_t(0)
				bufPtr := C.JS_GetArrayBuffer(ctx.c, &bufLen, typedArrayBuf)
				if bufPtr != nil {
					// Calculate the actual view bounds
					start := int(byteOffset)
					end := start + int(byteLength)
					if end > int(bufLen) {
						end = int(bufLen)
					}
					if start >= 0 && start < end {
						n := end - start
						s := make([]byte, n)
						base := unsafe.Slice((*byte)(unsafe.Pointer(bufPtr)), int(bufLen))
						copy(s, base[start:end])
						return s
					}
				}
			} else {
				// Free null/undefined values
				ctx.FreeValue(typedArrayBuf)
			}
		} else {
			// Exception occurred, free it
			ctx.FreeValue(typedArrayBuf)
		}
		if C.JS_IsFunction(ctx.c, v) == 1 {
			return ctx.JsFunction(v)
		} else if C.JS_IsArray(ctx.c, v) == 1 {
			arr := ctx.Value(v)
			len := arr.Length()
			var values = make([]interface{}, len)

			for i := 0; i < int(len); i++ {
				val := C.JS_GetPropertyUint32(ctx.c, arr.c, C.uint32_t(uint(i)))
				ret := ctx.JsToGoValue(val)

				values[i] = ret
				if _, ok := ret.(Value); !ok {
					defer ctx.FreeValue(val)
				}
			}

			return values
		} else {
			len := C.uint32_t(0)
			var tab *C.JSPropertyEnum
			if C.JS_GetOwnPropertyNames(ctx.c, &tab, &len, v, C.JS_GPN_STRING_MASK|C.JS_GPN_ENUM_ONLY) >= 0 {
				var values = make(map[string]interface{}, len)

				defer func() {
					if tab != nil {
						for i := 0; i < int(len); i++ {
							C.JS_FreeAtom(ctx.c, (*[1 << 30]C.JSPropertyEnum)(unsafe.Pointer(tab))[i].atom)
						}
						C.js_free(ctx.c, unsafe.Pointer(tab))
					}
				}()

				for i := 0; i < int(len); i++ {
					prop := (*[1 << 30]C.JSPropertyEnum)(unsafe.Pointer(tab))[i]
					keyPtr := C.JS_AtomToCString(ctx.c, prop.atom)
					defer C.JS_FreeCString(ctx.c, keyPtr)

					key := C.GoString(keyPtr)
					val := C.JS_GetProperty(ctx.c, v, prop.atom)

					ret := ctx.JsToGoValue(val)
					values[key] = ret
					if _, ok := ret.(Value); !ok {
						defer ctx.FreeValue(val)
					}
				}

				return values
			}
		}
	}

	js, ok := value.(C.JSValue)
	if ok {
		return ctx.Value(js)
	}

	return value
}

func (ctx *Context) goToJSValue(value interface{}) C.JSValue {
	jsValue := ctx.GoToJSValue(value)
	return jsValue.c
}

// convert go values to their js equivalent
func (ctx *Context) GoToJSValue(value interface{}) Value {
	var jsValue C.JSValue

	fn, ok := value.(func() interface{})
	if ok {
		value = fn()
	}

	switch val := value.(type) {
	case Value:
		return val
	case *Value:
		return *val
	case C.JSValue:
		jsValue = val
	case Promise:
		return val.Promise
	case asyncIterator:
		return val.iterator
	case proxy:
		return val.proxy
	case Function:
		val.Dup()
		jsValue = val.c
	case *Function:
		jsValue = val.c
	case Arguments:
		jsValue = *(*C.JSValueConst)(unsafe.Pointer(&val.argv[0]))
	case func(args Arguments) interface{}:
		jsValue = ctx.Function(val).c
	case bool:
		if val == true {
			jsValue = C.JS_True()
		} else {
			jsValue = C.JS_False()
		}
	case []byte:
		if len(val) == 0 {
			jsValue = C.JS_NewArrayBufferCopy(ctx.c, nil, 0)
		} else {
			s := unsafe.Pointer(&val[0])
			b := (*C.uchar)(s)
			jsValue = C.JS_NewArrayBufferCopy(ctx.c, b, C.size_t(len(val)))
		}
	case int:
		if val > math.MaxInt32 || val < math.MinInt32 {
			jsValue = C.JS_NewInt64(ctx.c, C.int64_t(val))
		} else {
			jsValue = C.JS_NewInt32(ctx.c, C.int32_t(val))
		}
	case int8:
		jsValue = C.JS_NewInt32(ctx.c, C.int32_t(val))
	case int16:
		jsValue = C.JS_NewInt32(ctx.c, C.int32_t(val))
	case int32:
		jsValue = C.JS_NewInt32(ctx.c, C.int32_t(val))
	case int64:
		jsValue = C.JS_NewInt64(ctx.c, C.int64_t(val))
	case uint8:
		jsValue = C.JS_NewUint32(ctx.c, C.uint32_t(val))
	case uint16:
		jsValue = C.JS_NewUint32(ctx.c, C.uint32_t(val))
	case uint32:
		jsValue = C.JS_NewUint32(ctx.c, C.uint32_t(val))
	case uint64:
		if val <= 0xFFFFFFFF {
			jsValue = C.JS_NewUint32(ctx.c, C.uint32_t(val))
		} else {
			jsValue = C.JS_NewBigUint64(ctx.c, C.uint64_t(val))
		}
	case float32:
		jsValue = C.JS_NewFloat64(ctx.c, C.double(val))
	case float64:
		jsValue = C.JS_NewFloat64(ctx.c, C.double(val))
	case string:
		ptr := C.CString(val)
		defer C.free(unsafe.Pointer(ptr))
		jsValue = C.JS_NewString(ctx.c, ptr)
	case nil:
		jsValue = C.JS_NewNull()
	case time.Time:
		time := val.UnixNano() / int64(time.Millisecond)
		jsValue = C.JS_NewInt64(ctx.c, C.int64_t(time))
	case map[string]interface{}:
		o := ctx.Object()
		for k, v := range val {
			o.Set(k, v)
		}
		return o
	case []string:
		a := ctx.Array()
		for i, v := range val {
			a.SetInt(uint(i), v)
		}
		return a
	case [][]string:
		a := ctx.Array()
		for i, v := range val {
			a.SetInt(uint(i), ctx.GoToJSValue(v))
		}
		return a
	case []map[string]interface{}:
		a := ctx.Array()
		for i, v := range val {
			a.SetInt(uint(i), ctx.GoToJSValue(v))
		}
		return a
	case []int:
		a := ctx.Array()
		for i, v := range val {
			a.SetInt(uint(i), v)
		}
		return a
	case []uint64:
		a := ctx.Array()
		for i, v := range val {
			a.SetInt(uint(i), v)
		}
		return a
	case []interface{}:
		a := ctx.Array()
		for i, v := range val {
			a.SetInt(uint(i), v)
		}
		return a
	case *interface{}:
		return ctx.GoToJSValue(*val)
	default:
		var payload = map[string]interface{}{}
		payload["_safe"] = val
		str, err := ctx.ToSafeJSONString(payload)
		if err != nil {
			return ctx.Throw(fmt.Sprintf("cannot convert %T to a JS value: %v", val, err))
		}

		vjs := ctx.ParseJSON(str)
		defer vjs.Free()
		return vjs.GetValue("_safe")

	}

	return ctx.Value(jsValue)
}

func (ctx *Context) Null() Value {
	return ctx.Value(C.JS_NewNull())
}

func (ctx *Context) Undefined() Value {
	return ctx.Value(C.JS_NewUndefined())
}

func (ctx *Context) Exception() error {
	val := ctx.Value(C.JS_GetException(ctx.c))
	defer val.Free()
	return val.Error()
}

// String creates a js string
// returns a js.Value
func (ctx *Context) String(v string) Value {
	ptr := C.CString(v)
	defer C.free(unsafe.Pointer(ptr))
	return ctx.Value(C.JS_NewString(ctx.c, ptr))
}

func (ctx *Context) eval(filename string, code string, evalType int) (Value, error) {
	codePtr := C.CString(code)
	defer C.free(unsafe.Pointer(codePtr))

	filenamePtr := C.CString(filename)
	defer C.free(unsafe.Pointer(filenamePtr))

	val := C.JS_Eval(ctx.c, codePtr, C.size_t(len(code)), filenamePtr, C.int(evalType))
	// defer ctx.FreeValue(val)

	if isException(val) {
		defer ctx.FreeValue(val)
		C.js_std_dump_error(ctx.c)
		return ctx.Value(val), ctx.Exception()
	}

	return ctx.Value(val), nil
}

func (ctx *Context) EvalFile(filename string, code string) (Value, error) {
	return ctx.eval(filename, code, int(C.JS_EVAL_TYPE_GLOBAL))
}

func (ctx *Context) EvalModule(filename string, code string) (Value, error) {
	return ctx.eval(filename, code, C.JS_EVAL_TYPE_MODULE)
}

func (ctx *Context) EvalBinary(code []byte) {
	// cCode := (*C.uint8_t)(unsafe.Pointer(&code[0]))
	// C.js_std_eval_binary(ctx.c, cCode, C.size_t(len(code)), 1)
	ctx.Eval(string(code))
	// fmt.Println(len(code), cCode)
	// return Value{c: val, ctx: ctx}, nil
}

func (ctx *Context) EvalFunction(filename string, code string) (Value, error) {
	codePtr := C.CString(code)
	defer C.free(unsafe.Pointer(codePtr))

	filenamePtr := C.CString(filename)
	defer C.free(unsafe.Pointer(filenamePtr))

	val := C.JS_Eval(ctx.c, codePtr, C.size_t(len(code)), filenamePtr, C.int(C.JS_EVAL_FLAG_COMPILE_ONLY))

	if isException(val) {
		defer C.JS_FreeValue(ctx.c, val)
		return Value{}, ctx.readException()
	}

	fn := C.JS_EvalFunction(ctx.c, val)
	if isException(fn) {
		return Value{}, ctx.readException()
	}

	return ctx.Value(fn), nil
}

func (ctx *Context) Eval(code string) error {
	v, err := ctx.EvalFile("<eval>", code)
	defer v.Free()
	return err
}

func (ctx *Context) IsModule(script string) bool {
	cstr := C.CString(script)
	length := len(script)
	defer C.free(unsafe.Pointer(cstr))

	isModule := C.JS_DetectModule(cstr, C.size_t(length)) != 0
	return isModule
}

func (ctx *Context) Eval2(name string, script string) (Value, error) {
	// ctx.Lock()
	// defer ctx.Unlock()

	cstr := C.CString(script)
	length := len(script)
	defer C.free(unsafe.Pointer(cstr))

	scriptFileCstr := C.CString(name)
	defer C.free(unsafe.Pointer(scriptFileCstr))

	isModule := C.JS_DetectModule(cstr, C.size_t(length)) != 0
	var jsVal C.JSValue
	if isModule {
		jsVal = C.JS_Eval(ctx.c, cstr, C.size_t(length), scriptFileCstr, C.JS_EVAL_TYPE_MODULE|C.JS_EVAL_FLAG_COMPILE_ONLY)
		if C.JS_IsException(jsVal) == 0 {
			C.js_module_set_import_meta(ctx.c, jsVal, 1, 1)
			jsVal = C.JS_EvalFunction(ctx.c, jsVal)
		}

		jsVal = C.js_std_await(ctx.c, jsVal)
	} else {
		jsVal = C.JS_Eval(ctx.c, cstr, C.size_t(length), scriptFileCstr, C.JS_EVAL_TYPE_GLOBAL)
	}

	if C.JS_IsException(jsVal) != 0 {
		return Value{}, ctx.readException()
	}

	val := ctx.Value(jsVal)
	return val, nil
}

// GlobalObject returns javascript globalThis object
// returns js Value
func (ctx *Context) GlobalObject() Value {
	val := C.JS_GetGlobalObject(ctx.c)
	return ctx.Value(val)
}

// Object creates a new javascript object
// returns js Value
func (ctx *Context) Object() Value {
	val := C.JS_NewObject(ctx.c)
	return ctx.Value(val)
}

// Array creates a new javascript array
// returns js Value
func (ctx *Context) Array() Value {
	val := C.JS_NewArray(ctx.c)
	return ctx.Value(val)
}

// Dup dups js main context
func (ctx *Context) Dup() *Context {
	return &Context{c: C.JS_DupContext(ctx.c)}
}

// DupValue dups c js value
// returns C.JSValue
func (ctx *Context) DupValue(v C.JSValue) C.JSValue {
	return C.JS_DupValue(ctx.c, v)
}

// func (ctx *Context) Value(v C.JSValue) Value {
// 	val := ctx.Value(v)
// 	return val
// }

// FreeValue frees c js value
func (ctx *Context) FreeValue(v C.JSValue) {
	C.JS_FreeValue(ctx.c, v)
}

// Ref ref js loop by 1
// js run loop will exist when ctx.refs == 0
func (ctx *Context) Ref() {
	ctx.mutex.Lock()
	defer ctx.mutex.Unlock()
	ctx.refs = ctx.refs + 1

}

// UnRef unrefs js loop by 1
// panic if refs <= 0
func (ctx *Context) UnRef() {
	ctx.mutex.Lock()
	defer ctx.mutex.Unlock()
	if ctx.refs <= 0 {
		if !ctx.isTerminated {
			panic("refs <= 0")
		}

		return
	}

	ctx.refs = ctx.refs - 1
}

// Terminate terminates js loop unconditionally
// this will reset refs to 0 and exit
// it will not run runtime Free checks
func (ctx *Context) Terminate() {
	ctx.mutex.Lock()
	defer ctx.mutex.Unlock()
	ctx.isTerminated = true
	ctx.refs = 0
}

func (ctx *Context) Go(callback func() func()) {
	ctx.Ref()
	go func() {
		js := callback()
		ctx.Channel <- func() {
			defer ctx.UnRef()
			js()
		}
	}()
}

// runPendingJobs run async pending jobs
func (ctx *Context) runPendingJobs() uint64 {
	C.como_js_loop(ctx.c)
	return ctx.refs
}

// WaitCall wait js execution until func is resolved
func (ctx *Context) WaitCall(fn func()) *sync.WaitGroup {
	var wg sync.WaitGroup
	wg.Add(1)
	ctx.Ref()
	go func() {
		ctx.Channel <- func() {
			fn()
			defer ctx.UnRef()
			defer wg.Done()
		}
	}()
	return &wg
}

// Suspense suspend js until unsuspense callback is called
// this is an extreme blocking method and should be used in rare cases
func (ctx *Context) Suspense(fn Value) {
	ctx.runPendingJobs()
	i := 1

	unsuspence := ctx.Function(func(args Arguments) interface{} {
		i = 0
		return nil
	})

	args := ctx.NewArguments(unsuspence)
	defer args.Free()

	if fn.IsFunction() {
		fn.Call(args)
	}

	ctx.runPendingJobs()

	for i == 1 {
		pending := <-ctx.Channel
		switch val := pending.(type) {
		case func():
			val()
		}

		ctx.runPendingJobs()
	}
}

// Loop runs js loop, this should be called after creating
// js context
func (ctx *Context) noteHostError(err *Error) {
	if err == nil || ctx.hostErr != nil {
		return
	}
	ctx.hostErr = err
}

// Run loads, then drives the loop on this thread. The host receives the first
// load or callback error as a value.
func (ctx *Context) Run(load func() error) error {
	if load != nil {
		if err := load(); err != nil {
			return err
		}
	}
	return ctx.Loop()
}

func (ctx *Context) Loop() error {
	refs := ctx.runPendingJobs()

	for refs > 0 {
		if ctx.runtime != nil && ctx.runtime.IsExecutionTimedOut() {
			return &Error{Name: "Error", Cause: "execution timeout exceeded"}
		}

		pending := <-ctx.Channel
		switch val := pending.(type) {
		case func():
			val()
		case *RPC:
			ret := val.fn.Call(val.args)
			val.in <- ret
		}

		refs = ctx.runPendingJobs()
	}

	if ctx.hostErr == nil {
		return nil
	}
	return ctx.hostErr
}

func (ctx *Context) LoopOnce() uint64 {
	refs := ctx.runPendingJobs()

	if refs > 0 {
		pending := <-ctx.Channel
		switch val := pending.(type) {
		case func():
			val()
		}

		refs = ctx.runPendingJobs()
	}

	return refs
}

func (ctx *Context) STDLoop() {
	C.js_std_loop(ctx.c)
}

func (ctx *Context) Await(v Value) Value {
	if !v.IsPromise() {
		// Not a promise, return as-is
		return v.Dup()
	}

	var ret C.JSValue
	for {
		if ctx.runtime.IsExecutionTimedOut() {
			ret = ctx.Error("execution timed out").c
			break
		}

		state := C.JS_PromiseState(ctx.c, v.c)
		if state == C.JS_PROMISE_FULFILLED {
			ret = C.JS_PromiseResult(ctx.c, v.c)
			break
		} else if state == C.JS_PROMISE_REJECTED {
			ret = C.JS_PromiseResult(ctx.c, v.c)
			break
		} else if state == C.JS_PROMISE_PENDING {
			ctx.LoopOnce()
		} else {
			break
		}

		time.Sleep(1 * time.Millisecond)
	}

	return ctx.Value(ret)
}

// AwaitNested resolves a promise while already executing inside a Channel
// handler. It processes pending Channel work and JS jobs without deadlocking.
func (ctx *Context) AwaitNested(v Value) Value {
	if !v.IsPromise() {
		return v.Dup()
	}

	var ret C.JSValue
	for {
		if ctx.runtime.IsExecutionTimedOut() {
			ret = ctx.Error("execution timed out").c
			break
		}

		state := C.JS_PromiseState(ctx.c, v.c)
		if state == C.JS_PROMISE_FULFILLED {
			ret = C.JS_PromiseResult(ctx.c, v.c)
			break
		} else if state == C.JS_PROMISE_REJECTED {
			ret = C.JS_PromiseResult(ctx.c, v.c)
			break
		} else if state == C.JS_PROMISE_PENDING {
			select {
			case pending := <-ctx.Channel:
				switch val := pending.(type) {
				case func():
					val()
				case *RPC:
					ret := val.fn.Call(val.args)
					val.in <- ret
				}
			default:
				time.Sleep(10 * time.Millisecond)
				ctx.runPendingJobs()
			}
		} else {
			break
		}
	}

	return ctx.Value(ret)
}

func (ctx *Context) AsyncFunction(v Value) struct {
	Call func(args any) any
	Free func()
} {
	fn := v.Dup()

	return struct {
		Call func(args any) any
		Free func()
	}{
		Call: func(args any) any {
			ctx.Add()
			var ret any

			go func() {
				ctx.Channel <- func() {
					arguments := ctx.GoToJSValue(args)
					defer arguments.Free()
					promisefn := fn.JsCall(arguments)
					defer promisefn.Free()
					vv := ctx.Await(promisefn)
					defer vv.Free()
					ret = vv.ToGo()
					// return ret.ToGo()
					ctx.Done()
				}
			}()

			ctx.Wait()
			return ret
			// }()
			// ctx.Wait()

		},
		Free: func() {
			fn.Free()
		},
	}
}

func (ctx *Context) AwaitSyncx(v Value) Promise {
	return ctx.Async(func(async Promise) {
		ctx.Add()
		var val Value
		ctx.Channel <- func() {
			val = ctx.Await(v)
			ctx.Done()
		}
		ctx.Wait()

		async.Resolve(func() interface{} {
			defer v.Free()
			return val
		})
	})
}

func (ctx *Context) AwaitSync(v Value) Promise {
	return ctx.Async(func(async Promise) {
		var ret C.JSValue
		var state int
		for {
			state = int(C.JS_PromiseState(ctx.c, v.c))
			if state == C.JS_PROMISE_FULFILLED {
				ret = C.JS_PromiseResult(ctx.c, v.c)
				break
			} else if state == C.JS_PROMISE_REJECTED {
				ret = C.JS_PromiseResult(ctx.c, v.c)
				break
			} else if state == C.JS_PROMISE_PENDING {
				ctx.Channel <- func() {
					time.Sleep(1 * time.Millisecond)
					ctx.LoopOnce()
				}
			} else {
				break
			}
		}

		if state == C.JS_PROMISE_FULFILLED {
			async.Resolve(func() interface{} {
				defer v.Free()
				return ctx.Value(ret)
			})
		} else if state == C.JS_PROMISE_REJECTED {
			async.Reject(func() interface{} {
				defer v.Free()
				return ctx.Value(ret)
			})
		}
	})
}

func (ctx *Context) GC() {
	C.JS_RunGC(ctx.rt)
}

func (ctx *Context) Free() {
	for _, cb := range ctx.onExit {
		cb()
	}

	// C.JS_RunGC(ctx.rt)
	runtimeOp := C.JS_GetRuntimeOpaque(ctx.rt)
	ctxOp := C.JS_GetContextOpaque(ctx.c)

	ctx.DeleteModulesList()
	ctx.FreeValue(ctx.asyncIterator)
	ctx.FreeValue(ctx.promise)
	ctx.FreeValue(ctx.proxy)
	C.JS_FreeContext(ctx.c)
	ctx.GC()
	if !ctx.isTerminated {
		C.JS_FreeRuntime(ctx.rt)
	}

	pointer.Unref(runtimeOp)
	pointer.Unref(ctxOp)
	runtime.GC()
}

func (ctx *Context) Error(v interface{}) Value {
	err := ctx.Value(C.JS_NewError(ctx.c))
	err.Set("message", v)
	return err
}

func (ctx *Context) ByteToString(data []byte) Value {
	if len(data) == 0 {
		return ctx.String("")
	}

	ptr := (*C.char)(unsafe.Pointer(&data[0]))
	length := C.size_t(len(data))

	return ctx.Value(C.JS_NewStringLen(ctx.c, ptr, length))
}

func (ctx *Context) Throw(v interface{}) Value {
	err := ctx.Value(C.JS_NewError(ctx.c))
	stack := err.GetValue("stack")
	err.Set("message", v)
	defer stack.Free()
	return ctx.Value(C.JS_Throw(ctx.c, err.c))
}

func (ctx *Context) Throwf(format string, a ...any) Value {
	err := fmt.Sprintf(format, a...)
	return ctx.Throw(err)
}

func (ctx *Context) Throw2(v interface{}) {
	ctx.noteHostError(&Error{Name: "Error", Cause: fmt.Sprint(v)})
}

func (ctx *Context) IsException(v interface{}) bool {
	goVal, ok := v.(Value)
	if ok && goVal.IsException() {
		return true
	}

	return false
}

func (ctx *Context) IsError(v interface{}) bool {
	goVal, ok := v.(Value)
	if ok && goVal.IsError() {
		return true
	}

	return false
}

func (ctx *Context) Externals() []string {
	return ctx.externals
}

func (ctx *Context) ParseJSON(v string) Value {
	ptr := C.CString(v)
	defer C.free(unsafe.Pointer(ptr))

	filenamePtr := C.CString("")
	defer C.free(unsafe.Pointer(filenamePtr))
	json := C.JS_ParseJSON(ctx.c, ptr, C.size_t(len(v)), filenamePtr)
	return ctx.Value(json)
}

func (ctx *Context) CheckError(err error) error {
	return err
}

func (ctx *Context) Wait() {
	ctx.wg.Wait()
}

func (ctx *Context) Add() {
	ctx.wg.Add(1)
}

func (ctx *Context) Done() {
	ctx.wg.Done()
}

func (ctx *Context) OnExit(cb func()) {
	ctx.onExit = append(ctx.onExit, cb)
}

func (ctx *Context) Lock() {
	ctx.mutex.Lock()
}

func (ctx *Context) Unlock() {
	ctx.mutex.Unlock()
}

type Writer struct {
	ctx     *Context
	cb      Value
	err     *Error
	ret     interface{}
	closed  bool
	pending []byte
	eof     bool
	mu      sync.Mutex
}

func (w *Writer) Call(arg interface{}) *Error {
	ctx := w.ctx
	if w.closed == true {
		return &Error{Cause: "write after close"}
	}

	if w.err != nil {
		fmt.Println("called while has error!!!!!!!!!")
	}

	var wg sync.WaitGroup
	wg.Add(1)
	ctx.Ref()
	ctx.Channel <- func() {
		defer ctx.UnRef()
		defer wg.Done()

		ret := w.cb.SafeCall(arg)
		if ctx.IsException(ret) {
			stackErr := ctx.GetStackError()
			if stackErr != nil {
				w.err = stackErr
			} else {
				w.err = &Error{Cause: "unknow error", Stack: ""}
			}
		} else {
			w.ret = ret
		}
	}

	wg.Wait()
	if w.err != nil {
		return w.err
	}

	return nil
}

// Invoke calls the callback on the current thread. The caller must already be on the JS thread.
func (w *Writer) Invoke(args ...interface{}) *Error {
	if w == nil || w.closed {
		return &Error{Cause: "write after close"}
	}

	ret := w.cb.SafeCall(args...)
	if w.ctx.IsException(ret) {
		stackErr := w.ctx.GetStackError()
		if stackErr != nil {
			return stackErr
		}
		return &Error{Cause: "unknow error", Stack: ""}
	}
	w.ret = ret
	return nil
}

func (w *Writer) CallAsync(arg interface{}) *Error {
	ctx := w.ctx
	if w.closed == true {
		return &Error{Cause: "write after close"}
	}

	if w.err != nil {
		fmt.Println("called while has error!!!!!!!!!")
	}

	var wg sync.WaitGroup
	wg.Add(1)
	ctx.Ref()
	ctx.Channel <- func() {
		defer ctx.UnRef()
		defer wg.Done()

		ret := w.cb.JsCall(ctx.GoToJSValue(arg))
		defer ret.Free()
		if ret.IsPromise() {
			vv := ctx.AwaitNested(ret)
			if ret.IsPromiseRejected() {
				result := ret.PromiseResult()
				w.err = &Error{Cause: result.String()}
				result.Free()
			} else {
				w.ret = vv.ToGo()
			}

			vv.Free()
		} else if ctx.IsException(ret) {
			stackErr := ctx.GetStackError()
			if stackErr != nil {
				w.err = stackErr
			} else {
				w.err = &Error{Cause: "unknow error", Stack: ""}
			}
		} else {
			w.ret = ret.ToGo()
		}
	}

	wg.Wait()
	if w.err != nil {
		return w.err
	}

	return nil
}

func (w *Writer) Data() interface{} {
	return w.ret
}

func (w *Writer) Write(buf []byte) (int, error) {
	ctx := w.ctx
	if w.closed == true {
		return 0, &Error{Cause: "write after close"}
	}

	w.mu.Lock()
	defer w.mu.Unlock()

	var wg sync.WaitGroup
	wg.Add(1)
	ctx.Ref()
	ctx.Channel <- func() {
		w.cb.SafeCall(buf)
		ctx.UnRef()
		wg.Done()
	}

	wg.Wait()
	return len(buf), nil
}

func (r *Writer) Read(buf []byte) (int, error) {
	ctx := r.ctx
	var err error
	length := len(buf)

	r.mu.Lock()
	defer r.mu.Unlock()

	if r.closed {
		return 0, &Error{Cause: "read after close"}
	}

	if len(buf) == 0 {
		if r.eof && len(r.pending) == 0 {
			return 0, io.EOF
		}
		return 0, nil
	}

	if len(r.pending) == 0 && !r.eof {
		var wg sync.WaitGroup
		wg.Add(1)
		ctx.Ref()

		ctx.Channel <- func() {
			defer ctx.UnRef()
			defer wg.Done()

			arg := ctx.GoToJSValue(len(buf))
			defer arg.Free()
			val := r.cb.JsCall(arg)
			defer val.Free()
			if ctx.IsException(val) {
				stackErr := ctx.GetStackError()
				if stackErr != nil {
					err = stackErr
				} else {
					err = &Error{Cause: "unknow error", Stack: ""}
				}
			} else {
			getChunk:
				pending, errs := val.GetTypedArray()
				if errs == nil && pending != nil {
					r.pending = append(r.pending[:0], pending...)
				} else if val.IsString() {
					pending = []byte(val.ToString())
					r.pending = append(r.pending[:0], pending...)
				} else if val.IsObject() {
					done, ok := val.Get("done").(bool)
					if ok {
						r.eof = done
					}

					val = val.GetValue("chunk")
					defer val.Free()
					goto getChunk
				} else if val.IsNull() || val.IsUndefined() {
					length = 0
					err = io.EOF
				} else {
					err = errors.New("unsupported reader return type")
				}
			}
		}

		wg.Wait()
	}

	if len(r.pending) == 0 {
		return 0, io.EOF
	}

	copied := len(r.pending)
	if copied > len(buf) {
		copied = len(buf)
		length = copy(buf, r.pending[:copied])
		r.pending = append([]byte(nil), r.pending[copied:]...)
		return length, nil
	}

	length = copy(buf, r.pending)
	r.pending = nil

	if r.eof {
		return length, io.EOF
	}

	return length, err
}

func (w *Writer) Close() error {
	if w == nil {
		return nil
	}

	w.mu.Lock()
	defer w.mu.Unlock()

	if !w.closed {
		w.eof = true
		w.closed = true
		w.cb.Free()
	}

	return nil
}

func (ctx *Context) Writer(cb Value) *Writer {
	if cb.IsFunction() {
		cb.Dup()
		writer := &Writer{
			ctx: ctx,
			cb:  cb,
		}

		return writer
	}

	return nil
}
