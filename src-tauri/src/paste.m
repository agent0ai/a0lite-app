#import <AppKit/AppKit.h>
#include <string.h>

// Read in the foreground app, not an osascript subprocess. Finder can offer
// both the original file and a rendered preview of its contents.
static NSDictionary *clipboard(NSString *destination) {
    NSPasteboard *board = NSPasteboard.generalPasteboard;
    NSArray *urls = [board readObjectsForClasses:@[NSURL.class]
        options:@{NSPasteboardURLReadingFileURLsOnlyKey: @YES}];
    NSMutableArray *files = [NSMutableArray array];
    for (NSURL *url in urls) {
        if (url.isFileURL && url.path) [files addObject:url.path];
    }
    if (files.count) return @{@"files": files};

    NSData *png = [board dataForType:NSPasteboardTypePNG];
    if (!png.length) {
        NSImage *image = [[NSImage alloc] initWithPasteboard:board];
        if (image) {
            NSData *tiff = image.TIFFRepresentation;
            NSBitmapImageRep *bitmap = tiff ? [NSBitmapImageRep imageRepWithData:tiff] : nil;
            png = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
            if (!png.length) return nil;
        }
    }
    if (png.length) {
        if (![png writeToFile:destination options:NSDataWritingWithoutOverwriting error:nil]) return nil;
        return @{@"files": @[destination]};
    }
    return @{@"text": [board stringForType:NSPasteboardTypeString] ?: @""};
}

char *paste_clipboard(const char *path) {
    @autoreleasepool {
        NSDictionary *result = clipboard([NSString stringWithUTF8String:path]);
        if (!result) return NULL;
        NSData *data = [NSJSONSerialization dataWithJSONObject:result options:0 error:nil];
        return data ? strndup(data.bytes, data.length) : NULL;
    }
}
