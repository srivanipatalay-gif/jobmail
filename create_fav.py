from PIL import Image, ImageDraw

size = 512
img = Image.new('RGBA', (size, size), (0,0,0,0))
d = ImageDraw.Draw(img)

# Colors
dark = (15,52,96,255)
light = (109,213,250,255)
white = (255,255,255,255)

# Draw rounded badge
pad = 40
d.rounded_rectangle([pad, pad, size-pad, size-pad], radius=92, fill=dark)

# Envelope body
env_w = 344
env_h = 176
env_x = (size - env_w)//2
env_y = 172
d.rounded_rectangle([env_x, env_y, env_x + env_w, env_y + env_h], radius=10, fill=white)

# Envelope flap (triangle)
flap_top = env_y - 60
flap = [(env_x, env_y), (env_x + env_w//2, flap_top), (env_x + env_w, env_y)]
d.polygon(flap, fill=white)

# subtle inner shadow line
shadow = [(env_x+12, env_y+8), (env_x + env_w//2, flap_top+10), (env_x+env_w-12, env_y+8)]
d.polygon(shadow, fill=(0,0,0,30))

# Lightning (simple)
lx = env_x + env_w - 80
ly = env_y + 30
lightning = [(lx, ly), (lx+28, ly), (lx+6, ly+48), (lx+36, ly+48), (lx-6, ly+110), (lx+6, ly+60), (lx-8, ly+60)]
d.polygon(lightning, fill=light)

# Save files
img.save(r'Frontend\\assets\\favicon-512.png')
img.resize((48,48), Image.LANCZOS).save(r'Frontend\\assets\\favicon-48.png')
img.resize((32,32), Image.LANCZOS).save(r'Frontend\\assets\\favicon-32.png')
print('PNGS_CREATED')
