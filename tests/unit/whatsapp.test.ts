import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseCommand, parseInbound, splitForWhatsApp } from "@/lib/whatsapp/parse";
import { hashLinkCode, newLinkCode, verifySignature } from "@/lib/whatsapp/signature";
import { handleInbound, type HandlerDeps, type LinkRecord, type WhatsAppStore } from "@/lib/whatsapp/handler";
import type { ChatMessage, ChatStore, ModelClient } from "@/lib/chat/service";
import type { Entitlements } from "@/lib/entitlements";

const SECRET = "app-secret";
const sign = (body: string) => "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex");

describe("verifySignature", () => {
  it("accepts a correct signature", () => expect(verifySignature("{}", sign("{}"), SECRET)).toBe(true));
  it("rejects a tampered body", () => expect(verifySignature("{ }", sign("{}"), SECRET)).toBe(false));
  it("rejects a wrong secret", () => expect(verifySignature("{}", sign("{}"), "other")).toBe(false));
  it("rejects missing or malformed headers", () => {
    expect(verifySignature("{}", null, SECRET)).toBe(false);
    expect(verifySignature("{}", "sha1=abc", SECRET)).toBe(false);
    expect(verifySignature("{}", "sha256=zz", SECRET)).toBe(false);
  });
  it("rejects when no secret is configured", () => expect(verifySignature("{}", sign("{}"), "")).toBe(false));
});

describe("link codes", () => {
  it("are 8 unambiguous characters and hash deterministically, case-insensitively", () => {
    const code = newLinkCode((n) => Uint8Array.from({ length: n }, (_, i) => i * 37));
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(hashLinkCode(code.toLowerCase(), "s")).toBe(hashLinkCode(code, "s"));
    expect(hashLinkCode(code, "s")).not.toBe(hashLinkCode(code, "t"));
  });
});

describe("parseInbound", () => {
  const wrap = (messages: unknown[]) => ({ entry: [{ changes: [{ value: { messages } }] }] });
  it("extracts text messages", () => {
    const out = parseInbound(wrap([{ id: "wamid.1", from: "2348012345678", type: "text", text: { body: "hi" } }]));
    expect(out).toEqual([{ id: "wamid.1", from: "2348012345678", type: "text", text: "hi" }]);
  });
  it("keeps non-text messages with empty text", () => {
    expect(parseInbound(wrap([{ id: "w", from: "2348012345678", type: "image" }]))[0].text).toBe("");
  });
  it("ignores malformed senders, statuses and junk", () => {
    expect(parseInbound(wrap([{ id: "w", from: "abc", type: "text", text: { body: "x" } }]))).toEqual([]);
    expect(parseInbound({ entry: [{ changes: [{ value: { statuses: [{}] } }] }] })).toEqual([]);
    expect(parseInbound(null)).toEqual([]);
    expect(parseInbound("nope")).toEqual([]);
  });
});

describe("parseCommand", () => {
  it("recognises link codes", () => expect(parseCommand("LINK abcd2345")).toEqual({ kind: "link", code: "ABCD2345" }));
  it("recognises opt-out and opt-in words", () => {
    expect(parseCommand(" Stop. ").kind).toBe("stop");
    expect(parseCommand("UNSUBSCRIBE").kind).toBe("stop");
    expect(parseCommand("start").kind).toBe("start");
  });
  it("treats everything else as chat, including sentences containing command words", () => {
    expect(parseCommand("please stop the thoughts in my head").kind).toBe("chat");
    expect(parseCommand("I feel low").kind).toBe("chat");
  });
});

describe("splitForWhatsApp", () => {
  it("keeps short text whole and splits long text under the cap", () => {
    expect(splitForWhatsApp("hello")).toEqual(["hello"]);
    const parts = splitForWhatsApp("word ".repeat(2000), 3500);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 3500)).toBe(true);
  });
  it("returns nothing for blank text", () => expect(splitForWhatsApp("   ")).toEqual([]));
});

// ── handler with fakes ──
const plusEnt = (over: Partial<Entitlements> = {}): Entitlements => ({
  plan: "plus", planNotYetAvailable: false, aiChat: true, monthlyAiMessageLimit: 100,
  humanSupportSessionsPerMonth: 2, browseProfessionals: true, bookAppointments: true,
  whatsappChat: true, supportContacts: true, voiceCall: true, partnerOrganizations: false, ...over,
});

function setup(opts: { link?: LinkRecord | null; ent?: Entitlements; completeLink?: "ok" | "invalid" | "taken"; reply?: string[] } = {}) {
  const sent: string[] = [];
  const calls: string[] = [];
  const seen = new Set<string>();
  const messages: ChatMessage[] = [];
  const store: WhatsAppStore = {
    claimEvent: async (id) => (seen.has(id) ? false : (seen.add(id), true)),
    findByWaId: async () => (opts.link === undefined ? { userId: "u1", status: "verified", optedOut: false, conversationId: null } : opts.link),
    completeLink: async () => opts.completeLink ?? "ok",
    setOptedOut: async (_u, v) => void calls.push(`optedOut=${v}`),
    setConversation: async (_u, c) => void calls.push(`conv=${c}`),
    entitlements: async () => opts.ent ?? plusEnt(),
    crisisLines: async () => [{ label: "Verified Line", phone: "0800-TEST" }],
  };
  const chatStore: ChatStore = {
    getConversation: async (id) => ({ id, user_id: "u1" }),
    createConversation: async () => ({ id: "conv-1" }),
    consume: async () => ({ status: "ok", eventId: "e1" }),
    refund: async () => {},
    addMessage: async (m) => void messages.push({ role: m.role, content: m.content }),
    recentMessages: async () => messages.slice(),
    touchConversation: async () => {},
  };
  const model: ModelClient = {
    async *stream() {
      for (const c of opts.reply ?? ["I'm ", "here."]) yield c;
    },
  };
  const deps: HandlerDeps = {
    store, chatStore, model, siteUrl: "https://mira.test",
    hash: (c) => `h(${c})`, send: async (_to, text) => void sent.push(text),
  };
  const msg = (text: string, id = "m" + Math.random()) => ({ id, from: "2348012345678", type: "text", text });
  return { deps, sent, calls, msg };
}

describe("handleInbound", () => {
  it("replies with the AI answer for a verified, entitled, opted-in user", async () => {
    const t = setup();
    await handleInbound(t.deps, t.msg("I feel low"));
    expect(t.sent).toEqual(["I'm here."]);
    expect(t.calls).toContain("conv=conv-1");
  });

  it("processes a duplicate delivery only once", async () => {
    const t = setup();
    const m = t.msg("hello", "same-id");
    await handleInbound(t.deps, m);
    await handleInbound(t.deps, m);
    expect(t.sent).toHaveLength(1);
  });

  it("links a number with a valid code and refuses bad or taken ones", async () => {
    const ok = setup({ completeLink: "ok", link: null });
    await handleInbound(ok.deps, ok.msg("LINK ABCD2345"));
    expect(ok.sent[0]).toMatch(/connected/i);
    const bad = setup({ completeLink: "invalid", link: null });
    await handleInbound(bad.deps, bad.msg("LINK ABCD2345"));
    expect(bad.sent[0]).toMatch(/expired/i);
    const taken = setup({ completeLink: "taken", link: null });
    await handleInbound(taken.deps, taken.msg("LINK ABCD2345"));
    expect(taken.sent[0]).toMatch(/already connected/i);
  });

  it("does not run the AI for unlinked or pending numbers", async () => {
    for (const link of [null, { userId: "u1", status: "pending" as const, optedOut: false, conversationId: null }]) {
      const t = setup({ link });
      await handleInbound(t.deps, t.msg("hello there"));
      expect(t.sent[0]).toMatch(/isn't connected/i);
    }
  });

  it("STOP opts out, and an opted-out user then gets silence until START", async () => {
    const t = setup();
    await handleInbound(t.deps, t.msg("STOP"));
    expect(t.calls).toContain("optedOut=true");
    const out = setup({ link: { userId: "u1", status: "verified", optedOut: true, conversationId: null } });
    await handleInbound(out.deps, out.msg("hello?"));
    expect(out.sent).toEqual([]);
    await handleInbound(out.deps, out.msg("START"));
    expect(out.calls).toContain("optedOut=false");
  });

  it("does not use the AI when the plan lacks WhatsApp chat", async () => {
    const t = setup({ ent: plusEnt({ whatsappChat: false, plan: "free" }) });
    await handleInbound(t.deps, t.msg("hello"));
    expect(t.sent[0]).toMatch(/Mira Plus/);
  });

  it("adds verified crisis contacts to a reply when crisis language is detected", async () => {
    const t = setup({ reply: ["I'm so sorry you feel this way."] });
    await handleInbound(t.deps, t.msg("I want to kill myself"));
    expect(t.sent[0]).toContain("emergency services");
    expect(t.sent[0]).toContain("Verified Line: 0800-TEST");
  });

  it("NEW clears the conversation; non-text messages get a gentle note", async () => {
    const t = setup();
    await handleInbound(t.deps, t.msg("new"));
    expect(t.calls).toContain("conv=null");
    await handleInbound(t.deps, { id: "img", from: "2348012345678", type: "image", text: "" });
    expect(t.sent.at(-1)).toMatch(/text messages/);
  });

  it("apologises rather than sending an empty reply when the model fails", async () => {
    const t = setup({ reply: [] });
    await handleInbound(t.deps, t.msg("hello"));
    expect(t.sent[0]).toMatch(/couldn't reply/i);
  });
});
