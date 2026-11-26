"""Opens the standalone page under a /emberfold/ path (like GitHub Pages) on a phone-sized screen, starts a village,
plays a few seasons, and reports page errors, failed loads and broken pictures.
  python tests/pages_check.py http://localhost:8854/emberfold/ OUTDIR
"""
import asyncio, sys, os
from playwright.async_api import async_playwright
U = sys.argv[1]; OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp"; os.makedirs(OUT, exist_ok=True)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/lib/chromium/chromium", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=1.5, has_touch=True)
        errs, bad = [], []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("response", lambda r: r.status >= 400 and bad.append(f"{r.status} {r.url}"))
        await pg.goto(U); await pg.evaluate("localStorage.clear()"); await pg.reload()
        await pg.wait_for_selector("[data-a=quickStart]", timeout=20000)
        await pg.wait_for_timeout(800); await pg.screenshot(path=f"{OUT}/pages-title.png")
        await pg.locator("[data-a=quickStart]").first.dispatch_event("click")
        await pg.wait_for_selector(".ef-game", timeout=20000)
        for _ in range(8):
            for _ in range(6):
                l = pg.locator(".ef-card [data-a=nextQ], .ef-card [data-a=choose], [data-a=coachOk], [data-a=closeOv]")
                if not await l.count(): break
                await l.first.dispatch_event("click"); await pg.wait_for_timeout(150)
            await pg.locator("[data-a=tab][data-id=season]").first.dispatch_event("click"); await pg.wait_for_timeout(150)
            c = pg.locator(".scard:not(.no)")
            if await c.count():
                await c.first.dispatch_event("click"); await pg.wait_for_timeout(150)
                pl = pg.locator("[data-a=play]")
                if await pl.count(): await pl.first.dispatch_event("click")
                await pg.wait_for_timeout(500)
        await pg.screenshot(path=f"{OUT}/pages-game.png")
        await pg.locator("[data-a=tab][data-id=people]").first.dispatch_event("click"); await pg.wait_for_timeout(900)
        await pg.screenshot(path=f"{OUT}/pages-people.png")
        imgs = await pg.evaluate("[...document.images].filter(i => i.complete && i.naturalWidth === 0).map(i => i.src)")
        turn = await pg.evaluate("window.EF && EF.PV ? EF.PV.turn : null")
        print("turn:", turn, "| page errors:", errs[:5], "| failed loads:", bad[:5], "| broken images:", imgs[:3])
        await b.close()
        sys.exit(1 if errs or bad or imgs or not turn else 0)
asyncio.run(main())
