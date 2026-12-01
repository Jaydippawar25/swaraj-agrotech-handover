import https from "https";

let clockOffsetMs = 0;
let isSynced = false;
let syncPromise: Promise<number> | null = null;
let datePatched = false;

function ensureDatePatched() {
  if (datePatched) return;
  datePatched = true;

  const OriginalDate = global.Date;
  function PatchedDate(...args: [unknown?]) {
    if (args.length === 0) {
      return new OriginalDate(OriginalDate.now() + clockOffsetMs);
    }
    return Reflect.construct(OriginalDate, args);
  }
  PatchedDate.now = function () {
    return OriginalDate.now() + clockOffsetMs;
  };
  PatchedDate.parse = OriginalDate.parse;
  PatchedDate.UTC = OriginalDate.UTC;
  PatchedDate.prototype = OriginalDate.prototype;
  global.Date = PatchedDate as unknown as DateConstructor;
}

function probeHost(hostname: string, timeoutMs = 6000): Promise<number | null> {
  return new Promise((resolve) => {
    try {
      const req = https.request(
        `https://${hostname}`,
        { method: "HEAD", timeout: timeoutMs },
        (res) => {
          const dateStr = res.headers.date;
          if (dateStr) {
            const serverTime = new Date(dateStr).getTime();
            const localTime = Date.now() - clockOffsetMs;
            const skew = serverTime - localTime;
            resolve(skew);
            return;
          }
          resolve(null);
        }
      );
      req.on("error", () => resolve(null));
      req.on("timeout", () => {
        req.destroy();
        resolve(null);
      });
      req.end();
    } catch {
      resolve(null);
    }
  });
}

export async function getClockSkew(force = false): Promise<number> {
  if (isSynced && !force) return clockOffsetMs;
  if (syncPromise && !force) return syncPromise;

  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    isSynced = true;
    return 0;
  }

  ensureDatePatched();

  syncPromise = (async () => {
    try {
      let skew = await probeHost("www.google.com", 6000);
      if (skew === null) {
        skew = await probeHost("cloudflare.com", 6000);
      }

      if (skew !== null) {
        if (Math.abs(skew) > 30000) {
          clockOffsetMs = skew;
          console.log(
            `[ClockSync] Detected Windows clock skew of ${Math.round(skew / 1000)}s (${Math.round(skew / 60000)} mins). Auto-synchronized with cloud time.`
          );
        } else {
          clockOffsetMs = 0;
        }
        isSynced = true;
      } else {
        isSynced = false;
      }
      return clockOffsetMs;
    } finally {
      syncPromise = null;
    }
  })();

  return syncPromise;
}

// Automatically trigger skew check on server start
if (typeof window === "undefined" && process.env.NODE_ENV !== "test" && !process.env.VITEST) {
  ensureDatePatched();
  getClockSkew().catch(() => {});
}
