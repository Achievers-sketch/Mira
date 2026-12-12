// Parsing and validation for administrator bulk-import of supporter contacts.

export interface ContactInput {
  kind: "peer" | "mentor";
  displayName: string;
  whatsapp: string; // digits only, country code first
  languages: string[];
}

export interface ParsedContacts {
  valid: ContactInput[];
  errors: { line: number; message: string }[];
}

/** Normalises Nigerian and international numbers to digits with country code. */
export function normalizeNumber(raw: string): string | null {
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (/^0[789][01]\d{8}$/.test(d)) d = "234" + d.slice(1); // Nigerian local mobile format
  return /^[1-9]\d{7,14}$/.test(d) ? d : null;
}

/** One person per line: "Name, number, peer|mentor, language;language" (kind and languages optional). */
export function parseContactLines(input: string, max = 200): ParsedContacts {
  const valid: ContactInput[] = [];
  const errors: ParsedContacts["errors"] = [];
  const seen = new Set<string>();
  const lines = input.split(/\r?\n/);
  lines.forEach((line, i) => {
    const text = line.trim();
    if (!text || valid.length >= max) return;
    const [name = "", number = "", kind = "peer", langs = ""] = text.split(",").map((p) => p.trim());
    const wa = normalizeNumber(number);
    if (name.length < 1 || name.length > 80) return void errors.push({ line: i + 1, message: "Name must be 1 to 80 characters." });
    if (!wa) return void errors.push({ line: i + 1, message: "Phone number isn't valid." });
    const k = kind.toLowerCase();
    if (k !== "peer" && k !== "mentor") return void errors.push({ line: i + 1, message: "Type must be peer or mentor." });
    if (seen.has(wa)) return void errors.push({ line: i + 1, message: "Duplicate number in this list." });
    seen.add(wa);
    valid.push({
      kind: k,
      displayName: name,
      whatsapp: wa,
      languages: langs ? langs.split(/[;|]/).map((l) => l.trim()).filter(Boolean).slice(0, 5) : [],
    });
  });
  return { valid, errors };
}
