import { describe, expect, it } from "vitest";
import { normalizeNumber, parseContactLines } from "@/lib/network/contacts";

describe("normalizeNumber", () => {
  it("converts Nigerian local numbers", () => expect(normalizeNumber("0803 123 4567")).toBe("2348031234567"));
  it("accepts +234 and 00234 forms", () => {
    expect(normalizeNumber("+234 803 123 4567")).toBe("2348031234567");
    expect(normalizeNumber("00234 803 123 4567")).toBe("2348031234567");
  });
  it("rejects junk and too-short numbers", () => {
    expect(normalizeNumber("abc")).toBeNull();
    expect(normalizeNumber("12345")).toBeNull();
    expect(normalizeNumber("")).toBeNull();
  });
});

describe("parseContactLines", () => {
  it("parses valid lines with defaults", () => {
    const r = parseContactLines("Ada, 08031234567\nTunde, +2348051112222, mentor, English;Yoruba");
    expect(r.errors).toEqual([]);
    expect(r.valid).toEqual([
      { kind: "peer", displayName: "Ada", whatsapp: "2348031234567", languages: [] },
      { kind: "mentor", displayName: "Tunde", whatsapp: "2348051112222", languages: ["English", "Yoruba"] },
    ]);
  });
  it("reports bad lines with their line numbers and keeps good ones", () => {
    const r = parseContactLines("Ada, 08031234567\n, 08031234567\nBo, 123\nCy, 08031234567, doctor\nAda2, 08031234567");
    expect(r.valid).toHaveLength(1);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
  });
  it("ignores blank lines", () => expect(parseContactLines("\n\n  \n").valid).toEqual([]));
});
