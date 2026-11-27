package js

// #include "quickjs.h"
// #include "bridge.c"
import "C"

import (
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/mattn/go-pointer"
)

type ExecutionTimeout struct {
	timeout  time.Duration
	flag     *int32
	timer    *time.Timer
	deadline time.Time
}

type JSRunTime struct {
	Host             *Context
	rt               *C.JSRuntime
	executionTimeout *ExecutionTimeout
	mainThread       bool
	classFunctionId  uint32
	classObjectId    uint32
	infoStr          *C.char // Store runtime info string for potential cleanup
}

func NewRuntime() *JSRunTime {
	rt := C.JS_NewRuntime()

	runtime := &JSRunTime{
		rt:              rt,
		classFunctionId: 0,
		classObjectId:   0,
	}

	C.JS_SetRuntimeOpaque(rt, pointer.Save(runtime))
	return runtime
}

func (runtime *JSRunTime) NewContext() *Context {
	ctx := C.como_js_context(runtime.rt)

	promise := evalFile(ctx, "<Promise>", `() => {
		var res, rej;

		var promise = new Promise((resolve, reject) => {
			res = resolve;
			rej = reject;
		});

		promise.resolve = res;
		promise.reject = rej;
		promise.fin = (finalCB) => {
			promise.finally(() => {
				finalCB()
			})
		}

		return promise;
	}`, 0)

	proxy := evalFile(ctx, "<Proxy>", `(get) => {
		let obj = {};
		return new Proxy(obj, {
			get(target, key) {
				if (key in target) {
					return target[key];
				} else {
					target[key] = get(key);
					return target[key]
				}
			}
		});
	}`, 0)

	asyncIterator := evalFile(ctx, "<AsyncIterator>", `() => {
		let pullQueue = [];
		let pushQueue = [];
		const pushValue = async (args) => {
			if (pullQueue.length !== 0) {
				const resolver = pullQueue.shift()
				resolver(args)
			} else {
				pushQueue.push(args)
			}
		}

		const pullValue = () => {
			return new Promise((resolve) => {
				if (pushQueue.length !== 0) {
					const args = pushQueue.shift()
					resolve(args)
				} else {
					pullQueue.push(resolve)
				}
			})
		}

		var iterator = {
			pushValue,
			[Symbol.asyncIterator]() {
				return {
					async next() {
						const data = await pullValue();
						return Promise.resolve({ done: false, value: data });
					},
					async return() {
						iterator.clean()
						return { done: true, value: undefined }
					},
					async throw(e){
						iterator.clean()
						return e;
					}
				}
			}
		}
		return iterator;
	}`, 0)

	channel := make(chan interface{})
	wg := new(sync.WaitGroup)
	mutex := new(sync.Mutex)
	finalizer := new(Finalizers)

	context := &Context{
		rt:            runtime.rt,
		runtime:       runtime,
		c:             ctx,
		mutex:         mutex,
		wg:            wg,
		Channel:       channel,
		done:          make(chan struct{}),
		promise:       promise,
		proxy:         proxy,
		finalizers:    finalizer,
		asyncIterator: asyncIterator,
		modules:       make(map[string]*Module),
		StackFormatter: func(stack string) string {
			return stack
		},
	}

	context.FSEmbedder = &Embedder{
		ctx:        context,
		Fs:         nil,
		modulesLib: "",
	}

	context.CoreModules = make(map[string]CoreModule)
	context.ModuleLoader = newModuleLoader(context)

	SetContextOpaque(ctx, context)
	initError(context)
	return context
}

// SetMemoryLimit sets the maximum memory usage limit
func (runtime *JSRunTime) SetMemoryLimit(limit int64) {
	C.JS_SetMemoryLimit(runtime.rt, C.size_t(limit))
}

// SetGCThreshold sets the garbage collection threshold
func (runtime *JSRunTime) SetGCThreshold(threshold int64) {
	C.JS_SetGCThreshold(runtime.rt, C.size_t(threshold))
}

// SetMaxStackSize sets the maximum stack size
func (runtime *JSRunTime) SetMaxStackSize(size int64) {
	C.JS_SetMaxStackSize(runtime.rt, C.size_t(size))
}

// SetRuntimeInfo sets the runtime identification string
func (runtime *JSRunTime) SetRuntimeInfo(info string) {
	cStr := C.CString(info)
	runtime.infoStr = cStr // Store for potential cleanup
	C.JS_SetRuntimeInfo(runtime.rt, cStr)
}

// SetStripInfo sets debug stripping flags
func (runtime *JSRunTime) SetStripInfo(flags int) {
	C.JS_SetStripInfo(runtime.rt, C.int(flags))
}

func (runtime *JSRunTime) SetExecutionTimeout(timeout time.Duration) {
	runtime.executionTimeout = new(ExecutionTimeout)
	runtime.executionTimeout.timeout = timeout
	runtime.executionTimeout.flag = new(int32)
	runtime.executionTimeout.deadline = time.Now().Add(timeout)
	runtime.ArmInterrupt(runtime.executionTimeout.flag)
	runtime.executionTimeout.timer = time.AfterFunc(timeout, func() {
		RaiseInterrupt(runtime.executionTimeout.flag)
		runtime.executionTimeout.timer.Stop()
	})
}

func (runtime *JSRunTime) HasExecutionTimeout() bool {
	return runtime.executionTimeout != nil
}

func (runtime *JSRunTime) IsExecutionTimedOut() bool {
	if runtime.executionTimeout == nil {
		return false
	}

	return time.Now().After(runtime.executionTimeout.deadline) || InterruptRaised(runtime.executionTimeout.flag)
}

// ArmInterrupt installs a handler that aborts JS execution once flag is non-zero.
// flag must stay allocated until the runtime is freed. Raise it from any goroutine.
func (runtime *JSRunTime) ArmInterrupt(flag *int32) {
	atomic.StoreInt32(flag, 0)
	C.como_arm_interrupt(runtime.rt, (*C.int)(unsafe.Pointer(flag)))
}

// RaiseInterrupt asks the interrupt handler to stop the runtime.
func RaiseInterrupt(flag *int32) {
	C.como_raise_interrupt((*C.int)(unsafe.Pointer(flag)))
}

// InterruptRaised reports whether RaiseInterrupt has been called.
func InterruptRaised(flag *int32) bool {
	return C.como_interrupt_raised((*C.int)(unsafe.Pointer(flag))) != 0
}

// DisableModuleLoader rejects import and dynamic import for this runtime.
func (runtime *JSRunTime) DisableModuleLoader() {
	C.como_disable_module_loader(runtime.rt)
}

func (runtime *JSRunTime) SetHostEnvironment(env *Context) {
	runtime.Host = env
}

// SetCanBlock sets whether blocking operations are allowed
func (runtime *JSRunTime) SetCanBlock(canBlock bool) {
	var block C.int
	if canBlock {
		block = 1
	} else {
		block = 0
	}
	C.JS_SetCanBlock(runtime.rt, block)
}
