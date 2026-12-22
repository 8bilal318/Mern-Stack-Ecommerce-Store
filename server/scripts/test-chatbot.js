// Run:  cd server && node scripts/test-chatbot.js
// Tells you EXACTLY why the chatbot's AI part is not answering
// (missing key, wrong key, wrong model, or your network can't reach Groq).
import "dotenv/config";
import dns from "node:dns/promises";

const key = process.env.GROQ_API_KEY;
const model = process.env.CHATBOT_MODEL || "llama-3.1-8b-instant";

console.log("Model       :", model);
console.log("GROQ_API_KEY:", key ? `set (${key.slice(0, 4)}...${key.slice(-4)})` : "MISSING");
if (!key) process.exit(1);

try {
  const r = await dns.lookup("api.groq.com");
  console.log("DNS         : OK ->", r.address);
} catch (e) {
  console.log("DNS         : FAILED (", e.code, ") -> your internet/DNS/ISP cannot resolve api.groq.com");
  console.log("              Try a VPN, or change DNS to 8.8.8.8 / 1.1.1.1");
  process.exit(1);
}

try {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      max_tokens: 200,
      messages: [{ role: "user", content: "Say hi in 3 words." }],
    }),
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  console.log("HTTP status :", res.status);
  console.log(res.ok ? "SUCCESS     : " + text.slice(0, 300) : "ERROR BODY  : " + text.slice(0, 500));
  if (res.status === 401) console.log("=> API key is wrong/expired. Create a new one at console.groq.com/keys");
  if (res.status === 404 || res.status === 400) console.log("=> Model name may be wrong. Try CHATBOT_MODEL=llama-3.1-8b-instant");
  if (res.status === 429) console.log("=> Free-tier rate limit hit. Wait a minute and retry.");
} catch (e) {
  console.log("FETCH FAILED:", e.name, "|", e.cause?.code || e.cause?.message || e.message);
  console.log("=> Network problem reaching Groq (timeout/blocked). Try a VPN or different network.");
}
