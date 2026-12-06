package std

import (
	"context"
	_ "embed"
	"sync/atomic"
	"time"

	"github.com/comoland/como/js"
)

func registerTimers(ctx *js.Context) {
	mod := ctx.NewModule("std:timers.go")
	mod.Export("timeout", func(args js.Arguments) interface{} {
		this := args.GetValue(0)
		callback := this.GetValue("trigger")
		timeout, okIsNumber := this.Get("timeout").(int64)

		if !okIsNumber {
			timeout = 0
		}

		ctx.Ref()
		var cleared atomic.Bool
		var unrefed atomic.Bool
		timerCxt, cancel := context.WithCancel(context.Background())

		cancelTimer := func() {
			if cleared.Swap(true) {
				return
			}
			cancel()
			callback.Free()
			if !unrefed.Load() {
				ctx.UnRef()
			}
		}

		tick := func() {
			if cleared.Load() {
				return
			}
			go func() {
				select {
				case <-timerCxt.Done():
					return
				case <-time.After(time.Duration(timeout) * time.Millisecond):
					if cleared.Load() {
						return
					}

					ctx.Send(func() {
						if cleared.Load() {
							return
						}
						if !callback.IsFunction() {
							return
						}

						callback.Call()
					})

					return
				}
			}()
		}

		tick()
		this.Set("cancel", func(args js.Arguments) interface{} {
			cancelTimer()
			return nil
		})

		this.Set("_unref", func(args js.Arguments) interface{} {
			if cleared.Load() || unrefed.Swap(true) {
				return nil
			}

			ctx.UnRef()
			ctx.OnExit(cancelTimer)
			return nil
		})

		this.Set("_ref", func(args js.Arguments) interface{} {
			if cleared.Load() || !unrefed.Load() {
				return nil
			}

			unrefed.Store(false)
			ctx.Ref()
			return nil
		})

		return ctx.Function(func(args js.Arguments) interface{} {
			tick()
			return nil
		})
	})
}
