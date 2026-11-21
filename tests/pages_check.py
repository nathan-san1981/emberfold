"""Opens the standalone page under a /emberfold/ path (like GitHub Pages), founds a village, plays a few cards.
  python tests/pages_check.py http://localhost:8853/emberfold/
"""
import asyncio, sys
from playwright.async_api import async_playwright
U = sys.argv[1]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/lib/chromium/chromium", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width": 390, "height": 760}, has_touch=True)
        errs, bad = [], []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("response", lambda r: r.status >= 400 and bad.append(f"{r.status} {r.url}"))
        await pg.goto(U); await pg.wait_for_selector("[data-a=newVillage]", timeout=15000)
        await pg.screenshot(path="/tmp/pages-title.png")
        await pg.locator("[data-a=newVillage]").dispatch_event("click"); await pg.wait_for_selector(".ef-setup")
        await pg.fill("[data-in=vname]", "Test"); await pg.locator("[data-a=found]").dispatch_event("click")
        await pg.wait_for_selector(".ef-game")
        for _ in range(6):
            for _ in range(5):
                l = pg.locator(".ef-card [data-a=nextQ], .ef-card [data-a=choose]")
                if not await l.count(): break
                await l.first.dispatch_event("click"); await pg.wait_for_timeout(120)
            await pg.locator("[data-a=tab][data-id=season]").first.dispatch_event("click"); await pg.wait_for_timeout(100)
            c = pg.locator(".scard:not(.no)")
            if await c.count(): await c.first.dispatch_event("click"); await pg.locator("[data-a=play]").dispatch_event("click"); await pg.wait_for_timeout(400)
        imgs = await pg.evaluate("[...document.images].filter(i => i.complete && i.naturalWidth === 0).map(i => i.src)")
        await pg.screenshot(path="/tmp/pages-game.png")
        print("turn:", await pg.evaluate("EF.PV && EF.PV.turn"), "| page errors:", errs, "| failed loads:", bad[:5], "| broken images:", imgs[:3])
        await b.close()
asyncio.run(main())
