"""Build the FM-1 illustration from geometry in Blender 4.5 (bpy 4.5.3).
The physical layout is based on M-VAVE's product photos at
https://www.sincoaudio.com/product?id=fm-1. No photo textures are used.

To regenerate from the repository root with bpy and cwebp installed, run

    for id in lagoon amber iris graphite; do
        FINISH=$id OUT="$id.png" python3 artwork/passport.py
        cwebp -q 93 -alpha_q 100 -m 6 "$id.png" -o "ui/fm1-$id.webp"
    done

Set SAVE=1 to keep the scene as fm1.blend. SANS_FONT and MONO_FONT
override the Fedora paths to Liberation Sans Bold and Noto Sans Mono.
The pre-rendered artwork in ui/ is sufficient for building Deck.
"""

import os
from math import cos, pi, sin

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

if __name__ != "__main__" or not bpy.app.background or bpy.data.filepath:
    raise RuntimeError("Run in a fresh background process")
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.samples = int(os.getenv("SAMPLES", "56"))
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 6
sc.render.film_transparent = True
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.view_settings.view_transform = "AgX"
sc.view_settings.look = "AgX - Medium High Contrast"
sc.view_settings.exposure = 0.1
try:
    pref = bpy.context.preferences.addons["cycles"].preferences
    pref.compute_device_type = "OPTIX"
    pref.get_devices()
    for d in pref.devices:
        d.use = d.type == "OPTIX"
    if any(d.use for d in pref.devices):
        sc.cycles.device = "GPU"
except (KeyError, TypeError, RuntimeError) as e:
    print(e)
sc.world = bpy.data.worlds.new("Sky")
sc.world.color = (0.26, 0.28, 0.32)


def material(name, col, r=0.46, m=0.0, light=0, grain=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bs = nodes.get("Principled BSDF")
    if type(col) != tuple:
        col = (col, col, col)
    bs.inputs["Base Color"].default_value = (*col, 1)
    bs.inputs["Roughness"].default_value = r
    bs.inputs["Metallic"].default_value = m
    if light:
        bs.inputs["Emission Color"].default_value = (*col, 1)
        bs.inputs["Emission Strength"].default_value = light
    if grain:
        n = nodes.new("ShaderNodeTexNoise")
        c = nodes.new("ShaderNodeTexCoord")
        mat.node_tree.links.new(c.outputs["Object"], n.inputs["Vector"])
        n.inputs["Scale"].default_value = 120
        b = nodes.new("ShaderNodeBump")
        b.inputs["Strength"].default_value = grain
        b.inputs["Distance"].default_value = 0.0026
        mat.node_tree.links.new(n.outputs["Fac"], b.inputs["Height"])
        mat.node_tree.links.new(b.outputs["Normal"], bs.inputs["Normal"])
    return mat


shell = material("Graphite", (0.037, 0.038, 0.043), 0.43, 0.33, grain=0.6)
edge = material("Fascia", (0.022, 0.023, 0.027), 0.36, 0.42, grain=0.34)
steel = material("Polished rim", 0.105, 0.25, 0.86)
gap = material("Seams", 0.001, 0.58)
well = material("Inserts", (0.015, 0.016, 0.018), 0.56, 0.11, grain=0.32)
rubber = material("Pads", (0.017, 0.018, 0.021), 0.55, 0.1, grain=0.42)
resin = material("Knobs", 0.009, 0.28, 0.22)
top = material("Caps", 0.019, 0.41, 0.26, grain=0.22)
white = material("Ink", 0.84, 0.5, light=0.26)
legend = material("Legends", 0.60, 0.55, light=0.22)
glass = material("Glass", (0.002, 0.003, 0.006), 0.135, 0.35)
oled = material("Display", (0.006, 0.023, 0.042), 0.25, 0.25, light=0.52)
led = material("Key light", (0.9, 0.95, 1), 0.26, light=1.8)
cyan = material("Backlight", (0.07, 0.87, 1), 0.28, light=2.2)
yellow = material("Wave", (0.61, 1, 0.28), 0.3, light=2.8)
blue = material("Grid", (0.03, 0.135, 0.21), 0.4, light=0.7)
sans = bpy.data.fonts.load(
    os.getenv(
        "SANS_FONT", "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Bold.ttf"
    )
)
mono = bpy.data.fonts.load(
    os.getenv("MONO_FONT", "/usr/share/fonts/google-noto-vf/NotoSansMono[wght].ttf")
)


# Front panel coordinates use a 1000 by 1000 drafting grid. The face is at z=0.
def pos(x, y, z):
    return ((x - 500) * 0.01, (500 - y) * 0.01, z * 0.01)


def obj(name, data, mat, x, y, z):
    o = bpy.data.objects.new(name, data)
    o.location = pos(x, y, z)
    sc.collection.objects.link(o)
    if mat:
        data.materials.append(mat)
    return o


def solid(mat, x, y, lo, hi, profile, b=0, smooth=True):
    n = len(profile)
    data = bpy.data.meshes.new(mat.name)
    verts = [
        (px * 0.01, py * 0.01, h * 0.01) for h in (0, hi - lo) for px, py in profile
    ]
    faces = [tuple(reversed(range(n))), tuple(range(n, n * 2))] + [
        (i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)
    ]
    data.from_pydata(verts, [], faces)
    data.update()
    o = obj(mat.name, data, mat, x, y, lo)
    if smooth:
        for f in data.polygons:
            f.use_smooth = f.index > 1
    if b:
        mod = o.modifiers.new("Edge roll", "BEVEL")
        mod.width = 0.01 * b
        mod.segments = 4
        mod.use_clamp_overlap = False
        mod.harden_normals = True
        mod = o.modifiers.new("Surface normals", "WEIGHTED_NORMAL")
        mod.keep_sharp = True
    return o


def rect(mat, x, y, w, h, r, lo, hi, b=0):
    pts = []
    r = min(r, w * 0.5 - 0.01, h * 0.5 - 0.01)
    n = max(4, min(22, int(r * 0.55)))
    for side, (u, v) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
        for i in range(n + 1):
            a = pi * 0.5 * (side + i / n)
            pts.append((u * (w * 0.5 - r) + r * cos(a), v * (h * 0.5 - r) + r * sin(a)))
    return solid(mat, x, y, lo, hi, pts, b)


def circle(mat, x, y, r, lo, hi, b=0, ridge=0):
    n = 88 if ridge else 64
    return solid(
        mat,
        x,
        y,
        lo,
        hi,
        [
            (
                (r - (i % 2) * ridge) * cos(2 * pi * i / n),
                (r - (i % 2) * ridge) * sin(2 * pi * i / n),
            )
            for i in range(n)
        ],
        b,
        not ridge,
    )


def text(s, x, y, z, size, mat=white, font=sans, expand=1):
    t = bpy.data.curves.new(s, "FONT")
    t.body = s
    t.size = size * 0.01
    t.font = font
    t.align_x = "CENTER"
    t.align_y = "CENTER"
    o = obj(s, t, mat, x, y, z)
    o.scale.x = expand
    return o


def line(points, z, w, mat):
    c = bpy.data.curves.new("Stroke", "CURVE")
    c.dimensions = "3D"
    c.bevel_depth = w * 0.005
    c.bevel_resolution = 3
    c.use_fill_caps = True
    s = c.splines.new("POLY")
    s.points.add(len(points) - 1)
    for p, (x, y) in zip(s.points, points):
        p.co = (*pos(x, y, z), 1)
    return obj("Stroke", c, mat, 500, 500, 0)


# Curved lower housing, extrusion seam and rolled top lip
rect(edge, 500, 500, 896, 527, 50, -80, -7, 7)
rect(gap, 500, 500, 892, 523, 49, -12, -5, 2)
rect(steel, 500, 500, 898, 529, 51, -8, -3, 2)
rect(shell, 500, 500, 896, 527, 50, -7, 0, 3.38)
for x in (110, 890):
    for y in (298, 702):
        circle(gap, x, y, 25, -84, -79, 1.8)
rect(glass, 389, 378, 218, 216, 29, -1, 1, 0.92)
rect(oled, 389, 378, 155, 155, 1, 1, 1.25)
for i in range(1, 8):
    rect(blue, 312 + i * 19.25, 377, 0.65, 95, 0.3, 1.26, 1.3)
for i in range(6):
    rect(blue, 389, 330 + i * 19, 154, 0.65, 0.3, 1.26, 1.3)
text("FM-1", 344, 315, 1.5, 20, led)
for i in range(5):
    rect(cyan, 438 + i * 5, 320 - i, 3, 4 + 2 * i, 0.5, 1.35, 1.5)
for k, mat in enumerate((cyan, yellow)):
    pts = []
    for i in range(301):
        u = i / 300
        a = 2 * pi * u
        pts.append(
            (
                313 + 152 * u,
                377
                + sin(a * 2.7 + 0.26 + 1.5 * sin(a * 2 + 0.38) + k * 0.38)
                * (22 + 15 * sin(a - 0.9))
                + (k - 0.5) * 8,
            )
        )
    line(pts, 1.95 + k * 1.25, 2.1, mat)
for i in range(30):
    rect(cyan if i < 21 else blue, 316 + i * 5, 439, 3, 8, 0.35, 1.3, 1.5)
# Hand-drawn instrument logotype
for pts in [
    [
        (344, 519),
        (344, 502),
        (346, 501),
        (351, 518),
        (353, 518),
        (358, 501),
        (360, 502),
        (360, 519),
    ],
    [(365, 510), (374, 510)],
    [(378, 500), (383, 518), (386, 518), (392, 500)],
    [(391, 519), (397, 502), (400, 502), (405, 519)],
    [(394, 513), (402, 513)],
    [(406, 500), (411, 518), (414, 518), (419, 500)],
    [(437, 502), (424, 502), (424, 518), (437, 518)],
    [(422, 510), (434, 510)],
]:
    line(pts, 0.6, 3.25, white)
for x, y, s in [
    (124, 316, "MASTER"),
    (219, 316, "SELECT"),
    (124, 411, "PRESETS"),
    (219, 411, "ALGORITHM"),
] + [(557 + 101 * i, 316, "KNOB" + str(i + 1)) for i in range(4)]:
    text(s, x, y - 42, 0.05, 17, legend, mono, 0.96)
    circle(gap, x, y, 22, -0.5, 1, 0.6)
    circle(steel, x, y, 20.6, 1, 4, 1.25)
    circle(resin, x, y, 19, 3, 8, 1.5)
    circle(resin, x, y, 16, 6, 40, 0.5, 1.44)
    circle(resin, x, y, 15.8, 39, 42, 1.34)
    circle(top, x, y, 14, 41, 42.6, 0.76)
    if s == "MASTER":
        rect(white, x - 7, y + 8, 5, 8, 1.25, 42.6, 43).rotation_euler.z = -0.66
for x, y, w, h, r in [
    (172, 484, 144, 48, 10),
    (710, 443, 364, 130, 18),
    (500, 636, 840, 200, 35),
]:
    rect(gap, x, y, w, h, r, -0.5, 1, 0.5)
    rect(well, x, y, w - 5, h - 5, r - 2, 0.7, 2.8, 0.85)
for i, s in enumerate(["OCT-", "OCT+"]):
    x = 137 + 69 * i
    rect(gap, x, 484, 56, 33, 7, 2, 4, 1)
    rect(rubber, x, 484, 50, 27, 6, 3, 10, 2.8)
    text(s, x, 484, 10.05, 14.4)
for i, s in enumerate(
    [
        "FX",
        "SEL",
        "ENV",
        "LFO",
        "EDIT",
        "GLO",
        "HOME",
        "SAVE",
        "ARP",
        "SEQ",
        "PLAY",
        "REC",
    ]
):
    x = 569 + 56.6 * (i % 6)
    y = 415 + 56 * (i // 6)
    rect(gap, x, y, 49.5, 49.5, 9, 2, 4, 1)
    rect(rubber, x, y, 43, 43, 7, 3, 11, 3.1)
    if s == "PLAY":
        text(s, x, y - 8, 11.02, 14)
        text("STOP", x, y + 8, 11.02, 14)
        rect(white, x, y, 31, 1, 0.4, 11, 11.02)
    else:
        text(s, x, y, 11.02, 15.3)
for x in (298, 449, 653, 805):
    circle(gap, x, 636, 3.12, 2.77, 2.84)
circle(gap, 710, 443, 3, 2.76, 2.81)
for x, y, s in [(118 + 50.95 * i, 679, "") for i in range(16)] + [
    (x, 592, s)
    for x, s in zip(
        [144, 195, 246, 348, 399, 500, 551, 602, 704, 755, 856],
        ["OP1", "OP2", "OP3", "OP4", "OP5", "OP6", "PIT", "GLO", "MONO", "POLY", ""],
    )
]:
    rect(gap, x, y, 46, 85, 23, 2.7, 4.7, 0.65)
    rect(rubber, x, y, 40.5, 78, 20, 4, 14, 4.5)
    rect(led, x, y - (8 if s else 0), 5.4, 25 if s else 46, 2.68, 13.9, 14.2, 0.09)
    if s:
        text(s, x, y + 17, 14.1, 12.5)


def light(name, xyz, size, height, power, color, at=(0, 0, 0)):
    d = bpy.data.lights.new(name, "AREA")
    d.shape = "RECTANGLE"
    d.size = size
    d.size_y = height
    d.energy = power
    d.color = color
    o = obj(name, d, None, 500, 500, 0)
    o.location = xyz
    o.rotation_euler = (Vector(at) - Vector(xyz)).to_track_quat("-Z", "Y").to_euler()


light("Strip left", (-6.3, 1.3, 4.7), 2.6, 7, 440, (0.67, 0.88, 1))
light("Key", (1, -4, 9), 9, 5, 595, (1, 0.96, 0.93))
light("Rim", (3, 6, 1.2), 9, 1, 357, (1, 0.75, 0.49))
light("Cool edge", (7, -1, 2.4), 2.8, 5, 285, (0.55, 0.82, 1))
light("Floor bounce", (-3, -6, -2.1), 8, 2, 195, (0.7, 0.77, 1))
d = bpy.data.cameras.new("Product")
cam = obj("Camera", d, None, 500, 500, 0)
sc.camera = cam
cam.location = (float(os.getenv("X", "-10.6")), -21, float(os.getenv("Z", "16.9")))
cam.rotation_euler = (
    (Vector((0, 0, -0.24)) - cam.location).to_track_quat("-Z", "Y").to_euler()
)
d.lens = 72
width = int(os.getenv("W", "1500"))
sc.render.resolution_x = width
sc.render.resolution_y = width
sc.render.resolution_percentage = 100
bpy.context.view_layer.update()
points = [
    o.matrix_world @ v.co
    for o in sc.objects
    if o.type == "MESH"
    for v in o.data.vertices
    if o.name.startswith(("Fascia", "Caps", "Graphite", "Polished rim", "Knobs"))
]


# Fit the camera to the silhouette including the control knobs.
def bounds():
    xy = [world_to_camera_view(sc, cam, v) for v in points]
    x, y, _ = zip(*xy)
    return (
        max(x) - min(x),
        max(y) - min(y),
        (min(x) + max(x)) / 2,
        (min(y) + max(y)) / 2,
    )


w, h, x, y = bounds()
d.lens *= 0.971 / w
sc.render.resolution_y = round(width * h / w)
w, h, x, y = bounds()
d.shift_x = x - 0.5
d.shift_y = (y - 0.5) * sc.render.resolution_y / width
sc.render.filepath = os.path.abspath(os.getenv("OUT", "fm1.png"))


def tint(mat, color):
    bs = mat.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*color, 1)


palettes = {
    "lagoon": ((0.008, 0.142, 0.169), (0.006, 0.061, 0.071), (0.79, 0.34, 0.126)),
    "amber": ((0.71, 0.19, 0.021), (0.22, 0.047, 0.011), (0.78, 0.365, 0.086)),
    "iris": ((0.175, 0.074, 0.357), (0.059, 0.017, 0.106), (0.49, 0.36, 0.78)),
    "graphite": ((0.044, 0.045, 0.055), (0.018, 0.019, 0.027), (0.125, 0.14, 0.15)),
}
finish = os.getenv("FINISH", "lagoon")
for mat, col in zip([shell, edge, steel], palettes[finish]):
    tint(mat, col)
if os.getenv("SAVE"):
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath("fm1.blend"))
bpy.ops.render.render(write_still=True)
