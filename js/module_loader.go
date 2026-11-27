package js

/*
	#include "quickjs.h"
	#include "quickjs-libc.h"

	static void *como_get_value_ptr(JSValue val) {
		return JS_VALUE_GET_PTR(val);
	}
*/
import "C"

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/evanw/esbuild/pkg/api"
	"github.com/go-sourcemap/sourcemap"
)

var (
	aliasPrefixRegex = regexp.MustCompile(`^(node:|@)`)
	dirSep           = string(filepath.Separator)
)

type CoreModule struct {
	Path string
	FS   *embed.FS
}

type ModuleLoader struct {
	ctx *Context

	aliases map[string]string
	cache   map[string]string

	sourceMaps  map[string][]byte
	bundleCache map[string]cachedBundle
	moduleDefs  map[string]*C.JSModuleDef

	mu sync.RWMutex
}

func newModuleLoader(ctx *Context) *ModuleLoader {
	return &ModuleLoader{
		ctx:         ctx,
		aliases:     make(map[string]string),
		cache:       make(map[string]string),
		sourceMaps:  make(map[string][]byte),
		bundleCache: make(map[string]cachedBundle),
		moduleDefs:  make(map[string]*C.JSModuleDef),
	}
}

func (ml *ModuleLoader) setModuleDef(filename string, m *C.JSModuleDef) {
	ml.mu.Lock()
	defer ml.mu.Unlock()
	ml.moduleDefs[filename] = m
}

func (ml *ModuleLoader) getModuleDef(filename string) (*C.JSModuleDef, bool) {
	ml.mu.RLock()
	defer ml.mu.RUnlock()
	m, ok := ml.moduleDefs[filename]
	return m, ok
}

// SetModuleExportValue replaces the value bound to a module export on an
// already-instantiated module. It writes through the module's live binding, so
// every importer observes the new value. The module is looked up by its
// normalized filename (the same key the loader used).
//
// Ownership of value is always consumed: JS_SetModuleExport takes ownership on
// both its success and failure paths, and the value is freed here when the
// module cannot be found. Callers must not free value afterwards.
func (ctx *Context) SetModuleExportValue(filename, name string, value Value) bool {
	m, ok := ctx.ModuleLoader.getModuleDef(filename)
	if !ok {
		// Native (.go) modules are pre-registered C modules and never hit the
		// file loader, so fall back to the context module registry.
		ctx.Lock()
		if mod, exists := ctx.modules[filename]; exists {
			m = mod.m
			ok = true
		}
		ctx.Unlock()
	}
	if !ok {
		value.Free()
		return false
	}

	cname := C.CString(name)
	defer C.free(unsafe.Pointer(cname))

	return C.JS_SetModuleExport(ctx.c, m, cname, value.c) == 0
}

func (ml *ModuleLoader) forEachFileDef(fn func(filename string, m *C.JSModuleDef)) {
	ml.mu.RLock()
	defer ml.mu.RUnlock()
	for filename, m := range ml.moduleDefs {
		fn(filename, m)
	}
}

// ReplaceModuleExport sets `name` on the module identified by its normalized
// filename and returns how many modules were updated. value is borrowed: a
// duplicate is made for each target and consumed by JS_SetModuleExport.
//
// If the named module does not declare `name` as a local export — the common
// case for barrel modules that re-export through `export * from './x'` or
// `export { x } from './y'` — QuickJS cannot rewrite the export on the barrel
// directly. The value is then applied to every loaded file module that declares
// the name locally, which is the module whose live binding the barrel namespace
// actually reads. Returns 0 when no module declares the name.
func (ctx *Context) ReplaceModuleExport(filename, name string, value Value) int {
	cname := C.CString(name)
	defer C.free(unsafe.Pointer(cname))

	updated := 0

	if m, ok := ctx.ModuleLoader.getModuleDef(filename); ok {
		if C.JS_SetModuleExport(ctx.c, m, cname, value.Dup().c) == 0 {
			updated++
		}
	} else {
		// Native (.go) modules are pre-registered C modules and never hit the
		// file loader, so fall back to the context module registry.
		ctx.Lock()
		mod, exists := ctx.modules[filename]
		ctx.Unlock()
		if exists && C.JS_SetModuleExport(ctx.c, mod.m, cname, value.Dup().c) == 0 {
			updated++
		}
	}

	if updated == 0 {
		ctx.ModuleLoader.forEachFileDef(func(_ string, m *C.JSModuleDef) {
			if C.JS_SetModuleExport(ctx.c, m, cname, value.Dup().c) == 0 {
				updated++
			}
		})
	}

	return updated
}

func (ml *ModuleLoader) registerAlias(name, alias string) {
	ml.mu.Lock()
	defer ml.mu.Unlock()
	ml.aliases[name] = alias
}

func (ml *ModuleLoader) resolveAlias(moduleName string) (string, bool) {
	ml.mu.RLock()
	defer ml.mu.RUnlock()

	for key, element := range ml.aliases {
		if moduleName == key || strings.HasPrefix(moduleName, key+"/") {
			replacement := strings.Replace(moduleName, key, element, 1)
			return replacement, true
		}
	}

	return "", false
}

func (ml *ModuleLoader) cacheResolved(basename, original, resolved string) {
	ml.mu.Lock()
	defer ml.mu.Unlock()
	ml.cache[basename+original] = resolved
}

func (ml *ModuleLoader) getCached(basename, original string) (string, bool) {
	ml.mu.RLock()
	defer ml.mu.RUnlock()
	val, ok := ml.cache[basename+original]
	return val, ok
}

func (ml *ModuleLoader) addSourceMap(filename string, data []byte) {
	ml.mu.Lock()
	defer ml.mu.Unlock()
	ml.sourceMaps[filename] = data
}

func (ml *ModuleLoader) getSourceMap(filename string) ([]byte, bool) {
	ml.mu.RLock()
	defer ml.mu.RUnlock()
	val, ok := ml.sourceMaps[filename]
	return val, ok
}

type cachedBundle struct {
	code  string
	mtime time.Time
}

func moduleMtime(filename string) time.Time {
	info, err := os.Stat(filename)
	if err != nil {
		return time.Time{}
	}
	return info.ModTime()
}

var (
	readModuleBytes = os.ReadFile
	esbuildBuilds   atomic.Int64
)

func (ml *ModuleLoader) getCachedBundle(filename string) (string, bool) {
	ml.mu.RLock()
	entry, ok := ml.bundleCache[filename]
	ml.mu.RUnlock()
	if !ok || !entry.mtime.Equal(moduleMtime(filename)) {
		return "", false
	}
	return entry.code, true
}

func (ml *ModuleLoader) cacheBundle(filename, code string) {
	ml.mu.Lock()
	defer ml.mu.Unlock()
	ml.bundleCache[filename] = cachedBundle{code: code, mtime: moduleMtime(filename)}
}

func (ml *ModuleLoader) setStackFormatter() {
	ml.ctx.StackFormatter = func(stack string) string {
		lines := strings.Split(stack, "\n")
		result := make([]string, 0, len(lines))

		for _, line := range lines {
			result = append(result, ml.translateStackLine(line))
		}

		return strings.Join(result, "\n")
	}
}

func (ml *ModuleLoader) translateStackLine(line string) string {
	regex := regexp.MustCompile(`(.*?)\((.*):(\d+):(\d+)\)`)
	matches := regex.FindStringSubmatch(line)
	if len(matches) != 5 {
		return line
	}

	_, filename := matches[1], matches[2]
	lineNo, _ := strconv.Atoi(matches[3])
	colNum, _ := strconv.Atoi(matches[4])

	sourcemapData, ok := ml.getSourceMap(filename)
	if !ok {
		return line
	}

	smap, err := sourcemap.Parse(filename, sourcemapData)
	if err != nil {
		return line
	}

	mappedFile, _, mappedLine, col, ok := smap.Source(lineNo, colNum)
	if !ok {
		return line
	}

	return fmt.Sprintf("%s(%s:%d:%d)", matches[1], mappedFile, mappedLine, col+1)
}

//export moduleLoader
func moduleLoader(c *C.JSContext, module_name *C.char, opque unsafe.Pointer) *C.JSModuleDef {
	ctx := GetContextOpaque(c)
	filename := C.GoString(module_name)
	m, err := ctx.LoadModule(filename, 0)
	if err != nil {
		if C.JS_HasException(c) == 0 {
			ctx.Throw(err.Error())
		}
		return nil
	}
	ctx.ModuleLoader.setModuleDef(filename, m)
	return m
}

func fileExists(ctx *Context, filename string) (string, bool) {
	if ctx.FSEmbedder != nil && ctx.FSEmbedder.HasEmbeddings() {
		newFile, err := ctx.FSEmbedder.IsEmbedded(filename)
		if err == nil {
			return newFile, true
		}
	}

	info, err := os.Stat(filename)
	if os.IsNotExist(err) {
		return filename, false
	}

	if err != nil {
		return filename, false
	}

	return filename, !info.IsDir()
}

func (ctx *Context) ResolveFileName(basename string, filename string) string {
	ml := ctx.ModuleLoader

	if resolved, ok := ml.getCached(basename, filename); ok {
		return resolved
	}

	dirname := filepath.Dir(basename)
	resolvedFile := filename

	if val, ok := ml.resolveAlias(filename); ok {
		resolvedFile = ctx.resolveAliasTarget(val, filename)
	} else if strings.HasPrefix(filename, ".") || strings.HasPrefix(filename, "/") {
		resolvedFile = ctx.resolveRelativePath(dirname, filename)
	}

	ml.cacheResolved(basename, filename, resolvedFile)
	return resolvedFile
}

func (ctx *Context) resolveAliasTarget(alias string, originalFilename string) string {
	resolvedFile := alias

	if strings.HasPrefix(alias, ".") {
		cwd, _ := os.Getwd()
		resolvedFile = filepath.Join(cwd, alias)
		resolvedFile, _ = filepath.Abs(resolvedFile)
	} else if strings.HasPrefix(alias, "/") {
		if !filepath.IsAbs(alias) {
			dirname := filepath.Dir(originalFilename)
			resolvedFile = filepath.Join(dirname, alias)
		}

		if filepath.Ext(resolvedFile) == "" {
			resolvedFile = ctx.tryExtensions(resolvedFile)
		}

		resolvedFile, _ = filepath.Abs(resolvedFile)
	} else {
		resolvedFile = alias
	}

	return resolvedFile
}

func (ctx *Context) resolveRelativePath(dirname, filename string) string {
	resolvedFile := filename

	if !filepath.IsAbs(filename) {
		resolvedFile = filepath.Join(dirname, filename)
	}

	if filepath.Ext(resolvedFile) == "" {
		resolvedFile = ctx.tryExtensions(resolvedFile)
	}

	if strings.HasPrefix(filename, ".") || strings.HasPrefix(filename, "/") {
		resolvedFile, _ = filepath.Abs(resolvedFile)
	}

	return resolvedFile
}

func (ctx *Context) tryExtensions(basePath string) string {
	dirs := []string{"", "/index"}
	exts := []string{"ts", "tsx", "js", "mjs", "jsx"}

	for _, dir := range dirs {
		for _, ext := range exts {
			candidate := fmt.Sprintf("%s%s.%s", basePath, dir, ext)
			if name, ok := fileExists(ctx, candidate); ok {
				return name
			}
		}
	}

	return basePath
}

//export moduleNormalizeName
func moduleNormalizeName(c *C.JSContext, base_name *C.char, name *C.char, opque unsafe.Pointer) *C.char {
	ctx := GetContextOpaque(c)
	basename := C.GoString(base_name)
	filename := C.GoString(name)
	resolvedFile := ctx.ResolveFileName(basename, filename)
	return C.CString(resolvedFile)
}

func (ctx *Context) RegisterModuleAlias(name string, alias string) {
	ctx.ModuleLoader.registerAlias(name, alias)
}

func transformPath(p string) string {
	ext := filepath.Ext(p)
	pathWithoutExt := strings.TrimSuffix(p, ext)

	dirToRemove := "js" + dirSep
	pathWithoutJS := strings.Replace(pathWithoutExt, dirToRemove, "", 1)
	pathWithoutJS = filepath.Clean(pathWithoutJS)

	return strings.Replace(pathWithoutJS, "/", ":", 1)
}

func (ctx *Context) RegisterCoreModules(embededFs embed.FS, files map[string]string) {
	fs.WalkDir(embededFs, ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}

		if d.IsDir() {
			return nil
		}

		name := transformPath(path)
		if _, ok := ctx.CoreModules[name]; ok {
			panic(fmt.Sprintf("core module %s already registered at %s", name, path))
		}

		if strings.HasPrefix(name, "node:") {
			nodeName := strings.Replace(name, "node:", "", 1)
			ctx.externals = append(ctx.externals, nodeName)
			ctx.CoreModules[nodeName] = CoreModule{
				Path: path,
				FS:   &embededFs,
			}
		}

		ctx.externals = append(ctx.externals, name)
		ctx.CoreModules[name] = CoreModule{
			Path: path,
			FS:   &embededFs,
		}

		return nil
	})
}

type moduleLoadResult struct {
	code    string
	isEmbed bool
}

func (ctx *Context) LoadModule(filename string, isMain int) (*C.JSModuleDef, error) {
	result, err := ctx.resolveModule(filename)
	if err != nil {
		return nil, err
	}

	codeStr, err := ctx.transformModule(filename, result.code, result.isEmbed)
	if err != nil {
		return nil, err
	}

	m, err := ctx.LoadModuleStr(filename, codeStr, isMain)
	if err != nil {
		return nil, err
	}
	if m == nil {
		return nil, fmt.Errorf("failed to compile module %s", filename)
	}

	return m, nil
}

func (ctx *Context) resolveModule(filename string) (*moduleLoadResult, error) {
	if coreFs, ok := ctx.CoreModules[filename]; ok {
		return ctx.loadCoreModule(filename, coreFs)
	}

	return ctx.loadExternalModule(filename)
}

func (ctx *Context) loadCoreModule(filename string, coreFs CoreModule) (*moduleLoadResult, error) {
	code, err := fs.ReadFile(coreFs.FS, coreFs.Path)
	if err != nil {
		return nil, fmt.Errorf("failed to read core module %s: %w", filename, err)
	}

	if strings.HasSuffix(coreFs.Path, ".ts") {
		ret, err := ctx.transformTypeScript(filename, string(code))
		if err != nil {
			return nil, err
		}

		code = []byte(ret)
	}

	codeStr := string(code)
	if strings.Contains(codeStr, "globalThis.NamedExports") {
		codeStr, err = ctx.processNamedExports(filename, codeStr)
		if err != nil {
			return nil, err
		}
	}

	return &moduleLoadResult{
		code:    codeStr,
		isEmbed: true,
	}, nil
}

func (ctx *Context) loadExternalModule(filename string) (*moduleLoadResult, error) {
	ml := ctx.ModuleLoader

	if code, ok := ml.getCachedBundle(filename); ok {
		return &moduleLoadResult{code: code, isEmbed: false}, nil
	}

	// If the resolved path is a directory, resolve its package.json entry point.
	if info, err := os.Stat(filename); err == nil && info.IsDir() {
		entry, err := resolvePackageEntry(filename)
		if err != nil {
			return nil, fmt.Errorf("failed to read module %s: %w", filename, err)
		}
		return ctx.loadExternalModule(entry)
	}

	var code []byte
	var err error

	if ctx.FSEmbedder != nil {
		code, err = ctx.FSEmbedder.ReadJsFile(filename)
		if err == nil {
			return &moduleLoadResult{code: string(code), isEmbed: true}, nil
		}
	}

	code, err = readModuleBytes(filename)
	if err != nil {
		codeStr, bundleErr := ctx.bundleWithEsbuild(filename)
		if bundleErr != nil {
			return nil, fmt.Errorf("failed to read module %s: %w", filename, err)
		}
		ml.cacheBundle(filename, codeStr)
		return &moduleLoadResult{code: codeStr, isEmbed: false}, nil
	}

	return &moduleLoadResult{code: string(code), isEmbed: false}, nil
}

// packageJsonEntry is a minimal package.json for entry-point resolution.
type packageJsonEntry struct {
	Main    string      `json:"main"`
	Module  string      `json:"module"`
	Exports interface{} `json:"exports"`
	Type    string      `json:"type"`
}

// resolvePackageEntry reads package.json from a directory and resolves the
// entry point file using exports (modern), module, or main fields.
func resolvePackageEntry(dir string) (string, error) {
	pkgPath := filepath.Join(dir, "package.json")
	data, err := os.ReadFile(pkgPath)
	if err != nil {
		return "", err
	}

	var pkg packageJsonEntry
	if err := json.Unmarshal(data, &pkg); err != nil {
		return "", err
	}

	// Prefer the modern "exports" field.
	if pkg.Exports != nil {
		if resolved := resolveExportTarget(pkg.Exports, ".", dir); resolved != "" {
			return resolved, nil
		}
	}

	// Fall back to "module" (ESM), then "main" (CJS).
	if pkg.Module != "" {
		candidate := filepath.Join(dir, pkg.Module)
		if _, err := os.Stat(candidate); err == nil {
			return candidate, nil
		}
	}

	if pkg.Main != "" {
		candidate := filepath.Join(dir, pkg.Main)
		if _, err := os.Stat(candidate); err == nil {
			return candidate, nil
		}
	}

	// Last resort: index files.
	for _, name := range []string{"index.mjs", "index.js", "index.cjs"} {
		candidate := filepath.Join(dir, name)
		if _, err := os.Stat(candidate); err == nil {
			return candidate, nil
		}
	}

	return "", fmt.Errorf("no entry point found in %s", pkgPath)
}

// resolveExportTarget resolves a subpath against the "exports" field of package.json.
func resolveExportTarget(exports interface{}, subpath, dir string) string {
	switch exp := exports.(type) {
	case string:
		candidate := filepath.Join(dir, exp)
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
		return ""
	case map[string]interface{}:
		if hasSubpathKeys(exp) {
			if subpath == "." {
				if rootExp, ok := exp["."]; ok {
					if resolved := resolveExportTarget(rootExp, subpath, dir); resolved != "" {
						return resolved
					}
				}
			}
			if target, ok := exp[subpath]; ok {
				return resolveExportTarget(target, subpath, dir)
			}
			return ""
		}
		preferred := []string{"import", "default", "module", "require", "node"}
		for _, cond := range preferred {
			if target, ok := exp[cond]; ok {
				if resolved := resolveExportTarget(target, subpath, dir); resolved != "" {
					return resolved
				}
			}
		}
		for _, target := range exp {
			if resolved := resolveExportTarget(target, subpath, dir); resolved != "" {
				return resolved
			}
		}
	case []interface{}:
		for _, item := range exp {
			if resolved := resolveExportTarget(item, subpath, dir); resolved != "" {
				return resolved
			}
		}
	}
	return ""
}

func (ctx *Context) bundleWithEsbuild(filename string) (string, error) {
	esbuildBuilds.Add(1)
	result := api.Build(api.BuildOptions{
		EntryPoints:      []string{filename},
		MinifyWhitespace: true,
		MinifySyntax:     true,
		External:         ctx.externals,
		Platform:         api.PlatformNode,
		Define:           map[string]string{"process.env.NODE_ENV": "'production'"},
		Bundle:           true,
		Target:           api.ESNext,
		Format:           api.FormatESModule,
		Write:            false,
		Sourcemap:        api.SourceMapNone,
	})

	if len(result.Errors) > 0 {
		return "", fmt.Errorf("esbuild error: %s in %s", result.Errors[0].Text, filename)
	}

	codeStr := string(result.OutputFiles[0].Contents)

	if strings.Contains(codeStr, "export default ") {
		codeStr, err := ctx.convertCJStoESM(filename, codeStr)
		if err != nil {
			return "", err
		}
		if ctx.FSEmbedder != nil {
			ctx.FSEmbedder.tryToWriteBundleToModulesLib(filename, []byte(codeStr))
		}
		return codeStr, nil
	}

	if ctx.FSEmbedder != nil {
		ctx.FSEmbedder.tryToWriteBundleToModulesLib(filename, []byte(codeStr))
	}

	return codeStr, nil
}

func (ctx *Context) BundleModule(filename string) (string, error) {
	return ctx.bundleWithEsbuild(filename)
}

func (ctx *Context) convertCJStoESM(filename, code string) (string, error) {
	codeStr := strings.Replace(code, "export default ", "var _COMO_EXPORT = ", 1)
	contents := fmt.Sprintf(`
		%s

		globalThis["modules_exports"] = globalThis["modules_exports"] ?? {};
		globalThis["modules_exports"]['%s'] = _COMO_EXPORT;
	`, codeStr, filename)

	trans := api.Transform(contents, api.TransformOptions{
		Loader:           api.LoaderTSX,
		Sourcemap:        api.SourceMapNone,
		Target:           api.ESNext,
		Format:           api.FormatCommonJS,
		Sourcefile:       filename,
		JSX:              api.JSXAutomatic,
		MinifyWhitespace: true,
		MinifySyntax:     true,
	})

	if len(trans.Errors) > 0 {
		return "", fmt.Errorf("transform error (convertCJStoESM): %s in %s", trans.Errors[0].Text, filename)
	}

	codeStr = string(trans.Code)

	fn, err := ctx.EvalFunction(filename, fmt.Sprintf(`() => {
		%s

		return Object.keys(_COMO_EXPORT)
	};`, codeStr))
	if err != nil {
		return "", err
	}
	defer fn.Free()

	ret, ok := fn.Call().([]interface{})
	if !ok {
		return "", fmt.Errorf("failed to get module exports (convertCJStoESM): %s in %s", filename)
	}

	var nStr strings.Builder
	nStr.WriteString("export default _COMO_EXPORT;")
	for _, plugin := range ret {
		name := plugin.(string)
		if name == "default" {
			fmt.Fprintf(&nStr, "export var %s = _COMO_EXPORT['%s'];", name, name)
		} else {
			fmt.Fprintf(&nStr, "export var %s = _COMO_EXPORT['%s'];", name, name)
		}
	}

	ctx.externals = append(ctx.externals, filename)
	return codeStr + nStr.String(), nil
}

func (ctx *Context) transformModule(filename, code string, isEmbed bool) (string, error) {
	// filepath.Ext("app.mod.ts") is ".ts", not ".mod.ts" — match suffix like the old loader.
	// Bundle only when not served from embed (same as old !resolvedFromEmded).
	if (strings.HasSuffix(filename, ".mod.ts") || filepath.Base(filename) == "mod.ts") && !isEmbed {
		return ctx.bundleModTs(filename)
	}

	ext := filepath.Ext(filename)

	switch ext {
	case ".go":
		ctx.externals = append(ctx.externals, filename)
		return code, nil
	case ".json":
		return ctx.transformJSON(code, filename)
	case ".txt", ".svg":
		return ctx.transformTextAsset(code, filename, ext)
	case ".css":
		return `export default {}`, nil
	case ".ts", ".tsx", ".jsx":
		return ctx.transformTypeScript(filename, code)
	default:
		return ctx.wrapModule(filename, code, isEmbed)
	}
}

func (ctx *Context) bundleModTs(filename string) (string, error) {
	result := api.Build(api.BuildOptions{
		EntryPoints: []string{filename},
		External:    ctx.externals,
		Platform:    api.PlatformBrowser,
		Define:      map[string]string{"process.env.NODE_ENV": "'production'"},
		Bundle:      true,
		Target:      api.ESNext,
		Format:      api.FormatESModule,
	})

	if len(result.Errors) > 0 {
		return "", fmt.Errorf("esbuild error (bundleModTs): %s in %s", result.Errors[0].Text, filename)
	}

	content := result.OutputFiles[0].Contents
	ctx.FSEmbedder.tryToWriteBundleToModulesLib(filename, content)
	return string(content), nil
}

func (ctx *Context) transformJSON(code, filename string) (string, error) {
	result := api.Transform(code, api.TransformOptions{
		Loader:     api.LoaderJSON,
		Sourcemap:  api.SourceMapNone,
		Target:     api.ESNext,
		Format:     api.FormatESModule,
		Sourcefile: filename,
	})

	if len(result.Errors) > 0 {
		return "", fmt.Errorf("transform error (transformJSON): %s in %s", result.Errors[0].Text, filename)
	}

	return string(result.Code), nil
}

func (ctx *Context) transformTextAsset(code, filename, ext string) (string, error) {
	loader := api.LoaderText
	if ext == ".svg" {
		loader = api.LoaderText
	}

	result := api.Transform(code, api.TransformOptions{
		Loader:     loader,
		Sourcemap:  api.SourceMapNone,
		Target:     api.ESNext,
		Format:     api.FormatESModule,
		Sourcefile: filename,
	})

	if len(result.Errors) > 0 {
		return "", fmt.Errorf("transform error (transformTextAsset): %s in %s", result.Errors[0].Text, filename)
	}

	return string(result.Code), nil
}

func (ctx *Context) transformTypeScript(filename, code string) (string, error) {
	loader := api.LoaderTS
	if strings.HasSuffix(filename, ".tsx") {
		loader = api.LoaderTSX
	}

	result := api.Transform(code, api.TransformOptions{
		Loader:     loader,
		Sourcemap:  api.SourceMapExternal,
		Target:     api.ESNext,
		Format:     api.FormatDefault,
		Sourcefile: filename,
		JSX:        api.JSXAutomatic,
	})

	if len(result.Errors) > 0 {
		return "", fmt.Errorf("transform error (transformTypeScript): %s in %s", result.Errors[0].Text, filename)
	}

	ctx.ModuleLoader.addSourceMap(filename, result.Map)

	if _, ok := ctx.CoreModules[filename]; !ok {
		return `const { createModule } = await import("module");const module = createModule(import.meta.filename, globalThis.module); globalThis.module = module; const exports = module.exports; const require = module.require;` + string(result.Code), nil
	}

	return string(result.Code), nil
}

func (ctx *Context) processNamedExports(filename, code string) (string, error) {
	v, err := ctx.EvalModule(filename, code)
	if err != nil {
		return "", err
	}
	defer v.Free()

	global := ctx.GlobalObject()
	defer global.Free()

	exp, ok := global.Get("NamedExports").(map[string]interface{})
	if !ok {
		return code, nil
	}

	var nStr strings.Builder
	nStr.WriteString("\n")
	for name := range exp {
		fmt.Fprintf(&nStr, "export var %s = _exports['%s'] \n", name, name)
	}

	global.Set("NamedExports", nil)
	return code + nStr.String(), nil
}

func (ctx *Context) wrapModule(filename, code string, isEmbed bool) (string, error) {
	if _, ok := ctx.CoreModules[filename]; ok {
		return code, nil
	}

	moduleWrapper := `const { createModule } = await import("module");const module = createModule(import.meta.filename, globalThis.module); globalThis.module = module; const exports = module.exports; const require = module.require;`
	return moduleWrapper + code, nil
}

func (ctx *Context) LoadModuleStr(filename string, codeStr string, isMain int) (*C.JSModuleDef, error) {
	evalType := C.JS_EVAL_TYPE_MODULE | C.JS_EVAL_FLAG_COMPILE_ONLY
	val := evalFile(ctx.c, filename, codeStr, evalType)
	if isException(val) {
		return nil, fmt.Errorf("failed to compile module %s", filename)
	}

	r := C.como_get_value_ptr(val)
	m := (*C.JSModuleDef)(unsafe.Pointer(r))

	if m != nil {
		C.js_module_set_import_meta(ctx.c, val, 1, C.int(isMain))
	}

	meta_obj := ctx.Value(C.JS_GetImportMeta(ctx.c, m))
	defer meta_obj.Free()

	dirname := filepath.Dir(filename)
	meta_obj.Set("dir", dirname)
	meta_obj.Set("dirname", dirname)
	meta_obj.Set("filename", filename)

	if isMain == 1 {
		ctx.ModuleLoader.setStackFormatter()
		v := C.JS_EvalFunction(ctx.c, val)
		defer ctx.FreeValue(v)
		if C.JS_IsException(v) == 1 {
			return m, ctx.readException()
		}
		if C.JS_IsObject(v) == 1 && C.JS_PromiseState(ctx.c, v) == C.JS_PROMISE_REJECTED {
			reason := ctx.Value(C.JS_PromiseResult(ctx.c, v))
			defer reason.Free()
			if err, ok := reason.Error().(*Error); ok && err != nil {
				return m, err
			}
			return m, &Error{Name: "Error", Cause: reason.String()}
		}
	} else {
		defer ctx.FreeValue(val)
	}

	return m, nil
}

func (ctx *Context) LoadMainModule(filename string) (*C.JSModuleDef, error) {
	return ctx.LoadModule(filename, 1)
}

func (ctx *Context) LoadMainModuleString(filename string, code string) (*C.JSModuleDef, error) {
	result, err := ctx.transformModule(filename, code, false)
	if err != nil {
		return nil, fmt.Errorf("failed to load main module %s: %s", filename, err.Error())
	}
	return ctx.LoadModuleStr(filename, result, 1)
}
