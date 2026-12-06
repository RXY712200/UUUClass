from PIL import Image
import sys
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGBA")
sizes = [(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)]
base = im.resize((256,256), Image.LANCZOS)
base.save(out, format="ICO", sizes=sizes)
print("ico saved", out, base.size)
