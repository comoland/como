package web

import (
	"github.com/comoland/como/js"
	"github.com/comoland/como/lib/web/url"
)

func Register(ctx *js.Context) {
	registerBlob(ctx)
	registerFormData(ctx)
	registerTextEncoder(ctx)
	registerRequest(ctx)
	registerFetch(ctx)
	registerCrypto(ctx)
	url.Register(ctx)
}
