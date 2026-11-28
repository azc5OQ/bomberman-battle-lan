"""Rebuild the extended player atlas from the original sixteen suits using Pillow."""

import argparse
from pathlib import Path

from PIL import Image, ImageColor


ATLAS = Path(__file__).resolve().parents[1] / "assets" / "web" / "players.png"
CELL_WIDTH = 24
ROW_HEIGHT = 26
ORIGINAL_SUITS = 16
FOOTER_HEIGHT = 60

# The three colors are the helmet, coat and gloves.
SUITS = [
    ("Lilac", "b298df", "354681", "f4d963"),
    ("Mint", "73d9ac", "4e3982", "ed6888"),
    ("Oxblood", "903448", "d7bf91", "c6eae0"),
    ("Coral", "fb8771", "235e69", "f3d27f"),
    ("Petrol", "216d76", "cf843f", "eccfa1"),
    ("Copper", "b97340", "364f6c", "a6e9d6"),
    ("Chartreuse", "bcd943", "4a3b67", "ee6b79"),
    ("Indigo", "57529e", "c3aa4f", "d4ebf9"),
    ("Bone", "e1d9b7", "744758", "8dc38f"),
    ("Rosewood", "af5974", "414b5b", "a9d9c4"),
    ("Glacier", "aadff1", "423550", "e27860"),
    ("Saffron", "ffbd3f", "8a313f", "f0dfb1"),
    ("Lagoon", "299f95", "d6b45f", "c2546c"),
    ("Cinder", "58555e", "c27d6b", "c1ee62"),
    ("Orchid", "d57cd6", "366863", "f7bf51"),
    ("Denim", "5076aa", "b55342", "dbd3a5"),
    ("Pistachio", "a8d68c", "875335", "eec27a"),
    ("Mulberry", "88446e", "315a57", "ffc76e"),
    ("Amber", "dd981f", "465061", "62d1c0"),
    ("Slate", "738898", "70344c", "eeb55c"),
    ("Seafoam", "b2e8d6", "327380", "f29cab"),
    ("Vermilion", "e64b2b", "e7cc85", "486a73"),
    ("Plum", "744989", "d58c8d", "a6e878"),
    ("Sand", "d1ad7b", "326189", "e35d53"),
    ("Jade", "2c9660", "dfce8d", "443867"),
    ("Periwinkle", "8a9bee", "5f445f", "ffba70"),
    ("Raspberry", "c8366b", "234b77", "aee0ef"),
    ("Espresso", "674b39", "b0c1a9", "ffae57"),
    ("Pearl", "e5dfea", "aa7897", "5b6390"),
    ("Olive", "7f863e", "593b62", "eaca88"),
    ("Tangerine", "f39337", "4b4885", "e7f6e5"),
    ("Marine", "2f548a", "996239", "eecc66"),
    ("Buttercup", "f6d96e", "699c92", "b0446d"),
    ("Heather", "a08ca9", "6f4238", "b9edd5"),
    ("Malachite", "397c68", "8f5b82", "f6cf73"),
    ("Salmon", "f5a696", "955268", "a9ddbb"),
    ("Twilight", "505674", "b9ae76", "f492b9"),
    ("Bronze", "9b7437", "365b53", "a8bde3"),
    ("Fuchsia", "df55ac", "663552", "f4dfa1"),
    ("Spruce", "446b4a", "c0824d", "ece4bd"),
    ("Porcelain", "ccebed", "286578", "bb5268"),
    ("Burgundy", "803445", "b693bf", "efc384"),
    ("Lavender", "cdb9ef", "754c98", "ffc6a5"),
    ("Peacock", "118b9e", "4f4084", "ead45b"),
    ("Lemon", "ebe65a", "50749e", "a84a5e"),
    ("Cocoa", "91675b", "43425a", "dbb5cc"),
    ("Cornflower", "687fe0", "c88971", "c9edb2"),
    ("Blush", "ecc0cb", "71445f", "78945a"),
]

# The three rows are read from the top of the painted badge.
BADGES = (
    ("..##.", "..##.", "..##."),
    (".#.#.", ".#.#.", ".#.#."),
    ("#...#", ".#.#.", "..#.."),
    (".....", "#####", "#####"),
    (".###.", ".#.#.", ".###."),
    ("...##", "..##.", ".##.."),
    ("..#..", ".###.", "..#.."),
    ("#.#.#", ".#.#.", "#.#.#"),
)

# A dot uses the original sprite. An outline or inset forms a low helmet crest.
CRESTS = (
    (),
    ("..###..", ".#+++#."),
    (".##.##.", ".#+.+#."),
    ("...#...", "..#+#.."),
    (".......", "#######"),
    (".###...", "#++###."),
)


def rgba(code):
    return (*ImageColor.getrgb("#" + code), 255)


def blend(first, second, fraction):
    return tuple(round(a + (b - a) * fraction) for a, b in zip(first[:3], second[:3])) + (255,)


def brightness(color):
    r, g, b = (channel / 255 for channel in color[:3])
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def palette(helmet, coat, gloves):
    dark = rgba("121822")
    light = rgba("fff4d5")
    shell = [blend(helmet, light, 0.16), helmet, blend(helmet, dark, 0.22), blend(helmet, dark, 0.42)]
    fabric = [blend(coat, light, 0.37), coat, blend(coat, dark, 0.28)]
    colors = {"f3f3f3": shell[0], "d3d3d3": shell[1], "b3b3b3": shell[2], "939393": shell[3],
              "00f3f3": fabric[0], "00b3f3": fabric[1], "0073f3": fabric[2], "f300b3": gloves}
    podium = {"f3f3f3": shell[0], "c3c3c3": shell[1], "939393": shell[2], "737373": shell[3],
              "33a3f3": fabric[0], "0053d3": fabric[1], "0033d3": fabric[2], "f30093": gloves}
    ink = gloves
    if abs(brightness(ink) - brightness(shell[0])) < 0.42:
        ink = dark if brightness(shell[0]) > 0.50 else light
    return ({rgba(k): v for k, v in colors.items()}, {rgba(k): v for k, v in podium.items()}, ink)


def recolor(source, table):
    output = Image.new("RGBA", source.size)
    pixels = source.load()
    for y in range(source.height):
        for x in range(source.width):
            pixel = pixels[x, y]
            output.putpixel((x, y), table.get(pixel, pixel))
    return output


def badge(source, result, center, pattern, helmet_colors, ink):
    cx, cy = center
    for row, line in enumerate(pattern):
        for column, mark in enumerate(line):
            point = (cx + column - 2, cy + row - 1)
            if mark == "#" and source.getpixel(point) in helmet_colors:
                result.putpixel(point, ink)


def crest(result, center_x, top, pattern, shine):
    for row, line in enumerate(pattern):
        for column, mark in enumerate(line):
            x = center_x + column - 3
            y = top - len(pattern) + row
            if y >= 0 and mark != "." and not result.getpixel((x, y))[3]:
                result.putpixel((x, y), (20, 23, 26, 255) if mark == "#" else shine)


def death_crown(source, helmet_colors):
    for y in range(2, 12):
        band = [x for x in range(4, 20) if source.getpixel((x, y)) in helmet_colors]
        if len(band) >= 5:
            return ((band[0] + band[-1]) // 2, y + 1)
    return None


def make_atlas(source):
    count = ORIGINAL_SUITS + len(SUITS)
    group_height = ORIGINAL_SUITS * ROW_HEIGHT + FOOTER_HEIGHT
    if source.width != 480 or source.height not in (group_height, group_height * count // ORIGINAL_SUITS):
        raise ValueError("Expected the original sixteen suits or a previously generated 64 suit atlas")
    result = Image.new("RGBA", (source.width, group_height * count // ORIGINAL_SUITS))
    original_rows = ORIGINAL_SUITS * ROW_HEIGHT
    result.paste(source.crop((0, 0, source.width, original_rows)), (0, 0))
    original_footer = source.height // group_height * original_rows
    footer = source.crop((0, original_footer, source.width, original_footer + FOOTER_HEIGHT))
    result.paste(footer, (0, count * ROW_HEIGHT))
    body = [source.crop((i * CELL_WIDTH, 0, (i + 1) * CELL_WIDTH, ROW_HEIGHT)) for i in range(20)]
    happy = footer.crop((0, 0, 19, 30))
    sad = footer.crop((0, 30, 19, 60))
    arm = footer.crop((320, 0, 327, 21))
    helmet_colors = set(map(rgba, ("f3f3f3", "d3d3d3", "b3b3b3", "939393")))
    podium_colors = set(map(rgba, ("f3f3f3", "c3c3c3", "939393", "737373")))
    centers = ((11, 5), (8, 8), (14, 8), (11, 9))
    for index, (_, hood, jacket, mitts) in enumerate(SUITS):
        suit = ORIGINAL_SUITS + index
        group, column = divmod(suit, ORIGINAL_SUITS)
        family, motif = divmod(index, len(BADGES))
        helmet = rgba(hood)
        table, ceremony, ink = palette(helmet, rgba(jacket), rgba(mitts))
        for frame, cell in enumerate(body):
            output = recolor(cell, table)
            if frame < 12:
                center = centers[frame // 3]
                crest(output, 11, 3, CRESTS[family], helmet)
            else:
                center = death_crown(cell, helmet_colors)
            if center is not None:
                badge(cell, output, center, BADGES[motif], helmet_colors, ink)
            result.paste(output, (frame * CELL_WIDTH, suit * ROW_HEIGHT))
        base_y = count * ROW_HEIGHT + group * FOOTER_HEIGHT
        for y, cell, center in ((0, happy, (9, 6)), (30, sad, (9, 7))):
            output = recolor(cell, ceremony)
            badge(cell, output, center, BADGES[motif], podium_colors, ink)
            result.paste(output, (column * 20, base_y + y))
        # Only the glove belongs to the bearer. The trophy keeps its original metal.
        raised_arm = recolor(arm, {rgba("f30093"): rgba(mitts)})
        result.paste(raised_arm, (320 + column * 8, base_y))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ATLAS)
    parser.add_argument("--output", type=Path, default=ATLAS)
    args = parser.parse_args()
    with Image.open(args.input) as image:
        atlas = make_atlas(image.convert("RGBA"))
    atlas.save(args.output, optimize=True)
