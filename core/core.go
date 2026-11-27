package core

import (
	"runtime"

	"github.com/comoland/como/js"
	"github.com/comoland/como/lib"
)

func ComoContext() *js.Context {
	runtime.LockOSThread()
	return lib.NewContext()
}

func Como(filename string) (func(func()), *js.Context) {
	ctx := ComoContext()

	return func(fn func()) {
		if len(filename) > 0 {
			ctx.LoadModule(filename, 1)
		}

		ctx.Loop()

		defer func() {
			fn()
			ctx.Free()
		}()
	}, ctx
}

func ComoStr(filename string, codeStr string) (func(func()), *js.Context) {
	ctx := ComoContext()

	return func(fn func()) {
		if len(filename) > 0 {
			ctx.LoadModuleStr(filename, codeStr, 1)
		}

		ctx.Loop()

		defer func() {
			fn()
			ctx.Free()
		}()
	}, ctx
}
