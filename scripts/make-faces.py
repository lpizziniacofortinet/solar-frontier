"""
Cuts the portraits in images/characters down to the faces that the radio shows, in src/assets/faces.
Plain paper behind a head becomes the dark of a screen. The drawings themselves are left as they are.
Needs Pillow. Run from the project's folder: python3 scripts/make-faces.py [folder with the pictures] [only these faces]
"""
import glob, os, sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

SOURCE = sys.argv[1] if len(sys.argv) > 1 else 'images/characters'
OUT = 'src/assets/faces'
SIZE = 288
# Name in the game: part of the file name, left, top and size of the cut in 500ths of the picture's width, and the paper
# behind it: True, False for a picture with a place behind the head, or 'pale' for a head that is itself nearly as light as the paper.
FACES = {
    'pirate-a': ('Female_space_pirate_portrait', 185, 5, 215, False),
    'pirate-b': ('Space_pirate_face_portrait', 135, 0, 240, True),
    'police-a': ('Female_space_police_agent_portrait', 160, 8, 225, True),
    'police-b': ('Male_space_police_agent_portrait', 120, 5, 230, True),
    'pilot-a': ('Female_space_privateer_portrait', 170, 3, 205, True),
    'pilot-b': ('Male_space_privateer_face_portrait', 145, 0, 230, True),
    'docker-a': ('Female_spaceport_docker_portrait', 165, 5, 200, False),
    'docker-b': ('Spaceport_docker_face_portrait_02', 140, 0, 235, True),
    'tower-a': ('Female_spaceport_tower_controlle', 135, 0, 225, False),
    'tower-b': ('Man_controlling_spaceport_tower', 125, 0, 235, True),
    'officer-a': ('Officer_face_portrait', 150, 5, 230, False),
    'officer-b': ('Male_space_officer_portrait', 145, 2, 240, True),
    'pirate-c': ('Female_space_pirate_smirking', 105, 0, 235, True),
    'pirate-d': ('Space_pirate_wearing_tattered_coat', 110, 0, 235, True),
    'police-c': ('Male_space_police_agent_face', 140, 2, 225, True),
    'police-d': ('Space_police_agent_portrait', 145, 0, 235, True),
    'pilot-c': ('Space_privateer_smiling_portrait', 120, 2, 235, True),
    'pilot-d': ('Woman_wearing_space_jacket', 110, 0, 235, True),
    'docker-c': ('Spaceport_docker_face_portrait_e2', 125, 0, 235, True),
    'docker-d': ('Woman_wearing_cargo_work_gear', 135, 5, 225, False),
    'tower-c': ('Man_wearing_headset_monitoring', 140, 2, 235, True),
    'tower-d': ('Woman_wearing_headset_and_glasses', 130, 3, 235, False),
    'officer-c': ('Officer_wearing_space_navy_uniform', 138, 2, 230, True),
    # Met only at other stars.
    'hunter': ('Alien_bounty_hunter', 188, 8, 140, 'pale'),
    'engineer': ('Alien_engineer', 205, 14, 130, 'pale'),
    'medic': ('Alien_medic', 183, 8, 160, 'pale'),
    'corsair': ('Avian_alien_space_pirate', 200, 16, 125, 'pale'),
}


def without_paper(im, pale):
    """Pale areas that reach the edge of the picture are paper; those inside the ink are not."""
    tone = Image.new('RGB', im.size, im.getpixel((8, 8)))
    apart = ImageChops.difference(im, tone).convert('L')
    low = apart.point(lambda v: 255 if v < 14 else 0) if pale else im.split()[2].point(lambda v: 255 if v > 150 else 0)
    framed = ImageOps.expand(low, 1, 255)
    ImageDraw.floodfill(framed, (0, 0), 128)
    # The foot of the picture is clothing, so the frame must not let the fill in from below.
    paper = framed.crop((1, 1, im.width + 1, im.height + 1)).point(lambda v: 255 if v == 128 else 0)
    # Paper that shows between strands of hair is cut off from the rest. Eyes and teeth in the middle are not paper.
    if not pale:
        gaps, (w, h) = apart.point(lambda v: 255 if v < 16 else 0), im.size
        ImageDraw.Draw(gaps).rectangle([w * 0.38, h * 0.3, w * 0.62, h * 0.66], fill=0)
        paper = ImageChops.lighter(paper, gaps.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(9)))
    paper = paper.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(1.2))
    back = Image.linear_gradient('L').resize(im.size)
    dark = ImageOps.colorize(back, '#1d4650', '#0a1b20')
    return Image.composite(dark, im, paper)


os.makedirs(OUT, exist_ok=True)
for name, (part, x, y, size, paper) in FACES.items():
    if len(sys.argv) > 2 and name not in sys.argv[2:]: continue
    path = next(p for p in glob.glob(f'{SOURCE}/*.jpg') if os.path.basename(p).startswith(part))
    im = ImageOps.exif_transpose(Image.open(path)).convert('RGB')
    k = im.width / 500
    im = im.crop([round(v * k) for v in (x, y, x + size, y + size)]).resize((SIZE * 2, SIZE * 2), Image.LANCZOS)
    if paper: im = without_paper(im, paper == 'pale')
    else: im = ImageChops.multiply(im, Image.new('RGB', im.size, (196, 208, 214)))
    im.resize((SIZE, SIZE), Image.LANCZOS).save(f'{OUT}/{name}.webp', quality=80, method=6)
    print(name, os.path.getsize(f'{OUT}/{name}.webp'))
