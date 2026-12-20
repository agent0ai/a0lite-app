// Run by /usr/bin/osascript on macOS. Prefer file references over pasted pixels.
ObjC.import('AppKit');
function run([destination]) {
  const board = $.NSPasteboard.generalPasteboard;
  const urls = board.readObjectsForClassesOptions([$.NSURL], {[ObjC.unwrap($.NSPasteboardURLReadingFileURLsOnlyKey)]: true});
  const files = [];
  for (let i = 0; i < urls.count; i++) {
    const url = urls.objectAtIndex(i);
    if (url.isFileURL) files.push(ObjC.unwrap(url.path));
  }
  if (files.length) return JSON.stringify({files});
  const images = board.readObjectsForClassesOptions([$.NSImage], {});
  if (images.count) {
    const image = $.NSBitmapImageRep.imageRepWithData(images.firstObject.TIFFRepresentation);
    const png = image.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, {});
    if (!png.writeToFileAtomically(destination, true)) throw Error('Could not save screenshot');
    return JSON.stringify({files: [destination]});
  }
  return JSON.stringify({text: ObjC.unwrap(board.stringForType($.NSPasteboardTypeString)) || ''});
}
