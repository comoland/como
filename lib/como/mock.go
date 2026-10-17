package como

import (
	"github.com/comoland/como/js"
)

func registerMock(ctx *js.Context) {
	mod := ctx.NewModule("como:mock.go")

	// resolve_module returns the normalized filename the module loader uses as
	// its key for (base, specifier). base is the importing module's filename.
	// Passing the caller's filename means relative specifiers resolve relative
	// to the caller, and alias/bare specifiers resolve exactly like a static
	// import from that file would.
	mod.Export("resolve_module", func(args js.Arguments) interface{} {
		specifier, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("specifier must be a string")
		}

		base := ""
		if b, ok := args.Get(1).(string); ok {
			base = b
		}

		return ctx.ResolveFileName(base, specifier)
	})

	mod.Export("set_module_export", func(args js.Arguments) interface{} {
		filename, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("filename must be a string")
		}

		name, ok := args.Get(1).(string)
		if !ok {
			return ctx.Throw("export name must be a string")
		}

		// ReplaceModuleExport borrows the value (it dups per target), while
		// the argument array is freed by the runtime after this call returns.
		if ctx.ReplaceModuleExport(filename, name, args.GetValue(2)) == 0 {
			return ctx.Throw("failed to set module export '" + name + "' in '" + filename + "'")
		}

		return true
	})
}
