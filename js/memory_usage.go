package js

// #include "quickjs.h"
import "C"

// QuickJSMemoryUsage returns QuickJS allocator stats from JS_ComputeMemoryUsage.
// Large ArrayBuffer bodies often show up in mallocSize; binaryObjectSize may stay 0 depending on QuickJS build.
func (ctx *Context) QuickJSMemoryUsage() map[string]int64 {
	var s C.JSMemoryUsage
	C.JS_ComputeMemoryUsage(ctx.rt, &s)
	return map[string]int64{
		"memoryUsedSize":   int64(s.memory_used_size),
		"mallocSize":       int64(s.malloc_size),
		"binaryObjectSize": int64(s.binary_object_size),
		"strSize":          int64(s.str_size),
	}
}
