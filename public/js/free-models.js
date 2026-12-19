// Live catalogue of no-key chat models (LLM7 + Pollinations + AI Horde anonymous).
// The lists come from the providers' own /models endpoints when HALO AI opens, so every entry is a model that
// provider says it serves right now. Nothing is guessed. Pure functions, no DOM: unit-tested in test/free-models.test.mjs.

export const URLS = {
  poll: "https://text.pollinations.ai/openai",
  llm7: "https://api.llm7.io/v1/chat/completions",
  horde: "https://oai.aihorde.net/v1/chat/completions",
};
export const LISTS = {
  poll: "https://text.pollinations.ai/models",
  llm7: "https://api.llm7.io/v1/models",
  horde: "https://oai.aihorde.net/v1/models",
};
const NAMES = { poll: "Pollinations", llm7: "LLM7", horde: "AI Horde" };
const MAX_PER_PROVIDER = 150;

// Not chat models: images, speech, embeddings and similar.
const NOT_CHAT = /(embed|whisper|tts|speech|audio|transcri|image|flux|sdxl|stable-?diffusion|dall-?e|moderation|rerank|video|music|midi)/i;

// Accepts ["a","b"], [{id|name|model}], {data:[...]} or {models:[...]} and returns clean, unique model ids.
export function modelIds(json) {
  const arr = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : [];
  const ids = arr.map((m) => (typeof m === "string" ? m : m && (m.id ?? m.name ?? m.model)))
    .map((s) => String(s ?? "").replace(/^models\//, "").trim())
    .filter((s) => s && s.length <= 100 && /^[\w.:\/@+-]+$/.test(s) && !NOT_CHAT.test(s));
  return [...new Set(ids)];
}

// Rough "how capable is this likely to be" score from the model's name. Only used to decide which models are tried
// first; a wrong guess costs a fraction of a second because HALO races providers and skips ones that fail.
export function score(id) {
  const s = String(id).toLowerCase();
  let n = 0;
  const b = /(\d{1,4}(?:\.\d+)?)\s*b(?![a-z])/.exec(s);          // parameter count in billions, e.g. "120b", "70b"
  if (b) n += Math.min(40, Math.log2(Math.max(1, +b[1])) * 5);
  if (/\b(r1|reasoner|thinking|think|o1|o3|o4|qwq|magistral)\b|-r1|deepseek-v3|deepseek-r/.test(s)) n += 14;  // reasoning
  if (/gpt-?5|gpt-?4\.1|gpt-?4o|claude|gemini.*pro|grok|kimi|glm|qwen3|llama-?4|llama-?3\.[1-9]|mistral-large|large|opus|sonnet|command-r|nemotron/.test(s)) n += 12;
  if (/gpt-oss/.test(s)) n += 8;
  if (/mini|small|nano|lite|tiny|fast|flash-lite|instant|\b(1|2|3|4)b\b|haiku/.test(s)) n -= 10;
  if (/preview|beta|experimental/.test(s)) n -= 2;
  return Math.round(n * 10) / 10;
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

// lists: { llm7: [ids], poll: [ids], horde: [ids] }.  known: ["<url>|<model>", ...] already present in HALO (skipped).
// Returns provider entries in the shape HALO's provider registry uses, best first.
export function buildEntries(lists, known = []) {
  const have = new Set(known);
  const out = [];
  for (const key of ["poll", "llm7", "horde"]) {
    const ids = (lists[key] || []).filter((m) => !have.has(`${URLS[key]}|${m}`)).slice(0, MAX_PER_PROVIDER);
    for (const m of ids) {
      out.push({
        id: `cat-${key}-${slug(m)}`,
        name: `${NAMES[key]} · ${m}`,
        url: URLS[key],
        model: m,
        // LLM7 accepts the literal "unused" as a key; AI Horde accepts the anonymous key.
        ...(key === "llm7" ? { auth: 1, key: "unused" } : {}),
        ...(key === "horde" ? { auth: 1, key: "0000000000" } : {}),
        cat: 1,
        score: score(m),
      });
    }
  }
  const seen = new Set();
  return out.filter((e) => !seen.has(e.id) && seen.add(e.id)).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
