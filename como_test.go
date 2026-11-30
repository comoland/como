package main

import (
	"bytes"
	"embed"
	"encoding/json"
	"errors"
	"io/fs"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/comoland/como/core"
	"github.com/comoland/como/js"
	"github.com/comoland/como/lib/node"
	"github.com/comoland/como/runtime"
)

//go:embed public
var public embed.FS

func TestHeaders(t *testing.T) {
	// Test Headers constructor. The JS web layer is installed by main.js,
	// which lib.NewContext deliberately does not load on its own.
	code := `
		await import("main");
		const headers = new Headers({
			'Content-Type': 'application/json',
			'X-Custom': 'value'
		});

		headers.append('X-Custom', 'value2');
		headers.set('X-New', 'new-value');

		const result = {
			hasContentType: headers.has('Content-Type'),
			getContentType: headers.get('Content-Type'),
			getCustom: headers.get('X-Custom'),
			getNew: headers.get('X-New'),
			entries: Array.from(headers.entries()),
			keys: Array.from(headers.keys()),
			values: Array.from(headers.values())
		};

		globalThis.result = result;
	`

	Loop, ctx := core.ComoStr("headers-test.js", code)

	// Wait for the response and verify headers
	Loop(func() {
		global := ctx.GlobalObject()
		defer global.Free()
		result := global.GetValue("result")
		defer result.Free()

		hasContentType := result.GetValue("hasContentType")
		defer hasContentType.Free()
		if !hasContentType.IsBool() || hasContentType.String() != "true" {
			t.Error("Expected Content-Type header to exist")
		}

		if result.Get("getContentType") != "application/json" {
			t.Error("Expected Content-Type to be application/json")
		}

		if result.Get("getCustom") != "value, value2" {
			t.Error("Expected X-Custom to be value, value2")
		}

		if result.Get("getNew") != "new-value" {
			t.Error("Expected X-New to be new-value")
		}
	})
}

func TestModule(t *testing.T) {
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()

	m := ctx.NewModule("core.go")

	fn := map[string]interface{}{
		"foo": func(args js.Arguments) interface{} {
			return nil
		},

		"moo": func(args js.Arguments) interface{} {
			return nil
		},
	}

	fn2 := func(args js.Arguments) interface{} {
		return nil
	}

	m.Export("default", fn)
	m.Export("test2", fn2)

	ctx.Eval(`
		(async function(){
			const all = await import('core.go')
		})()
	`)

	Loop(func() {
		global.Free()
	})
}

func TestModule2(t *testing.T) {
	runs := 0
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()

	m2 := ctx.NewModule("core2.go")
	m2.Export("test2", func(args js.Arguments) interface{} {
		arg := args.GetString(0)
		if arg != "foo" {
			t.Errorf("%s; want foo", arg)
		}

		runs = runs + 1
		return "hello"
	})

	m := ctx.NewModule("core.go")
	m.Export("first", func(args js.Arguments) interface{} {
		arg := args.GetString(0)
		if arg != "foo" {
			t.Errorf("%s; want foo", arg)
		}

		runs = runs + 1
		return "hello"
	})

	m.Export("second", func(args js.Arguments) interface{} {
		arg := args.GetString(0)
		if arg != "foo" {
			t.Errorf("%s; want foo", arg)
		}

		runs = runs + 1
		return "hello"
	})

	global.Set("setRet", func(args js.Arguments) interface{} {
		ret := args.GetString(0)
		runs = runs + 1
		if ret != "hello" {
			t.Errorf("%s; want hello", ret)
		}

		return nil
	})

	ctx.Eval(`
		(async function(){
			const { first, second } = await import('core.go')
			setRet(first("foo"))
			setRet(second("foo"))
		})()
	`)

	ctx.Eval(`
		(async function(){
			const { test2 } = await import('core2.go')
			setRet(test2("foo"))
		})()
	`)

	Loop(func() {
		global.Free()
	})

	if runs != 6 {
		t.Errorf("expected 6 runs, got %d", runs)
	}
}

func TestAsync(t *testing.T) {
	runs := 0
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()
	global.Set("testAsync", func(args js.Arguments) interface{} {
		return ctx.Async(func(async js.Promise) {
			async.Resolve(func() interface{} {
				runs = runs + 1
				return ctx.ParseJSON(`{"type": "json"}`)
			})
		})
	})

	ctx.Eval(`
		(async function(){
			const ret = await testAsync();
			globalThis.ret = ret.type
		})()
	`)

	Loop(func() {
		val := global.Get("ret")
		if val != "json" {
			t.Errorf("expected json, got %s", val)
		}

		global.Free()
	})

	if runs != 1 {
		t.Errorf("expected 1 runs, got %d", runs)
	}
}

func TestAsync2(t *testing.T) {
	runs := 0
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()
	global.Set("testAsync", func(args js.Arguments) interface{} {
		return ctx.Async(func(async js.Promise) {
			async.Resolve(func() interface{} {
				runs = runs + 1
				return ctx.ParseJSON(`{"type": "json"}`)
			})
		})
	})

	ctx.Eval(`
		(async function(){
			const ret = await testAsync();
			globalThis.ret = ret.type
		})()
	`)

	Loop(func() {
		val := global.Get("ret")
		if val != "json" {
			t.Errorf("expected json, got %s", val)
		}

		global.Free()
	})

	if runs != 1 {
		t.Errorf("expected 1 runs, got %d", runs)
	}
}

func TestAsyncCatch(t *testing.T) {
	runs := 0
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()
	global.Set("testAsync", func(args js.Arguments) interface{} {
		return ctx.Async(func(async js.Promise) {
			runs = runs + 1
			async.Reject("error in async")
		})
	})

	ctx.Eval(`
		(async function(){
			testAsync().then(() => {

			}).catch(err => {
				globalThis.ret = err
			})
		})()
	`)

	Loop(func() {
		val := global.GetValue("ret")
		text, err := val.ToString()
		if err != nil || text != "Error: error in async" {
			t.Errorf("expected error in async, got %s %v", text, err)
		}

		val.Free()
		global.Free()
	})

	if runs != 1 {
		t.Errorf("expected 1 runs, got %d", runs)
	}
}

func TestArguments(t *testing.T) {
	runs := 0
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()
	global.Set("testArgs", func(args js.Arguments) interface{} {
		d := args.Get(0).(int64)

		aa := args.GetValue(1)
		s := args.GetString(2)
		runs = runs + 1

		if s != "hi" {
			t.Errorf("%s; want hi", s)
		}

		if d != 10 {
			t.Errorf("%d; want 10", d)
		}

		foo := aa.Get("foo").(string)
		if foo != "bar" {
			t.Errorf("%s; want bar", foo)
		}

		return nil
	})

	ctx.Eval(`
		(async function(){
			testArgs(10, { foo: 'bar' }, "hi")
		})()
	`)

	Loop(func() {
		global.Free()
	})

	if runs != 1 {
		t.Errorf("expected 1 runs, got %d", runs)
	}
}

func TestPromise(t *testing.T) {
	runs := 0
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()
	global.Set("setRet", func(args js.Arguments) interface{} {
		ret := args.GetString(0)
		runs = runs + 1
		if ret != "hello" {
			t.Errorf("%s; want hello", ret)
		}

		return nil
	})

	global.Set("testAsync", func(args js.Arguments) interface{} {
		promise := ctx.NewPromise()
		go func() {
			go func() {
				promise.Resolve("hello")
			}()
		}()
		return promise
	})

	ctx.Eval(`
		(async function(){
			const ret = await globalThis.testAsync()
			globalThis.setRet(ret)
		})()
	`)

	Loop(func() {
		global.Free()
	})

	if runs != 1 {
		t.Errorf("expected 1 runs, got %b", runs)
	}
}

func TestRPC(t *testing.T) {
	runs := 0
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()

	global.Set("rpc", func(args js.Arguments) interface{} {
		runs = runs + 1
		fn := args.Get(0).(js.Function)
		rpc := ctx.NewRPC(&fn)

		go func() {
			go func() {
				go func() {
					runs = runs + 1
					ret := rpc.SendOnce("hello")
					if ret != "hello" {
						t.Errorf("%s; want hello", ret)
					}
				}()
			}()
		}()

		return nil
	})

	ctx.Eval(`
		(async function(){
			const ret = globalThis.rpc((arg) => {
				return arg
			})
		})()
	`)

	Loop(func() {
		global.Free()
	})

	if runs != 2 {
		t.Errorf("expected 1 runs, got %d", runs)
	}
}

func TestBuffer(t *testing.T) {
	runs := 0
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()

	global.Set("getBuffer", func(args js.Arguments) interface{} {
		runs = runs + 1
		buf := args.Get(0).([]byte)
		return buf
	})

	global.Set("setError", func(args js.Arguments) interface{} {
		t.Errorf("buffers do not match")
		return nil
	})

	err := ctx.Eval(`
		function ab2str(buf) {
			return String.fromCharCode.apply(null, new Uint16Array(buf));
		}
		function str2ab(str) {
			var buf = new ArrayBuffer(str.length*2); // 2 bytes for each char
			var bufView = new Uint16Array(buf);
			for (var i=0, strLen=str.length; i < strLen; i++) {
			bufView[i] = str.charCodeAt(i);
			}
			return buf;
		}

		(function(){
			const str = 'this is an array buffer string with wide chars ابتثجحخ'.repeat(500)
			const buffer = str2ab(str);
			const ret = globalThis.getBuffer(buffer)
			if (str !==  ab2str(ret)) {
				globalThis.setError()
			}
		})()
	`)

	Loop(func() {
		global.Free()
	})

	if err != nil {
		t.Errorf("expected 1 runs, got %d", runs)
	}

	if runs != 1 {
		t.Errorf("expected 1 runs, got %d", runs)
	}
}

func TestGetTypedArray(t *testing.T) {
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()

	wantU8View := []byte{3, 4, 5, 6}

	global.Set("checkUint8View", func(args js.Arguments) interface{} {
		got, err := args.GetTypedArray(0)
		if err != nil {
			t.Fatalf("GetTypedArray: %v", err)
		}
		if !bytes.Equal(got, wantU8View) {
			t.Fatalf("GetTypedArray Uint8Array view: got %v want %v", got, wantU8View)
		}
		unsafeB, err := args.GetUnsafeTypedArray(0)
		if err != nil {
			t.Fatalf("GetUnsafeTypedArray: %v", err)
		}
		if !bytes.Equal(unsafeB, wantU8View) {
			t.Fatalf("GetUnsafeTypedArray Uint8Array view: got %v want %v", unsafeB, wantU8View)
		}
		v := args.GetValue(0)
		gotV, err := v.GetTypedArray()
		if err != nil {
			t.Fatalf("Value.GetTypedArray: %v", err)
		}
		if !bytes.Equal(gotV, wantU8View) {
			t.Fatalf("Value.GetTypedArray: got %v want %v", gotV, wantU8View)
		}
		return nil
	})

	// Second arg is Uint8Array over the same memory as the Uint32Array (endianness-agnostic).
	global.Set("checkUint32Array", func(args js.Arguments) interface{} {
		got, err := args.GetTypedArray(0)
		if err != nil {
			t.Fatalf("GetTypedArray Uint32Array: %v", err)
		}
		exp, err := args.GetTypedArray(1)
		if err != nil {
			t.Fatalf("GetTypedArray expected bytes: %v", err)
		}
		if len(got) != len(exp) || len(got) != 8 {
			t.Fatalf("GetTypedArray Uint32Array: len got %d exp %d (want 8)", len(got), len(exp))
		}
		if !bytes.Equal(got, exp) {
			t.Fatalf("GetTypedArray Uint32Array: got %v exp %v", got, exp)
		}
		unsafeB, err := args.GetUnsafeTypedArray(0)
		if err != nil {
			t.Fatalf("GetUnsafeTypedArray Uint32Array: %v", err)
		}
		if !bytes.Equal(unsafeB, exp) {
			t.Fatalf("GetUnsafeTypedArray Uint32Array: got %v exp %v", unsafeB, exp)
		}
		return nil
	})

	global.Set("checkNotTypedArray", func(args js.Arguments) interface{} {
		_, err := args.GetTypedArray(0)
		if err == nil {
			t.Fatal("GetTypedArray: expected error for non-typed-array")
		}
		return nil
	})

	ctx.Eval(`
		(function(){
			const ab = new Uint8Array([0,1,2,3,4,5,6,7,8,9]).buffer;
			const u8 = new Uint8Array(ab, 3, 4);
			globalThis.checkUint8View(u8);

			const u32 = new Uint32Array([0x04030201, 0x08070605]);
			const u32AsBytes = new Uint8Array(u32.buffer, u32.byteOffset, u32.byteLength);
			globalThis.checkUint32Array(u32, u32AsBytes);

			globalThis.checkNotTypedArray(42);
		})()
	`)

	Loop(func() {
		global.Free()
	})
}

func TestFinalizers(t *testing.T) {
	Loop, ctx := core.Como("")
	global := ctx.GlobalObject()

	var list []string
	obj := ctx.ClassObject(func() {
		list = append(list, "second")
	})

	obj1 := ctx.ClassObject(func() {
		list = append(list, "first")
	})

	global.Set("insert", func(args js.Arguments) interface{} {
		list = append(list, "third")
		return nil
	})

	// should call finalizer immediately
	obj1.Free()
	global.Set("a", obj)

	ctx.Eval(`
		globalThis.b = {...a}
		delete globalThis.a
		// should be called after second finalizer
		globalThis.insert()
		delete globalThis.b
	`)

	Loop(func() {
		global.Free()
	})

	if len(list) != 3 {
		t.Errorf("expected 1 runs, got %d", len(list))
	}

	if list[0] != "first" || list[1] != "second" || list[2] != "third" {
		t.Errorf("expected ordered free list")
	}
}

// Native modules registered by the host on the main context are available in workers.
// The export builds its result with the context the factory was called with, so a
// worker must run the factory on its own runtime. Copying the parent's closure
// segfaults inside QuickJS.
func TestWorkerInheritsNativeModules(t *testing.T) {
	Loop, ctx := core.Como("")

	ctx.RegisterModule(func(ctx *js.Context) {
		m := ctx.NewModule("dump.go")
		m.Export("call", func(args js.Arguments) interface{} {
			n, ok := args.Get(0).(int64)
			if !ok {
				return ctx.Throw("expected number")
			}
			obj := ctx.Object()
			obj.Set("value", n)
			return obj
		})
	})

	ctx.Ref()
	ctx.Eval(`
		(async () => {
			await import("main");
			const worker = Como.createWorker(async (arg) => {
				const { call } = await import("dump.go");
				let message = "";
				try {
					call("nope");
				} catch (err) {
					message = err.message;
				}

				const inner = Como.createWorker(async (n) => {
					const { call: callInner } = await import("dump.go");
					return callInner(n).value;
				});
				const innerValue = await inner.exec(arg);
				inner.terminate();
				return { value: call(arg).value, message, innerValue };
			});

			try {
				globalThis.result = await worker.exec(10);
			} catch (err) {
				globalThis.result = err.message;
			}

			worker.terminate();
			globalThis.done();
		})()
	`)

	global := ctx.GlobalObject()
	global.SetFunction("done", func(args js.Arguments) interface{} {
		ctx.UnRef()
		return nil
	})

	Loop(func() {
		defer global.Free()
		result, ok := global.Get("result").(map[string]interface{})
		if !ok {
			t.Fatalf("expected worker result object, got %#v", global.Get("result"))
		}
		if result["value"] != int64(10) || result["innerValue"] != int64(10) || result["message"] != "expected number" {
			t.Errorf("expected dump.go to run on the worker runtime, got %#v", result)
		}
	})
}

// func TestAwait(t *testing.T) {
// 	runs := 0
// 	Loop, ctx := core.Como("")
// 	global := ctx.GlobalObject()
// 	global.Set("testAwait", func(args js.Arguments) interface{} {
// 		runs = runs + 1
// 		fn := args.GetValue(0)

// 		if !fn.IsFunction() {
// 			t.Errorf("%s; want function", fn)
// 		}

// 		async := ctx.EvalFunction(`<ASYNC>`, `async (fn, num) => {
// 			return await fn(num)
// 			return 7
// 		}`)

// 		// ret := fn.CallArgs(args)

// 		// fmt.Println("after", ret)

// 		defer async.Free()
// 		retm := async.CallArgs(args)

// 		fmt.Println("wwwwwwwwwwwwwwwwwwwwwwwww", retm)

// 		return retm
// 	})

// 	ctx.Eval(`
// 		// async function testAwait(fn, num) {
// 		// 	console.log(fn, num)
// 		// 	var ret = await fn(num);
// 		// 	console.log('fn ret ===> ', ret)
// 		// 	return ret;
// 		// }

// 		(async function(){
// 			const m = await testAwait(async (num) => {
// 				await new Promise((resolve, reject) => setTimeout(resolve, 1000))
// 				console.log("xxxxxxx ===> ", num)
// 				return num
// 			}, 10);

// 			console.log({ m: m })
// 		})();

// 		(async function(){
// 			testAwait(async (num) => {
// 				await new Promise((resolve, reject) => setTimeout(resolve, 1000))
// 				console.log("xxxxxxx ===> ", num)
// 				return num
// 			}, 10);
// 		})();
// 	`)

// 	Loop(func() {
// 		global.Free()
// 	})

// 	if runs != 1 {
// 		t.Errorf("expected 1 runs, got %d", runs)
// 	}
// }

func TestThrownScriptReachesHost(t *testing.T) {
	run, _ := core.ComoStr("throw.js", `throw new Error("host-saw-this")`)
	err := run(func() {})
	var scriptErr *js.Error
	if !errors.As(err, &scriptErr) {
		t.Fatalf("host got %T %v", err, err)
	}
	if scriptErr.Name != "Error" || !strings.Contains(scriptErr.Cause, "host-saw-this") {
		t.Fatalf("error = %#v", scriptErr)
	}

	bad, _ := core.ComoStr("bad.js", `const =`)
	if err := bad(func() {}); err == nil {
		t.Fatal("syntax error was swallowed")
	}

	ok, ctx := core.ComoStr("ok.js", `globalThis.ok = 1`)
	var evalErr error
	if err := ok(func() {
		evalErr = ctx.Eval(`throw new TypeError("from-eval")`)
		if follow := ctx.Eval(`1 + 1`); follow != nil {
			t.Fatal(follow)
		}
	}); err != nil {
		t.Fatal(err)
	}
	if evalErr == nil || !strings.Contains(evalErr.Error(), "from-eval") {
		t.Fatalf("eval got %v", evalErr)
	}
}

func TestExecutionTimeoutReachesHost(t *testing.T) {
	rt := runtime.NewComoRuntimeWithOptions(&runtime.RuntimeOptions{
		ExecutionTimeout: 50 * time.Millisecond,
		RuntimeInfo:      "Como JavaScript Runtime",
		CanBlock:         true,
	})
	defer rt.Close()

	_, err := rt.Evaluate("loop.js", `while (true) {}`)
	if err == nil {
		t.Fatal("infinite loop did not return an error")
	}
	if !errors.Is(err, runtime.ErrExecutionTimeout) && !strings.Contains(err.Error(), "interrupted") {
		t.Fatalf("timeout got %v", err)
	}
}

func TestValueOwnership(t *testing.T) {
	run, ctx := core.Como("")
	err := run(func() {
		bad, err := ctx.EvalFile("to-string.js", `({ toString() { throw new TypeError("bad toString") } })`)
		if err != nil {
			t.Fatal(err)
		}
		_, err = bad.ToString()
		if err == nil || !strings.Contains(err.Error(), "bad toString") {
			t.Fatalf("toString error = %v", err)
		}
		bad.Free()

		small, err := ctx.EvalFile("small.js", `[1, 2, 3]`)
		if err != nil {
			t.Fatal(err)
		}
		got := ctx.JsToGoValue(small)
		nums, ok := got.([]interface{})
		if !ok || len(nums) != 3 {
			t.Fatalf("array = %#v", got)
		}
		small.Free()

		fn, err := ctx.EvalFunction("zero.js", `() => 7`)
		if err != nil {
			t.Fatal(err)
		}
		if got := fn.Call(); got != int64(7) {
			t.Fatalf("zero-arg call = %#v", got)
		}
		fn.Free()
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestPromiseSettleOnce(t *testing.T) {
	ctx := core.ComoContext()
	boom := ctx.Async(func(async js.Promise) {
		panic("boom")
	})
	global := ctx.GlobalObject()
	defer global.Free()
	global.Set("boom", boom.Promise.Dup())
	if err := ctx.Eval(`globalThis.boom.catch(() => {})`); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 50; i++ {
		n := i
		ctx.Async(func(async js.Promise) {
			async.Resolve(n)
			async.Resolve("again")
			async.Reject("late")
		})
	}
	if err := ctx.Loop(); err != nil {
		t.Fatal(err)
	}
}

// testNatives registers extra host functions before a script in tests/ runs.
// The key is the file name without ".test.ts".
var testNatives = map[string]func(*js.Context){}

func TestTypeScript(t *testing.T) {
	var files []string
	err := filepath.WalkDir("tests", func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() || !strings.HasSuffix(path, ".test.ts") {
			return nil
		}
		files = append(files, path)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	sort.Strings(files)

	for _, file := range files {
		file := file
		name := strings.TrimSuffix(filepath.Base(file), ".test.ts")
		t.Run(name, func(t *testing.T) {
			node.SetExitCode(0)
			abs, err := filepath.Abs(file)
			if err != nil {
				t.Fatal(err)
			}
			encoded, err := json.Marshal(abs)
			if err != nil {
				t.Fatal(err)
			}
			run, ctx := core.ComoStr(name, "await import(\"main\");\nawait import("+string(encoded)+");\n")
			if setup, ok := testNatives[name]; ok {
				setup(ctx)
			}
			if err := run(func() {}); err != nil {
				t.Fatal(err)
			}
			if code := node.ExitCode(); code != 0 {
				t.Fatalf("%s failed with exit code %d", file, code)
			}
		})
	}
}
