#!/usr/bin/env python3
"""삼국지 3 리메이크 PWA 아이콘 생성 (금빛 인장 '三' 에셈블).
사용: python3 tools/make_icons.py
"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons")
os.makedirs(OUT, exist_ok=True)
FONT = "/usr/share/fonts/pickle-hwp/NotoSerifCJKkr-Regular.ttf"
FONT_SANS = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"


def make_icon(size, maskable=False):
    S = size * 4
    img = Image.new("RGB", (S, S), (28, 22, 16))
    d = ImageDraw.Draw(img)
    # 배경: 어두운 흑단/먹빛 그라데이션
    for y in range(S):
        t = y / (S - 1)
        r = int(18 + 26 * t)
        g = int(14 + 20 * t)
        b = int(10 + 14 * t)
        d.line([(0, y), (S, y)], fill=(r, g, b))
    # 은은한 금빛 후광
    glow = Image.new("RGB", (S, S), (0, 0, 0))
    gd = ImageDraw.Draw(glow)
    cx, cy = S // 2, S // 2
    rad = int(S * 0.46)
    gd.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=(92, 62, 22))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.06))
    img = Image.blend(img, Image.blend(img, glow, 0.55), 0.6)
    d = ImageDraw.Draw(img)

    # 인장 (붉은 주칠 사각형 + 금테)
    shrink = 0.29 if maskable else 0.17
    box = int(S * shrink)
    seal = [box, box, S - box, S - box]
    d.rounded_rectangle(seal, radius=int(S * 0.06), fill=(122, 26, 20))
    # 안쪽 어두운 테
    inset = int(S * 0.022)
    inner = [box + inset, box + inset, S - box - inset, S - box - inset]
    d.rounded_rectangle(inner, radius=int(S * 0.045), outline=(232, 190, 96), width=max(2, int(S * 0.016)))
    edge = int(S * 0.008)
    d.rounded_rectangle([box - edge, box - edge, S - box + edge, S - box + edge],
                        radius=int(S * 0.065), outline=(201, 154, 62), width=max(2, int(S * 0.012)))

    # 큰 금빛 '三' — 세로 붓글씨 느낌의 세 획 (기하학적, 폰트 의존 없음)
    scale = 0.80 if maskable else 1.0
    cx = S // 2
    cy = S // 2 - int(S * 0.01)
    widths = [0.50, 0.42, 0.60]
    ys = [cy - int(S * 0.145 * scale), cy, cy + int(S * 0.145 * scale)]
    th = int(S * 0.062 * scale)
    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    for i, (wfrac, yy) in enumerate(zip(widths, ys)):
        w = int(S * wfrac * scale)
        x0 = cx - w // 2
        x1 = cx + w // 2
        # 둥근 붓 획 (깔끔한 라운드 바)
        md.rounded_rectangle([x0, yy - th // 2, x1, yy + th // 2], radius=th // 2, fill=255)
    # 획 그림자
    sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sh.paste((0, 0, 0, 150), (int(S * 0.008), int(S * 0.01)), mask)
    sh = sh.filter(ImageFilter.GaussianBlur(S * 0.008))
    img = Image.alpha_composite(img.convert("RGBA"), sh).convert("RGB")
    # 금빛 그라데이션
    grad = Image.new("RGB", (S, S))
    gp = grad.load()
    for y in range(S):
        t = y / (S - 1)
        r = int(255 - 70 * abs(t - 0.35))
        g = int(226 - 90 * abs(t - 0.35))
        b = int(132 - 80 * abs(t - 0.35))
        for x in range(S):
            gp[x, y] = (max(150, r), max(84, g), max(16, b))
    img.paste(grad, (0, 0), mask)

    # 인장 머리 장식 점
    dot = int(S * 0.017 * scale)
    d = ImageDraw.Draw(img)
    dy = box + int(S * 0.085)
    d.ellipse([cx - dot, dy - dot, cx + dot, dy + dot], fill=(232, 190, 96))
    img = img.resize((size, size), Image.LANCZOS)
    return img


def main():
    make_icon(192).save(os.path.join(OUT, "icon-192.png"), optimize=True)
    make_icon(512).save(os.path.join(OUT, "icon-512.png"), optimize=True)
    make_icon(192, maskable=True).save(os.path.join(OUT, "icon-maskable-192.png"), optimize=True)
    make_icon(512, maskable=True).save(os.path.join(OUT, "icon-maskable-512.png"), optimize=True)
    make_icon(180).save(os.path.join(OUT, "apple-touch-icon.png"), optimize=True)
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
