package main

import (
	"embed"
	"encoding/json"
	"flag"

	"github.com/comoland/como/core"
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

	// em := ctx.Embedder(files)
	// em.SetModulesLib("public")

	Loop(func() {})
}
