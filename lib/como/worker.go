package como

import (
	"fmt"
	"runtime"
	"sync"

	"github.com/comoland/como/js"
)

// worker is one child runtime running on its own OS thread.
type worker struct {
	ctx     *js.Context
	toChild func(fn func())
	ready   chan struct{} // closed once the script is loaded (or failed to load)
	done    chan struct{} // closed when the child loop has exited
}

// newMailbox returns a function that delivers fn to a context loop.
// Context channels are unbuffered, so sending directly could block the
// caller until the other loop is free. One goroutine drains a queue instead,
// which keeps messages in order. loop is called by that goroutine, so it may
// wait until the target context exists. Messages are dropped once done is closed.
func newMailbox(loop func() chan interface{}, done <-chan struct{}) func(fn func()) {
	var mu sync.Mutex
	var queue []func()
	draining := false

	return func(fn func()) {
		mu.Lock()
		queue = append(queue, fn)
		if draining {
			mu.Unlock()
			return
		}
		draining = true
		mu.Unlock()

		go func() {
			for {
				mu.Lock()
				if len(queue) == 0 {
					draining = false
					mu.Unlock()
					return
				}
				next := queue[0]
				queue = queue[1:]
				mu.Unlock()

				select {
				case loop() <- next:
				case <-done:
					mu.Lock()
					queue = nil
					draining = false
					mu.Unlock()
					return
				}
			}
		}()
	}
}

// onmessage keeps the worker alive while it is a function. Without a handler
// the worker exits as soon as its loop is idle.
const onmessageSetup = `(listen) => {
	let handler;
	Object.defineProperty(globalThis, "onmessage", {
		configurable: true,
		get: () => handler,
		set(fn) {
			handler = fn;
			listen(typeof fn === "function");
		}
	});
}`

// load runs lib/main.js (timers, Como, ...) and then the user script as main module.
func load(ctx *js.Context, script string, isCode bool, filename string) error {
	boot, err := ctx.EvalModule("<worker>", `await import("main")`)
	if err != nil {
		// EvalModule already freed the exception value.
		return err
	}
	defer boot.Free()

	ret := ctx.AwaitNested(boot)
	defer ret.Free()
	if err := ret.Error(); err != nil {
		return err
	}

	if !isCode {
		_, err = ctx.LoadMainModule(script)
		return err
	}

	_, err = ctx.LoadMainModuleString(filename, script)
	return err
}

// run is the child thread: create the runtime, load the script, then loop
// until nothing keeps the worker alive.
func (w *worker) run(
	parent *js.Context,
	newContext func() *js.Context,
	callback js.Value,
	toParent func(fn func()),
	script string,
	isCode bool,
	filename string,
) {
	runtime.LockOSThread()

	ctx := newContext()
	ctx.IsWorker = true
	parent.RegisterWorkerModules(ctx)
	w.ctx = ctx

	global := ctx.GlobalObject()
	global.SetFunction("postMessage", func(args js.Arguments) interface{} {
		msg := args.Get(0)
		toParent(func() { callback.Call(msg) })
		return nil
	})

	listening := false
	setup, err := ctx.EvalFunction("<worker>", onmessageSetup)
	if err != nil {
		fmt.Println("worker failed to start:", err)
		ctx.Terminate()
		close(w.ready)
		close(w.done)
		global.Free()
		ctx.Free()
		toParent(func() {
			callback.Free()
			parent.UnRef()
		})
		return
	}
	setup.Call(func(args js.Arguments) interface{} {
		on, _ := args.Get(0).(bool)
		if on != listening {
			listening = on
			if on {
				ctx.Ref()
			} else {
				ctx.UnRef()
			}
		}
		return nil
	})
	setup.Free()

	if err := load(ctx, script, isCode, filename); err != nil {
		fmt.Println("worker failed to start:", err)
		ctx.Terminate()
	}

	close(w.ready)
	ctx.Loop()

	close(w.done)
	global.Free()
	ctx.Free()
	toParent(func() {
		callback.Free()
		parent.UnRef()
	})
}

// deliver runs on the child thread and hands msg to global onmessage.
func (w *worker) deliver(msg interface{}) {
	global := w.ctx.GlobalObject()
	defer global.Free()
	onmessage := global.GetValue("onmessage")
	defer onmessage.Free()

	if onmessage.IsFunction() {
		onmessage.Call(msg)
	}
}

// stop runs on the child thread and ends its loop.
func (w *worker) stop() {
	w.ctx.Terminate()
}

func registerWorker(ctx *js.Context, newContext func() *js.Context) {
	mod := ctx.NewModule("como:worker.go")

	// op_spawn(script, onMessage, isCode, filename) -> { postMessage, terminate }
	// It returns right away; messages sent before the script has loaded are queued.
	mod.Export("op_spawn", func(args js.Arguments) interface{} {
		script, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("Expected script to be a string")
		}

		callback := args.GetValue(1)
		if !callback.IsFunction() {
			return ctx.Throw("Expected callback to be a function")
		}

		isCode, _ := args.Get(2).(bool)
		filename, _ := args.Get(3).(string)

		// the parent loop stays alive until the child reports that it exited
		ctx.Ref()
		callback = callback.Dup()

		w := &worker{ready: make(chan struct{}), done: make(chan struct{})}
		w.toChild = newMailbox(func() chan interface{} {
			<-w.ready
			return w.ctx.Channel
		}, w.done)

		toParent := newMailbox(func() chan interface{} { return ctx.Channel }, ctx.LoopDone())
		go w.run(ctx, newContext, callback, toParent, script, isCode, filename)

		handle := ctx.Object()
		handle.SetFunction("postMessage", func(args js.Arguments) interface{} {
			msg := args.Get(0)
			w.toChild(func() { w.deliver(msg) })
			return nil
		})

		handle.SetFunction("terminate", func(args js.Arguments) interface{} {
			w.toChild(w.stop)
			return nil
		})

		return handle
	})
}
