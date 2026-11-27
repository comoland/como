package como

import (
	"runtime"
	"time"

	"github.com/comoland/como/js"
)

func jsInt64(v interface{}) (int64, bool) {
	switch n := v.(type) {
	case int64:
		return n, true
	case float64:
		return int64(n), true
	case int:
		return int64(n), true
	default:
		return 0, false
	}
}

func registerSandbox(ctx *js.Context) {
	mod := ctx.NewModule("como:sandbox.go")

	mod.Export("run", func(args js.Arguments) interface{} {
		code, ok := args.Get(0).(string)
		if !ok || len(code) == 0 {
			return ctx.Throw("code must be a non-empty string")
		}

		cb := ctx.Writer(args.GetValue(1))

		options := args.GetValue(2)
		memoryLimit, ok := jsInt64(options.Get("maxMemory"))
		if !ok {
			return ctx.Throw("TypeError: maxMemory must be a number")
		}
		timeout, ok := jsInt64(options.Get("timeout"))
		if !ok {
			return ctx.Throw("TypeError: timeout must be a number")
		}

		async := ctx.Async(func(async js.Promise) {
			runtime.LockOSThread()

			rt := js.NewRuntime()
			rt.SetMemoryLimit(memoryLimit)
			rt.SetMaxStackSize(256 * 1024)
			rt.SetCanBlock(true)
			rt.DisableModuleLoader()
			rt.SetExecutionTimeout(time.Duration(timeout) * time.Millisecond)
			sandbox := rt.NewContext()

			// var logLines []string

			global := sandbox.GlobalObject()

			var sandboxErrorMsg any
			var stdoutVal any

			if cb != nil {
				global.Set("__callParent", func(args js.Arguments) interface{} {
					msg, _ := args.Get(0).(string)
					return sandbox.Async(func(async js.Promise) {
						ret := cb.CallAsync(msg)
						if ret != nil {
							async.Reject(ret.Cause)
						} else {
							async.Resolve(cb.Data())
						}
					})
				})
			}

			v, err := sandbox.EvalModule("<sandbox>", code)
			if err != nil {
				global.Free()
				sandbox.Free()
				if cb != nil {
					cb.Close()
				}
				async.Reject(err.Error())
				return
			}

			if v.IsPromise() {
				vv := sandbox.AwaitNested(v)
				if v.IsPromiseRejected() {
					if vv.IsError() {
						sandboxErrorMsg = vv.Error()
					} else {
						er := vv.PromiseResult()
						sandboxErrorMsg = er.PromiseResult().String()
						er.Free()
					}
				} else if vv.IsError() {
					sandboxErrorMsg = vv.Error()
				}

				vv.Free()
			}

			v.Free()
			sandbox.Loop()

			success := true

			stdout := global.GetValue("__stdout")
			stdoutVal = stdout.ToGo()

			sandboxError := global.GetValue("__error")
			if !sandboxError.IsNull() {
				sandboxErrorMsg = sandboxError.ToGo()
			}

			sandboxResult := global.GetValue("__result")
			sandboxResultObj := sandboxResult.ToGo()

			if sandboxErrorMsg != nil {
				success = false
			}

			async.Resolve(func() any {
				sandboxResult.Free()
				sandboxError.Free()
				stdout.Free()
				global.Free()
				sandbox.Free()

				if cb != nil {
					cb.Close()
				}

				return map[string]interface{}{
					"ok":     success,
					"result": sandboxResultObj,
					"stdout": stdoutVal,
					"error":  sandboxErrorMsg,
				}
			})
		})

		return async
	})
}
