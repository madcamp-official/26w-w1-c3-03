"""Refresh the optional UI font cache after copy changes (pip install fonttools brotli)."""
import json
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
src = root / "client/src"
out = src / "fonts"
out.mkdir(exist_ok=True)
sources = [*src.rglob("*.ts*"), *src.rglob("*.css"), root / "server/catalog.json", root / "server/titles.json"]
copy = "\n".join(path.read_text(encoding="utf-8") for path in sources)
cats = json.loads((root / "server/catalog.json").read_text(encoding="utf-8"))["cats"]
names = "".join(cat[0] for cat in cats)
display = {
    "bagel-fat-one": names + "몰입 냥이 누구게" + "".join(re.findall(r'(?:choice|drink)\("([^"]+)"', copy)),
    "gaegu": names + "틱택토 오목 텔레파시 게임" + "".join(cat[1] for cat in cats)
             + "".join(line for line in copy.splitlines() if 'className="pen"' in line),
}
credits = []

for name, weight in [("jua", "400"), ("gaegu", "700"), ("bagel-fat-one", "400"),
                     ("noto-sans-kr", "wght")]:
    package = "@fontsource-variable" if weight == "wght" else "@fontsource"
    directory = root / "node_modules" / package / name
    license_text = (directory / "LICENSE").read_text(encoding="utf-8")
    credits.append(license_text.splitlines()[0])
    letters = {ord(c) for c in display.get(name, copy) if "가" <= c <= "힣" or "ㄱ" <= c <= "ㅣ"}
    font = TTFont(directory / f"files/{name}-korean-{weight}-normal.woff2", recalcTimestamp=False)
    options = subset.Options()
    options.name_IDs = ["*"]
    builder = subset.Subsetter(options)
    builder.populate(unicodes=letters)
    builder.subset(font)
    font.save(out / f"{name}.woff2")
    print(name, len(font.getBestCmap()), "glyphs")

notice = "\n".join(credits) + "\n" + license_text.partition("\n")[2]
notice = "\n".join(line.rstrip() for line in notice.splitlines()) + "\n"
(root / "client/public/font-licenses.txt").write_text(notice, encoding="utf-8")
