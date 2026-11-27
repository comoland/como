package std

import (
	_ "embed"
	"fmt"
	"math"
	"os/exec"
	"strings"
	"sync"

	"github.com/comoland/como/js"
)

// ExecConfig holds configuration for the exec module.
type ExecConfig struct {
	// AllowedCommands is a whitelist of command names that can be executed.
	// If nil or empty, all commands are allowed (use with caution).
	// Example: map[string]bool{"ls": true, "echo": true, "cat": true}
	AllowedCommands map[string]bool
}

var execConfig ExecConfig

// ConfigureExec allows customization of command execution security.
// Call this before registerExec during runtime initialization.
//
// Example — whitelist specific commands:
//
//	std.ConfigureExec(std.ExecConfig{
//	    AllowedCommands: map[string]bool{"ls": true, "cat": true, "echo": true},
//	})
//
// Example — allow all commands (default behavior):
//
//	std.ConfigureExec(std.ExecConfig{})
func ConfigureExec(cfg ExecConfig) {
	execConfig = cfg
}

func registerExec(ctx *js.Context) {
	mod := ctx.NewModule("std:exec.go")
	var exp = map[string]any{}

	// Command
	// Note: Go's exec.Command does NOT invoke a shell. It calls syscall.Exec
	// directly, so shell metacharacters (;, |, &&, $(), etc.) are harmless
	// and passed as literal arguments. The real risks are:
	//   1. Arbitrary binary execution (e.g., /bin/rm -rf /)
	//   2. Environment variable injection
	exp["command"] = func(args js.Arguments) interface{} {
		command := args.GetString(0)

		// SECURITY: Validate command is not empty
		if command == "" {
			return ctx.Throw("Command must not be empty")
		}

		// SECURITY: Check against allowed commands whitelist if configured
		if len(execConfig.AllowedCommands) > 0 && !commandAllowed(command) {
			return ctx.Throw(fmt.Sprintf("Command not allowed: '%s'. Allowed: %v", command, getMapKeys(execConfig.AllowedCommands)))
		}

		var cmdArgs []string
		err := args.GetMap(1, &cmdArgs)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		cmd := exec.Command(command, cmdArgs...)
		var methods = map[string]any{}
		completed := make(chan struct{})

		methods["env"] = func(args js.Arguments) any {
			var env []string
			err := args.GetMap(0, &env)
			if err != nil {
				return ctx.Throw(err.Error())
			}

			// SECURITY: Validate environment variable names
			// Prevents injection via crafted variable names
			for _, envStr := range env {
				eqIdx := strings.Index(envStr, "=")
				if eqIdx <= 0 {
					return ctx.Throw("TypeError: environment entry must be NAME=value")
				}
				key := envStr[:eqIdx]
				if !isValidEnvName(key) {
					return ctx.Throw(fmt.Sprintf("Invalid environment variable name: '%s'", key))
				}
			}

			cmd.Env = env
			return methods
		}

		methods["stdout"] = func(args js.Arguments) any {
			writer := ctx.Writer(args.GetValue(0))
			cmd.Stdout = writer
			promise := ctx.Async(func(async js.Promise) {
				<-completed
				async.Resolve(nil)
			})

			promise.Finally(func(args js.Arguments) interface{} {
				writer.Close()
				return nil
			})

			return promise
		}

		methods["stderr"] = func(args js.Arguments) any {
			writer := ctx.Writer(args.GetValue(0))
			cmd.Stderr = writer
			promise := ctx.Async(func(async js.Promise) {
				<-completed
				async.Resolve(nil)
			})

			promise.Finally(func(args js.Arguments) interface{} {
				writer.Close()
				return nil
			})

			return promise
		}

		var once sync.Once
		safeClose := func(ch chan struct{}) {
			once.Do(func() {
				close(ch)
			})
		}

		methods["run"] = func(args js.Arguments) any {
			if err := cmd.Start(); err != nil {
				safeClose(completed)
				return ctx.Throw(err.Error())
			}

			return ctx.Async(func(async js.Promise) {
				err := cmd.Wait()
				safeClose(completed)
				if err != nil {
					if exitErr, ok := err.(*exec.ExitError); ok {
						// Return an object with the exit code instead of just a string
						async.Reject(map[string]any{
							"message": exitErr.Error(),
							"code":    exitErr.ExitCode(),
						})
					} else {
						async.Reject(err.Error())
					}
					return
				}
				async.Resolve(nil)
			})
		}

		methods["kill"] = func(args js.Arguments) interface{} {
			if cmd.Process != nil {
				err := cmd.Process.Kill()
				if err != nil {
					return ctx.Error(err.Error())
				}
			}
			return nil
		}

		methods["info"] = func(args js.Arguments) interface{} {
			return map[string]interface{}{
				"path": cmd.Path,
				"args": cmd.Args,
				"dir":  cmd.Dir,
			}
		}

		return methods
	}

	mod.Exports(exp)
	mod.Export("default", exp)

	mod.Export("configure", func(args js.Arguments) interface{} {
		var names []string
		if args.Len() > 0 {
			if err := args.GetMap(0, &names); err != nil {
				return ctx.Throw(err.Error())
			}
		}
		if len(names) == 0 {
			execConfig.AllowedCommands = nil
			return nil
		}
		allowed := make(map[string]bool, len(names))
		for _, name := range names {
			allowed[name] = true
		}
		execConfig.AllowedCommands = allowed
		return nil
	})

	// Returns a value encoding/json rejects, so tests can hit GoToJSValue's fallback.
	mod.Export("unsupported", func(args js.Arguments) interface{} {
		return struct{ N float64 }{N: math.NaN()}
	})
}

// isValidEnvName checks if an environment variable name is safe.
// Valid names: alphanumeric + underscore, not starting with a digit.
func isValidEnvName(name string) bool {
	if len(name) == 0 {
		return false
	}
	for i, ch := range name {
		if ch == '_' || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') {
			continue
		}
		if ch >= '0' && ch <= '9' && i > 0 {
			continue
		}
		return false
	}
	return true
}

func commandAllowed(command string) bool {
	if execConfig.AllowedCommands[command] {
		return true
	}
	if strings.Contains(command, "/") {
		return false
	}
	resolved, err := exec.LookPath(command)
	if err != nil {
		return false
	}
	return execConfig.AllowedCommands[resolved]
}

func getMapKeys(m map[string]bool) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	return keys
}
