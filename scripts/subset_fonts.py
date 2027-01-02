"""Refresh the optional UI font cache after copy changes (pip install fonttools brotli)."""
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
src = root / "client/src"
out = src / "fonts"
out.mkdir(exist_ok=True)
sources = [*src.rglob("*.ts*"), *src.rglob("*.css"), root / "server/catalog.json", root / "server/titles.json",
           root / "server/balance.mjs", root / "server/games/words.mjs"]
copy = "\n".join(path.read_text(encoding="utf-8") for path in sources)
display = {"bagel-fat-one": "몰입 냥이"}  # 로고에만 쓴다.
credits = []

for name, weight in [("jua", "400"), ("bagel-fat-one", "400"), ("noto-sans-kr", "wght")]:
    package = "@fontsource-variable" if weight == "wght" else "@fontsource"
    directory = root / "node_modules" / package / name
    license_text = (directory / "LICENSE").read_text(encoding="utf-8")
    credits.append(license_text.splitlines()[0])
    # Keep all supported Jua syllables so new menu labels work without regenerating fonts.
    if name == "jua":
        (out / "jua.woff2").write_bytes((directory / "files/jua-korean-400-normal.woff2").read_bytes())
        continue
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
