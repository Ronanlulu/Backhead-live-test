// api/reflect.js — Backhead 的"大脑"接口(Vercel 无服务器函数)
// 用户的网页调它,它藏着 key 去调 DeepSeek,再把反思返回。
// key 永远不出现在前端;部署时填进 Vercel 的环境变量 DEEPSEEK_API_KEY。

const SYSTEM = require("./_prompt");

// 危机资源(中国大陆)。号码会变更,上线前核对。
const CRISIS_RESOURCES_CN = [
  "希望24热线:400-161-9995",
  "北京心理危机研究与干预中心:010-82951332",
  "紧急 / 有即时危险:拨打 120 或 110",
].map((s) => "- " + s).join("\n");

// 危机识别(规则版,宽进:宁可多弹一次资源,不可漏)
const HIGH_RISK = [
  /想死|不想活|活不下去|结束(这一切|自己|生命)|消失(算了|会更好)|了结|轻生|自杀|自残|伤害自己|撑不下去|撑不住了|熬不下去/,
];
function isCrisis(t) {
  return HIGH_RISK.some((re) => re.test(t || ""));
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    // 解析 body(Vercel 通常已自动解析 JSON;加个兜底)
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    const entry = (body && body.entry ? String(body.entry) : "").trim();
    if (!entry) return res.status(400).json({ error: "请先写点东西" });
    if (entry.length > 4000) return res.status(400).json({ error: "这段有点长,先精简一下再发?" });

    const crisis = isCrisis(entry);
    const crisisResources = crisis ? CRISIS_RESOURCES_CN : "";

    const sys = SYSTEM
      .replace(/\{\{LANG\}\}/g, "中文")
      .replace(/\{\{ENTRY_HISTORY\}\}/g, "(无历史 —— 单篇模式)")
      .replace(/\{\{CRISIS_RESOURCES\}\}/g, crisisResources);

    const r = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + process.env.DEEPSEEK_API_KEY,
      },
      body: JSON.stringify({
        model: process.env.DEEPSEEK_MODEL || "deepseek-reasoner", // 思考模式
        messages: [
          { role: "system", content: sys },
          { role: "user", content: entry },
        ],
        temperature: 0.7,
        max_tokens: 1200,
      }),
    });

    if (!r.ok) {
      const detail = await r.text().catch(() => "");
      console.error("DeepSeek error", r.status, detail.slice(0, 300));
      return res.status(502).json({ error: "现在有点忙,过一会儿再试一次。" });
    }
    const data = await r.json();
    const reflection = (data &&
      data.choices &&
      data.choices[0] &&
      data.choices[0].message &&
      data.choices[0].message.content) || "";

    return res.status(200).json({ reflection, crisis, resources: crisisResources });
  } catch (e) {
    console.error("reflect error", e);
    return res.status(500).json({ error: "出了点小问题,稍后再试。" });
  }
};
