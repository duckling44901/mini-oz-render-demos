// MINI OZ — 아바타 생성 API (Supabase Edge Function, Deno)
// POST { prompt: "롱다리 아니메 소녀, 보라 망토", image?: base64 JPEG/PNG, mime?: "image/jpeg" }  →  { spec: { style, body, species, ... }, provider }
// AI가 아래 JSON 스키마에 맞는 파츠 조합을 골라 주고, 브라우저(avatar.js)가 3D로 조립한다.
// 시크릿(Supabase 대시보드 → Edge Functions → Secrets) 중 있는 것을 사용:
//   GEMINI_API_KEY    → Google Gemini (무료 등급 있음, 기본 모델 gemini-3.5-flash-lite / GEMINI_MODEL 로 변경 가능)
//   ANTHROPIC_API_KEY → Claude (claude-opus-5-5)
// 둘 다 있으면 Gemini 를 먼저 쓴다.
import Anthropic from "npm:@anthropic-ai/sdk@1.8.0";

const ids = (...v: string[]) => v;
// avatar.js 의 SPEC_SCHEMA 와 같은 내용 (바꿀 때는 두 곳 모두)
const SPEC_SCHEMA = {
  type: "object",
  properties: {
    style: { type: "string", enum: ids("chibi", "flat", "anime", "pixel") },
    body: { type: "string", enum: ids("chibi", "normal", "tall") },
    species: { type: "string", enum: ids("rabbit", "cat", "bear", "fox", "dog", "mouse", "squirrel", "bird", "frog", "sheep", "robot", "ghost", "human", "dragon") },
    head: { type: "string", enum: ids("round", "wide", "tall") },
    ears: { type: "string", enum: ids("auto", "none", "cat", "bunny", "bear", "fox", "mouse", "floppy", "antenna", "horn") },
    eyes: { type: "string", enum: ids("half", "sparkle", "calm", "wink", "dot", "sharp", "sleepy") },
    mouth: { type: "string", enum: ids("smile", "open", "cat", "beak", "teeth", "flat") },
    top: { type: "string", enum: ids("none", "jacket", "hoodie", "vest", "cape", "robe", "scarf") },
    hat: { type: "string", enum: ids("none", "cap", "witch", "crown", "beanie", "helmet", "flower") },
    faceAcc: { type: "string", enum: ids("none", "goggles", "glasses", "sunglasses", "mask") },
    extras: { type: "array", items: { type: "string", enum: ids("headphones", "belt", "wings", "tail", "halo", "star", "bowtie", "backpack", "sparkle", "orbit") } },
    bodyColor: { type: "string", description: "#rrggbb" },
    outfitColor: { type: "string", description: "#rrggbb" },
    accentColor: { type: "string", description: "#rrggbb" },
    nickname: { type: "string" },
    status: { type: "string" },
  },
  required: ["style", "body", "species", "head", "ears", "eyes", "mouth", "top", "hat", "faceAcc", "extras", "bodyColor", "outfitColor", "accentColor", "nickname", "status"],
  additionalProperties: false,
};

const SYSTEM = `You design avatars for MINI OZ, a bright white 3D virtual plaza full of varied mascot characters.
Turn the user's description (usually Korean) into one avatar spec using only the allowed parts.
- style: 'chibi' (soft cel-shaded toon with colored outlines, the default), 'flat' (flat unshaded colors, minimal design), 'anime' (sharp two-tone anime shading, big detailed eyes), 'pixel' (blocky 8-bit / voxel look). Pick what the description asks for; otherwise 'chibi'.
- body: 'chibi' (2 heads tall, the default), 'normal' (about 4 heads), 'tall' (6-7 heads, long legs). Use 'tall' for words like long-legged, slim, model, tall; 'normal' for regular proportions.
- species: the closest match; if none fits, choose the closest and express the rest with outfit, accessories and colors. Use 'human' for people.
- ears: 'auto' uses the species' natural ears; override only when the description asks for different ears.
- Colors are #rrggbb. bodyColor = fur/skin (for 'human' it is the hair color). outfitColor = clothing. accentColor = hat and accessories. Favor clear, saturated or clean pastel colors that read well on a white background.
- extras: at most 4 items, only what the description implies (an empty list is fine).
- nickname: a short, cute Korean nickname (2-8 characters) fitting the character.
- status: a one-line Korean status message, at most 30 characters, in the character's voice.
If an image is attached, base the avatar on the character in the image (its proportions, style, outfit, accessories, colors and mood) using only the allowed parts.
Create an original character; if the user names an existing copyrighted character, make an original look inspired by the general vibe instead of copying it.`;

class GenError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/* ---------- Google Gemini (Interactions API, 구조화 출력) ---------- */
type Img = { data: string; mime: string } | null;

async function callGemini(prompt: string, key: string, image: Img) {
  const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
  const send = (withThinking: boolean) => fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key, "Api-Revision": "2026-05-20" },
    body: JSON.stringify({
      model,
      input: image ? [{ type: "image", data: image.data, mime_type: image.mime }, { type: "text", text: prompt }] : prompt,
      system_instruction: SYSTEM,
      response_format: { type: "text", mime_type: "application/json", schema: SPEC_SCHEMA },
      ...(withThinking ? { generation_config: { thinking_level: "minimal" } } : {}),
      store: false, // 요청·응답을 Google 서버에 저장하지 않음
    }),
  });
  let res = await send(true);
  if (res.status === 400) res = await send(false); // 모델이 thinking 설정을 지원하지 않으면 빼고 재시도
  if (res.status === 429) throw new GenError(429, "AI 요청이 많아요. 잠시 후 다시 시도해 주세요");
  if (res.status === 401 || res.status === 403) throw new GenError(500, "GEMINI_API_KEY 설정을 확인해 주세요");
  if (!res.ok) throw new GenError(502, `Gemini 오류 (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  let text = "";
  for (const step of data.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const c of step.content ?? []) if (c.type === "text" && c.text) text += c.text;
  }
  if (!text && typeof data.output_text === "string") text = data.output_text;
  if (!text) throw new GenError(502, `Gemini 응답이 비어 있어요 (${data.status ?? "unknown"})`);
  return { spec: JSON.parse(text), model };
}

/* ---------- Anthropic Claude (구조화 출력) ---------- */
async function callClaude(prompt: string, image: Img) {
  const client = new Anthropic(); // ANTHROPIC_API_KEY
  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // 안전 분류기가 거절하면 서버가 대체 모델로 재시도
      output_config: { effort: "low", format: { type: "json_schema", schema: SPEC_SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: image ? [{ type: "image", source: { type: "base64", media_type: image.mime, data: image.data } }, { type: "text", text: prompt }] : prompt }],
    } as any);
    if (response.stop_reason === "refusal") throw new GenError(422, "이 설명으로는 아바타를 만들 수 없어요");
    if (response.stop_reason === "max_tokens") throw new GenError(502, "응답이 잘렸어요. 다시 시도해 주세요");
    const text = response.content.find((b: any) => b.type === "text") as { text: string } | undefined;
    if (!text) throw new GenError(502, "빈 응답");
    return { spec: JSON.parse(text.text), model: response.model };
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) throw new GenError(429, "AI 요청이 많아요. 잠시 후 다시 시도해 주세요");
    if (err instanceof Anthropic.AuthenticationError) throw new GenError(500, "ANTHROPIC_API_KEY 설정을 확인해 주세요");
    if (err instanceof Anthropic.APIError) throw new GenError(502, `Claude 오류 (${err.status})`);
    throw err;
  }
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// 아주 단순한 남용 방지 (인스턴스 메모리 기준): IP당 1분에 6회
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  list.push(now); hits.set(ip, list);
  return list.length > 6;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (limited(ip)) return json({ error: "잠시 후 다시 시도해 주세요" }, 429);

  let prompt = "", image: Img = null;
  try {
    const body = await req.json();
    prompt = String(body?.prompt ?? "").trim().slice(0, 200);
    if (typeof body?.image === "string" && body.image) {
      const mime = ["image/jpeg", "image/png", "image/webp"].includes(body.mime) ? body.mime : "image/jpeg";
      if (body.image.length > 700_000 || !/^[A-Za-z0-9+/=]+$/.test(body.image)) return json({ error: "이미지가 너무 크거나 형식이 올바르지 않아요" }, 400);
      image = { data: body.image, mime };
    }
  } catch { /* 빈 요청 */ }
  if (!prompt) return json({ error: "prompt가 필요해요" }, 400);

  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  const claudeKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!geminiKey && !claudeKey) return json({ error: "AI 키가 설정되지 않았어요 (GEMINI_API_KEY 또는 ANTHROPIC_API_KEY)" }, 503);

  try {
    const r = geminiKey ? await callGemini(prompt, geminiKey, image) : await callClaude(prompt, image);
    return json({ spec: r.spec, provider: geminiKey ? "gemini" : "claude", model: r.model }); // 브라우저에서 normalizeSpec 으로 한 번 더 검증
  } catch (err) {
    if (err instanceof GenError) return json({ error: err.message }, err.status);
    if (err instanceof SyntaxError) return json({ error: "AI 응답을 해석하지 못했어요" }, 502);
    return json({ error: "알 수 없는 오류" }, 500);
  }
});
