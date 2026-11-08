package como

import (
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

		memoryLimit := int64(5 * 1024 * 1024)

		if args.Len() > 1 {
			m, ok := args.Get(1).(int64)
			if ok && m > 0 {
				memoryLimit = m
			}
		}

		async := ctx.Async(func(async js.Promise) {
			rt := js.NewRuntime()
			rt.SetMemoryLimit(memoryLimit)
			rt.SetMaxStackSize(256 * 1024)
			// rt.SetExecutionTimeout(1 * time.Second)
			sandbox := rt.NewContext()

			var logLines []string

			global := sandbox.GlobalObject()

			global.Set("console", map[string]interface{}{
				"log": func(args js.Arguments) interface{} {
					msg, ok := args.Get(0).(string)
					if ok {
						logLines = append(logLines, msg)
					}
					return nil
				},
			})

			// Evaluate code using EvalFile
			v, err := sandbox.EvalModule("<sandbox>", code)
			if err != nil {
				async.Reject(err.Error())
				return
			}

			v.Free()
			success := true

			stdout := strings.Join(logLines, "\n")
			sandbox.Loop()

			sandboxError := global.GetValue("__error")
			sandboxErrorObj := sandboxError.ToGo()

			sandboxResult := global.GetValue("__result")
			sandboxResultObj := sandboxResult.ToGo()

			if sandboxErrorObj != nil {
				success = false
			}

			async.Resolve(map[string]interface{}{
				"ok":     success,
				"result": sandboxResultObj,
				"stdout": stdout,
				"error":  sandboxErrorObj,
			})

			sandboxResult.Free()
			sandboxError.Free()
			global.Free()
			sandbox.Free()
		})

		return async
	})
}
