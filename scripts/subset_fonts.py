"""Refresh the UI font subsets after copy changes (pip install fonttools brotli)."""
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
src = root / "client/src"
out = src / "fonts"
out.mkdir(exist_ok=True)
sources = [*src.rglob("*.ts*"), *src.rglob("*.css"), root / "server/catalog.json", root / "server/titles.json", root / "server/closet.json",
           root / "server/balance.mjs", root / "server/games/words.mjs"]
copy = "\n".join(path.read_text(encoding="utf-8") for path in sources)
home = (src / "screens/StartScreen.tsx").read_text(encoding="utf-8").split("export function Result")[0]
home += (src / "screens/AlbumScreen.tsx").read_text(encoding="utf-8").split("export function AlbumScreen")[0]
home += "전체 업적"
display = {"bagel-fat-one": "몰입 냥이", "jua-home": home}
credits = []

for name, weight in [("jua", "400"), ("bagel-fat-one", "400"), ("noto-sans-kr", "wght")]:
    package = "@fontsource-variable" if weight == "wght" else "@fontsource"
    directory = root / "node_modules" / package / name
    license_text = (directory / "LICENSE").read_text(encoding="utf-8")
    credits.append(license_text.splitlines()[0])
    # Keep the first render independent of network font requests for the logo and labels.
    for filename in (["jua-home", "jua"] if name == "jua" else [name]):
        letters = {ord(c) for c in display.get(filename, copy) if "가" <= c <= "힣" or "ㄱ" <= c <= "ㅣ"}
        font = TTFont(directory / f"files/{name}-korean-{weight}-normal.woff2", recalcTimestamp=False)
        options = subset.Options()
        options.name_IDs = ["*"]
        builder = subset.Subsetter(options)
        builder.populate(unicodes=letters)
        builder.subset(font)
        font.save(out / f"{filename}.woff2")
        print(filename, len(font.getBestCmap()), "glyphs")

notice = "\n".join(credits) + "\n" + license_text.partition("\n")[2]
notice = "\n".join(line.rstrip() for line in notice.splitlines()) + "\n"
(root / "client/public/font-licenses.txt").write_text(notice, encoding="utf-8")
