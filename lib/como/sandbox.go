package como

import (
	"runtime"
	"strings"

	"github.com/comoland/como/js"
	// "github.com/comoland/como/runtime"
)

func registerSandbox(ctx *js.Context) {
	mod := ctx.NewModule("como:sandbox.go")

	mod.Export("run", func(args js.Arguments) interface{} {
		code, ok := args.Get(0).(string)
		if !ok || len(code) == 0 {
			return ctx.Throw("code must be a non-empty string")
		}

		cb := ctx.Writer(args.GetValue(1))

		memoryLimit := int64(5 * 1024 * 1024)

		if args.Len() > 1 {
			m, ok := args.Get(1).(int64)
			if ok && m > 0 {
				memoryLimit = m
			}
		}

		async := ctx.Async(func(async js.Promise) {
			runtime.LockOSThread()

			rt := js.NewRuntime()
			rt.SetMemoryLimit(memoryLimit)
			rt.SetMaxStackSize(256 * 1024)
			rt.SetCanBlock(true)
			rt.DisableModuleLoader()
			// rt.SetExecutionTimeout(1 * time.Second)
			sandbox := rt.NewContext()

			var logLines []string

			global := sandbox.GlobalObject()

			if cb != nil {
				global.Set("call", func(args js.Arguments) interface{} {
					msg, _ := args.Get(0).(string)
					return sandbox.Async(func(async js.Promise) {
						cb.CallAsync(msg)
						async.Resolve(cb.Data())
					})
				})
			}

			global.Set("console", map[string]interface{}{
				"log": func(args js.Arguments) interface{} {
					msg, ok := args.Get(0).(string)
					if ok {
						logLines = append(logLines, msg)
					}
					return nil
				},
			})

			v, err := sandbox.EvalModule("<sandbox>", code)
			if err != nil {
				panic(err)
			}

			defer v.Free()
			if v.IsPromise() {
				vv := sandbox.Await(v)
				defer vv.Free()
				if v.IsPromiseRejected() {
					async.Reject(vv)
					return
				}
			}

			sandbox.Loop()
			success := true

			stdout := strings.Join(logLines, "\n")

			sandboxError := global.GetValue("__error")
			sandboxErrorObj := sandboxError.ToGo()

			sandboxResult := global.GetValue("__result")
			sandboxResultObj := sandboxResult.ToGo()

			if sandboxErrorObj != nil {
				success = false
			}

			async.Resolve(func() any {
				sandboxResult.Free()
				sandboxError.Free()
				global.Free()
				sandbox.Free()

				if cb != nil {
					cb.Close()
				}

				return map[string]interface{}{
					"ok":     success,
					"result": sandboxResultObj,
					"stdout": stdout,
					"error":  sandboxErrorObj,
				}
			})
		})

		return async
	})
}
