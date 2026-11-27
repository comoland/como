package js

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestEsbuildFallbackIsCachedUntilTheFileChanges(t *testing.T) {
	dir := t.TempDir()
	entry := filepath.Join(dir, "entry.js")
	if err := os.WriteFile(entry, []byte("export const n = 1\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	original := readModuleBytes
	readModuleBytes = func(string) ([]byte, error) {
		return nil, os.ErrNotExist
	}
	t.Cleanup(func() { readModuleBytes = original })

	rt := NewRuntime()
	ctx := rt.NewContext()

	before := esbuildBuilds.Load()
	first, err := ctx.loadExternalModule(entry)
	if err != nil {
		t.Fatal(err)
	}
	second, err := ctx.loadExternalModule(entry)
	if err != nil {
		t.Fatal(err)
	}
	if first.code == "" || first.code != second.code {
		t.Fatalf("cached bundle mismatch: %q vs %q", first.code, second.code)
	}
	if got := esbuildBuilds.Load() - before; got != 1 {
		t.Fatalf("esbuild ran %d times, want 1", got)
	}

	later := time.Now().Add(2 * time.Second)
	if err := os.Chtimes(entry, later, later); err != nil {
		t.Fatal(err)
	}
	if _, err := ctx.loadExternalModule(entry); err != nil {
		t.Fatal(err)
	}
	if got := esbuildBuilds.Load() - before; got != 2 {
		t.Fatalf("esbuild ran %d times after the file changed, want 2", got)
	}
}
