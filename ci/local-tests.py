"""Adapt tests in the temporary source copy only. Refuse unexpected changes."""
from difflib import unified_diff
from pathlib import Path


def replace(path, before, after):
    file = Path("src", path)
    old = file.read_text()
    if old.count(before) != 1:
        raise RuntimeError(f"Expected one occurrence of {before} in {file}")
    new = old.replace(before, after)
    print("".join(unified_diff(old.splitlines(True), new.splitlines(True), str(file), str(file))))
    file.write_text(new)


replace("cache.test.ts", "expect(metrics.evalsha)", "expect(metrics.eval)")
stub = "evalsha: () => new Promise((r) => setTimeout(r, 2000)),"
replace("ratelimit.test.ts", stub, stub + "\n        " + stub.replace("evalsha", "eval"))
replace("lua-scripts/hash.test.ts", "expect(await redis.scriptLoad(sent)).toBe(hash)",
        """const digest = (text: string) => new Bun.CryptoHasher("sha1").update(text).digest("hex")
    expect(digest(sent)).toBe(hash)
    expect(await redis.scriptLoad(script)).toBe(digest(script))""")
# Keep wall time, durations, traffic and assertions intact. Starting near the
# boundary changes the number of windows observed by the original load test.
replace("ratelimit.test.ts", "const harness = new TestHarness(ratelimit);",
        """const harness = new TestHarness(ratelimit);
          const period = window * 1000;
          await Bun.sleep((period * 1.5 - Date.now() % period) % period);
          log("Load start ms into window", Date.now() % period);""")
