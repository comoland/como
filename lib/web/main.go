package web

import (
	"github.com/comoland/como/js"
)

func Register(ctx *js.Context) {
	registerBlob(ctx)
	registerFormData(ctx)
	registerURL(ctx)
	registerTextEncoder(ctx)
	registerRequest(ctx)
	registerResponse(ctx)
	registerFetch(ctx)
	registerCrypto(ctx)
}
