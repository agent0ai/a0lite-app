#import <AppKit/AppKit.h>

@interface AttachmentSource : NSObject <NSDraggingSource>
@end
@implementation AttachmentSource
- (NSDragOperation)draggingSession:(NSDraggingSession *)session
    sourceOperationMaskForDraggingContext:(NSDraggingContext)context {
    return NSDragOperationCopy;
}
@end

bool drag_attachment(void *handle, const char *path) {
    if (!(NSEvent.pressedMouseButtons & 1)) return false;
    NSWindow *window = (__bridge NSWindow *)handle;
    NSView *view = window.contentView;
    NSPoint location = window.mouseLocationOutsideOfEventStream;
    NSEvent *event = [NSEvent mouseEventWithType:NSEventTypeLeftMouseDragged
        location:location modifierFlags:NSEvent.modifierFlags timestamp:NSProcessInfo.processInfo.systemUptime
        windowNumber:window.windowNumber context:nil eventNumber:0 clickCount:1 pressure:1];
    NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
    NSDraggingItem *item = [[NSDraggingItem alloc] initWithPasteboardWriter:url];
    NSPoint p = [view convertPoint:location fromView:nil];
    [item setDraggingFrame:NSMakeRect(p.x - 16, p.y - 16, 32, 32)
        contents:[NSWorkspace.sharedWorkspace iconForFile:url.path]];
    static AttachmentSource *source;
    if (!source) source = [AttachmentSource new];
    return [view beginDraggingSessionWithItems:@[item] event:event source:source] != nil;
}
