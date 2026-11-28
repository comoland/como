package como

import (
	"runtime"
	"testing"
	"time"

	"github.com/comoland/como/js"
)

func TestLoadFailedBootDoesNotCrash(t *testing.T) {
	runtime.LockOSThread()
	rt := js.NewRuntime()
	ctx := rt.NewContext()
	defer ctx.Free()

	err := load(ctx, "1", true, "worker.js")
	if err == nil {
		t.Fatal("expected boot import to fail")
	}
}

func TestMailboxStopsWhenDoneCloses(t *testing.T) {
	ch := make(chan interface{})
	done := make(chan struct{})
	send := newMailbox(func() chan interface{} { return ch }, done)

	finished := make(chan struct{})
	go func() {
		send(func() {})
		close(finished)
	}()

	time.Sleep(20 * time.Millisecond)
	close(done)

	select {
	case <-finished:
	case <-time.After(time.Second):
		t.Fatal("mailbox blocked after done closed")
	}
}
