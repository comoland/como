package js

// #include "quickjs.h"
// #include "bridge.c"
import "C"

import (
	"fmt"
	"sync/atomic"
)

// Promise is the interface that describes a javascript promise.
type Promise struct {
	ctx     *Context
	Promise Value
	resolve Value
	reject  Value
	finally Value
	settled *atomic.Bool
}

// NewPromise creates a new prmise
func (ctx *Context) NewPromise() Promise {
	p := C.JS_Call(ctx.c, ctx.promise, C.JS_NewUndefined(), 0, nil)

	promise := ctx.Value(C.JS_DupValue(ctx.c, p))
	resolve := promise.GetValue("resolve")
	reject := promise.GetValue("reject")
	finally := promise.GetValue("fin")

	// each promise increase ref count
	ctx.Ref()
	return Promise{
		ctx:     ctx,
		Promise: promise,
		resolve: resolve,
		reject:  reject,
		finally: finally,
		settled: new(atomic.Bool),
	}
}

func (ctx *Context) Async(fn func(async Promise)) Promise {
	async := ctx.NewPromise()
	go func() {
		defer func() {
			if r := recover(); r != nil {
				async.Reject(fmt.Sprintf("panic in async: %v", r))
			}
		}()
		fn(async)
	}()

	return async
}

// Free frees promise resourses
func (p Promise) Free() {
	p.resolve.Free()
	p.reject.Free()
	p.finally.Free()
	p.Promise.Free()
}

func (p Promise) settlePromise(value interface{}, reject int) {
	if p.settled != nil && !p.settled.CompareAndSwap(false, true) {
		return
	}
	ctx := p.ctx

	ctx.Send(func() {
		ctx.UnRef()
		var jsVal Value
		str, isString := value.(string)
		if isString && reject == 1 {
			jsVal = ctx.Error(str)
		} else {
			jsVal = ctx.GoToJSValue(value)
		}

		defer func() {
			p.Free()
			jsVal.Free()
		}()

		dispatch := p.reject.c
		if reject == 0 {
			dispatch = p.resolve.c
		}

		ret := C.JS_Call(ctx.c, dispatch, C.JS_NewUndefined(), 1, &jsVal.c)
		ctx.FreeValue(ret)
	})
}

// Resolve resolves javascript promise class and free it's resources
// accepts an interface which must be one of the types that can be converted to js value
func (p Promise) Resolve(value interface{}) {
	p.settlePromise(value, 0)
}

// Reject rejects javascript promise class and free it's resources
// accepts an interface which must be one of the types that can be converted to js value
func (p Promise) Reject(value interface{}) {
	p.settlePromise(value, 1)
}

func (p Promise) Finally(value interface{}) {
	ctx := p.ctx
	dispatch := p.finally.c
	jsVal := ctx.GoToJSValue(value)
	defer jsVal.Free()
	ret := C.JS_Call(ctx.c, dispatch, C.JS_NewUndefined(), 1, &jsVal.c)
	ctx.FreeValue(ret)
}
