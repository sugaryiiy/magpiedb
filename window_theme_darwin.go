//go:build (desktop || bindings) && darwin

package main

/*
#cgo LDFLAGS: -framework Cocoa
void dbx_set_window_theme(int theme);
void dbx_observe_window_top_inset(void);
*/
import "C"

import (
	"context"
	"sync/atomic"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

var insetApp atomic.Pointer[App]

func observeWindowTopInset(app *App) {
	insetApp.Store(app)
	C.dbx_observe_window_top_inset()
}

//export dbxWindowTopInsetChanged
func dbxWindowTopInsetChanged(inset C.int) {
	app := insetApp.Load()
	if app != nil && app.windowTopInset.Swap(int32(inset)) != int32(inset) && app.frontendReady.Load() {
		runtime.EventsEmit(app.ctx, "dbx-window-inset-changed")
	}
}

// Wails v2's macOS WindowSet*Theme methods are empty. Apply the Cocoa
// appearance on the main queue instead, including native dialogs and menus.
func setWindowTheme(_ context.Context, mode string) {
	var theme C.int
	switch mode {
	case "light":
		theme = 1
	case "dark":
		theme = 2
	}
	C.dbx_set_window_theme(theme)
}
