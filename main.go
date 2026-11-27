package main

import (
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"os"

	"github.com/comoland/como/core"
	"github.com/comoland/como/lib/node"
)

//go:embed public
var files embed.FS

func main() {
	flag.Parse()
	filename := flag.Arg(0)
	encoded, err := json.Marshal(filename)
	if err != nil {
		panic(err)
	}

	Loop, _ := core.ComoStr("runner", `
		const { handleError } = await import("main");
		try {
			await import(`+string(encoded)+`);
		} catch (e) {
		 	await handleError(e)
			process.exit(1)
		}
	`)

	if err := Loop(func() {}); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if code := node.ExitCode(); code != 0 {
		os.Exit(code)
	}
}
