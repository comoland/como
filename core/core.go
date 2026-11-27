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

func Como(filename string) (func(func()) error, *js.Context) {
	ctx := ComoContext()

	return func(fn func()) error {
		err := ctx.Run(func() error {
			if len(filename) == 0 {
				return nil
			}
			_, err := ctx.LoadModule(filename, 1)
			return err
		})
		fn()
		ctx.Free()
		return err
	}, ctx
}

func ComoStr(filename string, codeStr string) (func(func()) error, *js.Context) {
	ctx := ComoContext()

	return func(fn func()) error {
		err := ctx.Run(func() error {
			if len(filename) == 0 {
				return nil
			}
			_, err := ctx.LoadModuleStr(filename, codeStr, 1)
			return err
		})
		fn()
		ctx.Free()
		return err
	}, ctx
}
