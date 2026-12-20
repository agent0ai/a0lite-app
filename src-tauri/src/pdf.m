#import <AppKit/AppKit.h>

unsigned pdf_preview(const char *path, unsigned number, const char *dest) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
        CGPDFDocumentRef doc = CGPDFDocumentCreateWithURL((__bridge CFURLRef)url);
        if (!doc) return 0;
        CGPDFPageRef page = CGPDFDocumentGetPage(doc, number);
        unsigned count = 0;
        if (page) {
            CGRect box = CGPDFPageGetBoxRect(page, kCGPDFCropBox);
            if (CGPDFPageGetRotationAngle(page) % 180) box.size = CGSizeMake(box.size.height, box.size.width);
            CGFloat scale = 1800 / MAX(box.size.width, box.size.height);
            CGRect rect = CGRectMake(0, 0, ceil(box.size.width * scale), ceil(box.size.height * scale));
            if (rect.size.width >= 1 && rect.size.height >= 1 && rect.size.width <= 1801 && rect.size.height <= 1801) {
                CGColorSpaceRef rgb = CGColorSpaceCreateDeviceRGB();
                CGContextRef ctx = CGBitmapContextCreate(NULL, rect.size.width, rect.size.height, 8, 0, rgb, kCGImageAlphaNoneSkipLast);
                CGColorSpaceRelease(rgb);
                if (ctx) {
                    CGContextSetRGBFillColor(ctx, 1, 1, 1, 1);
                    CGContextFillRect(ctx, rect);
                    CGContextConcatCTM(ctx, CGPDFPageGetDrawingTransform(page, kCGPDFCropBox, rect, 0, true));
                    CGContextDrawPDFPage(ctx, page);
                    CGImageRef image = CGBitmapContextCreateImage(ctx);
                    if (image) {
                        NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithCGImage:image];
                        NSData *png = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
                        if ([png writeToFile:[NSString stringWithUTF8String:dest] atomically:NO])
                            count = (unsigned)CGPDFDocumentGetNumberOfPages(doc);
                        CGImageRelease(image);
                    }
                    CGContextRelease(ctx);
                }
            }
        }
        CGPDFDocumentRelease(doc);
        return count;
    }
}
