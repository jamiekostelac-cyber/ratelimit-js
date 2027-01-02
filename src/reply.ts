/** Some Redis clients decode integer replies as decimal strings. */
export function integerReply(value: unknown): number {
  const number = typeof value === "string" && /^[+-]?\d+$/.test(value) ? Number(value) : value;
  if (typeof number !== "number" || !Number.isSafeInteger(number)) {
    throw new TypeError("Invalid Redis integer reply");
  }
  return number;
}

export function tupleReply(value: unknown, length: number): number[] {
  if (!Array.isArray(value) || value.length !== length) {
    throw new TypeError("Invalid Redis tuple reply");
  }
  return Array.from(value, integerReply);
}

/** Multi-region HGETALL returns alternating request IDs and numeric rates. */
function hashRate(value: unknown): number {
  if (typeof value !== "number" &&
      (typeof value !== "string" || !/^[+-]?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?$/.test(value))) {
    throw new TypeError("Invalid Redis hash rate");
  }
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > Number.MAX_SAFE_INTEGER) {
    throw new TypeError("Invalid Redis hash rate");
  }
  return number;
}

export function windowReply(value: unknown, requireRequest = false) {
  if (!Array.isArray(value) || value.length % 2 !== 0 || (requireRequest && value.length === 0)) {
    throw new TypeError("Invalid Redis window reply");
  }
  const ids: string[] = [];
  let used = 0;
  for (let i = 0; i < value.length; i += 2) {
    const rawId = value[i];
    const id = typeof rawId === "number" && /^\d{16}$/.test(String(rawId))
      ? String(rawId)
      : rawId;
    if (typeof id !== "string" || !id) {
      throw new TypeError("Invalid Redis request ID");
    }
    ids.push(id);
    used += hashRate(value[i + 1]);
    if (!Number.isFinite(used) || Math.abs(used) > Number.MAX_SAFE_INTEGER) {
      throw new TypeError("Invalid Redis hash rate");
    }
  }
  return { ids, used };
}

export function slidingReply(value: unknown) {
  // Lua booleans are returned as 1 (allowed) and null (denied).
  if (!Array.isArray(value) || value.length !== 3 ||
      (value[2] !== null && integerReply(value[2]) !== 1)) {
    throw new TypeError("Invalid Redis sliding window reply");
  }
  return {
    current: windowReply(value[0]),
    previous: windowReply(value[1]),
    success: value[2] !== null,
  };
}
