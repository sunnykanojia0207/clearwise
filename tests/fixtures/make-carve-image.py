"""Builds a small disk image with known files at known offsets, for the carving test.

Usage: python tests/fixtures/make-carve-image.py <out.img> <out.json>
Writes the image and a JSON list of {offset, length, ext} the carver must find.
"""
import io, json, os, random, sys, struct, zipfile
from PIL import Image

random.seed(7)
out_img, out_json = sys.argv[1], sys.argv[2]

def jpeg():
    im = Image.new('RGB', (320, 240))
    for x in range(0, 320, 8):
        for y in range(0, 240, 8):
            im.paste((random.randrange(256), random.randrange(256), random.randrange(256)), (x, y, x + 8, y + 8))
    b = io.BytesIO()
    exif = Image.Exif(); exif[0x0132] = '2024:05:17 10:20:30'
    im.save(b, 'JPEG', quality=90, exif=exif.tobytes())
    return b.getvalue()

def png():
    im = Image.new('RGBA', (200, 150), (10, 120, 220, 255))
    for _ in range(3000):
        im.putpixel((random.randrange(200), random.randrange(150)), (random.randrange(256), 0, 0, 255))
    b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()

def pdf():
    im = Image.new('RGB', (400, 300), (255, 255, 255))
    b = io.BytesIO(); im.save(b, 'PDF'); return b.getvalue()

def docx():
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<Types/>')
        z.writestr('word/document.xml', '<w:document>' + ' '.join(os.urandom(6).hex() for _ in range(900)) + '</w:document>')
    return b.getvalue()

def zipf():
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w', zipfile.ZIP_STORED) as z:
        z.writestr('notes.txt', os.urandom(9000))
    return b.getvalue()

def mp4():
    def box(t, payload): return struct.pack('>I', 8 + len(payload)) + t + payload
    ftyp = box(b'ftyp', b'isom' + struct.pack('>I', 512) + b'isomiso2mp41')
    moov = box(b'moov', box(b'mvhd', b'\0' * 100))
    mdat = box(b'mdat', os.urandom(30000))
    return ftyp + moov + mdat

files = [('jpg', jpeg()), ('png', png()), ('pdf', pdf()), ('docx', docx()), ('zip', zipf()), ('mp4', mp4())]
img = bytearray(os.urandom(64 * 1024))
expected = []
for ext, data in files:
    # Place each file on a 4 KB boundary after some junk.
    pad = (-len(img)) % 4096
    img += os.urandom(pad)
    expected.append({'offset': len(img), 'length': len(data), 'ext': ext})
    img += data
    img += os.urandom(4096 * 3 + random.randrange(4096))
img += os.urandom((-len(img)) % 4096)
open(out_img, 'wb').write(img)
json.dump(expected, open(out_json, 'w'))
print(len(img), expected)
