#!/usr/bin/env python3
"""널스픽(NurSpeak) PWA 아이콘 생성 스크립트.

디자인 좌표(1024 기준)로 벡터 느낌의 도형을 그린 뒤 LANCZOS로 축소해
icon-192.png / icon-512.png / apple-touch-icon.png(180)를 만든다.
배경은 풀블리드 틸 그라디언트(#0d9488~#14b8a6)라 maskable 크롭에도 안전하다.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SS = 3            # 슈퍼샘플 배율
BASE = 1024       # 디자인 기준 크기
SIZE = BASE * SS

TEAL_TOP = (13, 148, 136)     # #0d9488
TEAL_BOT = (20, 184, 166)     # #14b8a6
TEAL_MID = (17, 166, 151)
TEAL_DEEP = (13, 122, 112)


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def make_background():
    # 대각선 그라디언트: 2x2 보간 이미지를 키워 부드럽게 만든다
    g = Image.new("RGB", (2, 2))
    g.putpixel((0, 0), TEAL_TOP)
    g.putpixel((1, 0), TEAL_MID)
    g.putpixel((0, 1), TEAL_MID)
    g.putpixel((1, 1), TEAL_BOT)
    return g.resize((SIZE, SIZE), Image.BICUBIC).convert("RGBA")


def s(v):
    """디자인 좌표 → 슈퍼샘플 좌표"""
    return int(round(v * SS))


def draw_icon():
    img = make_background()

    # 장식용 반투명 원 (깊이감)
    deco = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(deco)
    d.ellipse([s(512 - 392), s(512 - 392), s(512 + 392), s(512 + 392)], fill=(255, 255, 255, 20))
    d.ellipse([s(760), s(-70), s(1110), s(280)], fill=(255, 255, 255, 20))
    d.ellipse([s(-130), s(740), s(260), s(1130)], fill=(255, 255, 255, 18))
    img = Image.alpha_composite(img, deco)

    layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    WHITE = (255, 255, 255, 255)

    # ---- 마이크 캡슐 ----
    cx = 512
    cap_w = 176
    cap_top, cap_bot = 232, 566
    d.rounded_rectangle(
        [s(cx - cap_w / 2), s(cap_top), s(cx + cap_w / 2), s(cap_bot)],
        radius=s(cap_w / 2), fill=WHITE,
    )

    # 캡슐 안의 의료 십자(틸) — 간호사+스피킹 상징
    plus_c = (cx, 400)
    arm = 46   # 중심에서 끝까지
    th = 13    # 팔 반두께
    # 세로 막대
    d.rounded_rectangle(
        [s(plus_c[0] - th), s(plus_c[1] - arm), s(plus_c[0] + th), s(plus_c[1] + arm)],
        radius=s(7), fill=TEAL_DEEP + (255,),
    )
    # 가로 막대
    d.rounded_rectangle(
        [s(plus_c[0] - arm), s(plus_c[1] - th), s(plus_c[0] + arm), s(plus_c[1] + th)],
        radius=s(7), fill=TEAL_DEEP + (255,),
    )

    # ---- 마이크 받침 U자 아크 ----
    arc_cx, arc_cy, arc_r = cx, 420, 168
    arc_w = 40
    bbox = [s(arc_cx - arc_r), s(arc_cy - arc_r), s(arc_cx + arc_r), s(arc_cy + arc_r)]
    d.arc(bbox, start=0, end=180, fill=WHITE, width=s(arc_w))
    # 아크 끝 둥글게
    for ex in (arc_cx - arc_r, arc_cx + arc_r):
        r = arc_w / 2
        d.ellipse([s(ex - r), s(arc_cy - r), s(ex + r), s(arc_cy + r)], fill=WHITE)

    # ---- 스탠드 기둥 + 받침 ----
    stem_top, stem_bot = arc_cy + arc_r, 680
    d.rounded_rectangle(
        [s(cx - arc_w / 2), s(stem_top - 10), s(cx + arc_w / 2), s(stem_bot + arc_w / 2)],
        radius=s(arc_w / 2), fill=WHITE,
    )
    base_half = 92
    d.rounded_rectangle(
        [s(cx - base_half), s(stem_bot - arc_w / 2), s(cx + base_half), s(stem_bot + arc_w / 2)],
        radius=s(arc_w / 2), fill=WHITE,
    )

    # ---- 양옆 음성 물결 아크 ----
    wave_cx, wave_cy = cx, 400
    for i, (rad, half_deg, width, alpha) in enumerate([
        (232, 26, 30, 235),
        (292, 24, 28, 165),
    ]):
        wbox = [s(wave_cx - rad), s(wave_cy - rad), s(wave_cx + rad), s(wave_cy + rad)]
        col = (255, 255, 255, alpha)
        for start, end, caps in [(half_deg * -1, half_deg, True), (180 - half_deg, 180 + half_deg, True)]:
            d.arc(wbox, start=start, end=end, fill=col, width=s(width))
            if caps:
                import math
                for ang in (start, end):
                    rx = wave_cx + rad * math.cos(math.radians(ang))
                    ry = wave_cy + rad * math.sin(math.radians(ang))
                    rr = width / 2
                    d.ellipse([s(rx - rr), s(ry - rr), s(rx + rr), s(ry + rr)], fill=col)

    # 부드러운 그림자 살짝 (심볼 뒤)
    shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    alpha = layer.split()[3].point(lambda a: int(a * 0.28))
    shadow_layer = Image.new("RGBA", (SIZE, SIZE), (8, 70, 65, 0))
    shadow_layer.putalpha(alpha)
    shadow = shadow_layer.filter(ImageFilter.GaussianBlur(radius=s(14)))
    img = Image.alpha_composite(img, shadow)

    img = Image.alpha_composite(img, layer)
    return img


def main():
    big = draw_icon()
    outputs = {
        "icon-512.png": 512,
        "icon-192.png": 192,
        "apple-touch-icon.png": 180,
    }
    for name, px in outputs.items():
        out = big.resize((px, px), Image.LANCZOS)
        path = ROOT / name
        out.save(path, "PNG", optimize=True)
        print(f"wrote {path} ({px}x{px})")

    # 512 마스터를 작업용으로 한 장 더 (검수·배포 보고용 다운로드 폴더에 복사)
    dl = ROOT.parent / "downloads" / "nursespeak_icon_512.png"
    dl.parent.mkdir(parents=True, exist_ok=True)
    big.resize((512, 512), Image.LANCZOS).save(dl, "PNG", optimize=True)
    print(f"wrote {dl}")


if __name__ == "__main__":
    main()
