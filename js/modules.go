package js

/*
#include "quickjs.h"
#include "quickjs-libc.h"

int set_module_exports();
static JSModuleDef *como_init_module(JSContext *ctx, const char *module_name) {
    JSModuleDef *m = JS_NewCModule(ctx, module_name, set_module_exports);
    if (!m) {
        return NULL;
    }

    return m;
}
*/
import "C"

import (
	"unsafe"
)

// ModuleFactory installs a native module on one runtime.
// Call it again with another context to install the same module there.
// Exports must close over the context argument, not a context from outside.
type ModuleFactory func(ctx *Context)

type Module struct {
	ctx        *Context
	m          *C.JSModuleDef
	exportList map[string]interface{}
}

//export set_module_exports
func set_module_exports(c *C.JSContext, m *C.JSModuleDef) C.int {
	ctx := GetContextOpaque(c)
	moduleNameAtom := C.JS_GetModuleName(c, m)

	moduleName := C.JS_AtomToCString(c, moduleNameAtom)
	defer C.JS_FreeCString(c, moduleName)
	ctx.Lock()
	defer ctx.Unlock()
	module, found := ctx.modules[C.GoString(moduleName)]
	if !found {
		return 1
	}

	// loop through exports and register them
	for key, val := range module.exportList {
		exportName := C.CString(key)
		defer C.free(unsafe.Pointer(exportName))

		value := ctx.GoToJSValue(val)
		C.JS_SetModuleExport(c, m, exportName, value.c)
	}

	// for key := range module.exportList {
	// 	delete(module.exportList, key)
	// }

	return 0
}

func (ctx *Context) NewModule(name string) *Module {
	cnamestr := C.CString(name)
	defer C.free(unsafe.Pointer(cnamestr))

	r := C.como_init_module(ctx.c, cnamestr)
	m := (*C.JSModuleDef)(unsafe.Pointer(r))

	ctx.Lock()
	defer ctx.Unlock()

	exportList := make(map[string]interface{})
	module := Module{ctx, m, exportList}
	ctx.modules[name] = &module
	return ctx.modules[name]
}

func (m *Module) Export(name string, v interface{}) {
	cnamestr := C.CString(name)
	defer C.free(unsafe.Pointer(cnamestr))
	C.JS_AddModuleExport(m.ctx.c, m.m, cnamestr)
	m.exportList[name] = v
}

func (m *Module) Exports(exports interface{}) {
	m.ctx.Lock()
	defer m.ctx.Unlock()

	e := exports.(map[string]interface{})
	for name, v := range e {
		cnamestr := C.CString(name)
		defer C.free(unsafe.Pointer(cnamestr))
		C.JS_AddModuleExport(m.ctx.c, m.m, cnamestr)
		m.exportList[name] = v
	}
}

func (ctx *Context) DeleteModulesList() {
	for _, module := range ctx.modules {
		for key := range module.exportList {
			delete(module.exportList, key)
		}
	}
}

// RegisterModule runs factory on this runtime and keeps it so a worker can
// run the same factory on its own runtime. NewModule alone is not inherited:
// its export closures already captured this context.
func (ctx *Context) RegisterModule(factory ModuleFactory) {
	if factory == nil {
		return
	}

	ctx.Lock()
	ctx.moduleFactories = append(ctx.moduleFactories, factory)
	ctx.Unlock()

	factory(ctx)
}

// RegisterWorkerModules runs the parent's module factories on the worker.
// Copying export closures is unsafe: they call QuickJS on the parent context
// from the worker thread.
func (ctx *Context) RegisterWorkerModules(wCtx *Context) {
	ctx.Lock()
	factories := append([]ModuleFactory(nil), ctx.moduleFactories...)
	ctx.Unlock()

	for _, factory := range factories {
		wCtx.RegisterModule(factory)
	}
}
