//go:build (desktop || bindings) && darwin

#import <Cocoa/Cocoa.h>

void dbxWindowTopInsetChanged(int inset);

// WKWebView reports a zero CSS safe-area inset under a transparent title bar.
// Screen coordinates use a bottom-left origin. macOS usually excludes the
// camera housing from the full-screen frame already, so count only overlap.
static void dbx_measure_top_inset(NSWindow *window) {
    NSRect content = window.contentView.frame;
    CGFloat inset = MAX(0, NSMaxY(content) - NSMaxY(window.contentLayoutRect));
    if (@available(macOS 12.0, *)) {
        NSScreen *screen = window.screen;
        if (screen && screen.safeAreaInsets.top > 0) {
            CGFloat safeTop = NSMaxY(screen.frame) - screen.safeAreaInsets.top;
            CGFloat contentTop = NSMaxY([window convertRectToScreen:content]);
            inset = MAX(inset, contentTop - safeTop);
        }
    }
    dbxWindowTopInsetChanged((int)ceil(inset));
}

void dbx_observe_window_top_inset(void) {
    dispatch_async(dispatch_get_main_queue(), ^{
        for (NSWindow *window in NSApp.windows) {
            if (!(window.styleMask & NSWindowStyleMaskFullSizeContentView) ||
                !window.titlebarAppearsTransparent || !window.canBecomeMainWindow) continue;
            // The Wails main window lives for the lifetime of the application.
            NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
            for (NSNotificationName name in @[NSWindowDidResizeNotification, NSWindowDidMoveNotification,
                    NSWindowDidChangeScreenNotification, NSWindowDidEnterFullScreenNotification,
                    NSWindowDidExitFullScreenNotification]) {
                [center addObserverForName:name object:window queue:nil usingBlock:^(NSNotification *note) {
                    dbx_measure_top_inset(note.object);
                }];
            }
            dbx_measure_top_inset(window);
            break;
        }
    });
}

void dbx_set_window_theme(int theme) {
    dispatch_async(dispatch_get_main_queue(), ^{
        NSAppearance *appearance = nil;
        if (theme == 1) {
            appearance = [NSAppearance appearanceNamed:NSAppearanceNameAqua];
        } else if (theme == 2) {
            appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
        }
        // nil restores live system appearance rather than fixing the current
        // system color, so subsequent macOS theme changes continue to apply.
        [NSApp setAppearance:appearance];
    });
}
