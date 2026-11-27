package js

/*
	#include "quickjs.h"
	#include "quickjs-libc.h"

	JSValue _js_proxy_call();
	void _go_js_object_finalizer();
	void _go_js_function_finalizer();
	static JSValue como_js_exception(void) { return JS_EXCEPTION; }

	__attribute__((weak))
	JSClassDef JS_Function_Struct = {
		"Function",
		.finalizer = NULL,
		.call = NULL
	};

	__attribute__((weak))
	JSClassDef JS_Object_Struct = {
		"Object",
		.finalizer = NULL,
		.call = NULL
	};
*/
import "C"

import (
	"fmt"
	"sync"
	"unsafe"

	"github.com/mattn/go-pointer"
)

var (
	functionMutex sync.Mutex
	objectMutex   sync.Mutex
)

type callBackFn func(args Arguments) interface{}

type Function struct {
	Value
	goFunc    callBackFn
	finalizer *func()
	id        C.JSClassID
	this      *Value
}

func (ctx *Context) JsFunction(val C.JSValue) Function {
	o := Function{}
	o.ctx = ctx
	o.c = val
	return o
}

// TODO: implement js class constructor
// func (ctx *Context) Class(fn callBackFn) *Function {
// 	o := ctx.Function(fn)
// 	C.JS_SetConstructorBit(ctx.c, o.js.c, 1)
// 	// obj := ctx.Object()
// 	// C.JS_SetConstructor(ctx.c, o.js.c, obj.c)
// 	return o
// }

//export _go_js_object_finalizer
func _go_js_object_finalizer(rt *C.JSRuntime, val C.JSValue) {
	runtime := GetRuntimeOpaque(rt)
	op := C.JS_GetOpaque(val, C.uint(runtime.classObjectId))
	if op == nil {
		return
	}
	ref, isFn := pointer.Restore(op).(*Function)

	if !isFn {
		return
	}

	if ref.finalizer != nil {
		fin := *ref.finalizer
		fin()
	}

	// Do not free `val` here: QuickJS is already finalizing this object.
	// Calling ref.Free() can trigger a second JS_FreeValue on the same value.
	pointer.Unref(op)
}

func (ctx *Context) ClassObject(finalizer func()) *Function {
	// initialize the class object only once
	runtime := ctx.runtime
	objectMutex.Lock()
	if runtime.classObjectId == 0 {
		s := &C.JS_Object_Struct
		s.finalizer = (*C.JSClassFinalizer)(C._go_js_object_finalizer)
		id := C.JS_NewClassID((*C.uint)(&runtime.classObjectId))
		i := C.JS_NewClass(C.JS_GetRuntime(ctx.c), id, s)
		if i != 0 {
			objectMutex.Unlock()
			panic("error creating class object")
		}

		ctx.OnExit(func() {
			ctx.finalizers.list.Range(func(key any, value any) bool {
				ctx.finalizers.list.Delete(key)
				fn, ok := value.(func())
				if !ok {
					panic("not a function")
				}

				fn()
				return true
			})
		})
	}
	objectMutex.Unlock()

	id := ctx.finalizers.counter.Add(1)
	ctx.finalizers.list.Store(id, finalizer)

	fn := func() {
		v, ok := ctx.finalizers.list.LoadAndDelete(id)
		if ok {
			fn := v.(func())
			fn()
		}
	}

	o := &Function{
		finalizer: &fn,
	}

	obj := C.JS_NewObjectClass(ctx.c, C.int(runtime.classObjectId))
	C.JS_SetOpaque(obj, pointer.Save(o))

	o.ctx = ctx
	o.c = obj
	return o
}

//export _js_proxy_call
func _js_proxy_call(ctx *C.JSContext, fn C.JSValue, thisValue C.JSValueConst, argc int, argvP *C.JSValueConst, flags int) (ret C.JSValue) {
	rt := C.JS_GetRuntime(ctx)
	runtime := GetRuntimeOpaque(rt)
	jsCtx := GetContextOpaque(ctx)

	defer func() {
		if r := recover(); r != nil {
			if _, ok := r.(jsException); ok {
				ret = C.como_js_exception()
				return
			}
			ret = jsCtx.Throw(fmt.Sprintf("native panic: %v", r)).c
		}
	}()

	op := C.JS_GetOpaque(fn, C.uint(runtime.classFunctionId))
	if op == nil {
		return jsCtx.Throw("Not a function").c
	}
	ref, isFn := pointer.Restore(op).(*Function)
	argv := (*[1 << 30]C.JSValueConst)(unsafe.Pointer(argvP))[:argc:argc]

	var jsVal Value
	if isFn && ref != nil {
		ref.Dup()
		defer ref.Free()
		args := Arguments{Ctx: ref.ctx, This: ref.ctx.Value(thisValue), argc: argc, argv: argv}
		value := ref.goFunc(args)
		jsVal = ref.ctx.GoToJSValue(value)
	} else {
		jsVal = jsCtx.Throw("Not a function")
	}

	return jsVal.c
}

//export _go_js_function_finalizer
func _go_js_function_finalizer(rt *C.JSRuntime, val C.JSValue) {
	runtime := GetRuntimeOpaque(rt)
	op := C.JS_GetOpaque(val, C.uint(runtime.classFunctionId))
	if op == nil {
		return
	}
	ref, isFn := pointer.Restore(op).(*Function)

	if !isFn {
		return
	}

	if ref.finalizer != nil {
		fin := *ref.finalizer
		fin()
	}

	// BUG fix! this Free seems not needed
	// ref.Free()
	pointer.Unref(op)
}

func (ctx *Context) Function(fn callBackFn) *Function {
	runtime := ctx.runtime

	functionMutex.Lock()
	if runtime.classFunctionId == 0 {
		s := &C.JS_Function_Struct
		s.finalizer = (*C.JSClassFinalizer)(C._go_js_function_finalizer)
		s.call = (*C.JSClassCall)(C._js_proxy_call)
		id := C.JS_NewClassID((*C.uint)(&runtime.classFunctionId))
		i := C.JS_NewClass(C.JS_GetRuntime(ctx.c), id, s)
		if i != 0 {
			functionMutex.Unlock()
			panic("error creating class object")
		}
	}
	functionMutex.Unlock()

	o := &Function{
		goFunc: fn,
	}

	obj := C.JS_NewObjectClass(ctx.c, C.int(runtime.classFunctionId))
	C.JS_SetOpaque(obj, pointer.Save(o))

	o.ctx = ctx
	o.c = obj
	return o
}
