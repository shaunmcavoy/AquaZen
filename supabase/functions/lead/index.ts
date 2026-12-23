// Find your Zen lead intake for AquaZen.
// Saves the lead, emails Shaun the answers and his private recommendation,
// and sends the customer a thank-you that explains why we work this way.
// Secrets: RESEND_API_KEY (required for email). Team emails go to whoever has "New leads" ticked on the Team page; LEAD_TO is only the fallback.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const FROM = "Shaun at AquaZen <shaun@mail.aquazen.ca>";
const REPLY_TO = "shaun@aquazen.ca";
// When Noah registers the coupon in the builder, the email comes from him (Dec 6, 2026: noah@aquazen.ca is an alias on Shaun's inbox).
const NOAH_FROM = "Noah at AquaZen <noah@mail.aquazen.ca>";
const NOAH_REPLY_TO = "noah@aquazen.ca";
const PHONE = "236-304-4424";
const SITE = "https://aquazen.ca";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

function esc(s: unknown) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function clip(s: unknown, n: number) {
  return String(s ?? "").trim().slice(0, n);
}

async function sendEmail(key: string, msg: Record<string, unknown>) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(msg),
  });
  if (!r.ok) console.error("resend", r.status, await r.text());
  return r.ok;
}

// Hot tubs Find your Zen may show; the browser sends their slugs and we only trust these.
const TUBS: Record<string, [string, string, string]> = {
  brook: ["Brook", "series-one", "Series One"], zephyr: ["Zephyr", "series-one", "Series One"],
  cypress: ["Cypress", "series-one", "Series One"], cove: ["Cove", "series-one", "Series One"],
  sierra: ["Sierra", "series-two", "Series Two"], harmony: ["Harmony", "series-two", "Series Two"],
  eden: ["Eden", "series-two", "Series Two"], aspen: ["Aspen", "series-two", "Series Two"],
  calma: ["Calma", "series-two", "Series Two"], cascade: ["Cascade", "series-three", "Series Three"],
  serenity: ["Serenity", "series-three", "Series Three"], zenith: ["Zenith", "series-three", "Series Three"],
  solstice: ["Solstice", "series-three", "Series Three"],
};

function pickCard(slug: string, label: string) {
  const [name, series, seriesName] = TUBS[slug];
  const url = `${SITE}/hot-tubs/${series}/${slug}/`;
  return `<td width="50%" valign="top" style="padding:0 6px">
<a href="${url}" style="text-decoration:none;color:#1d1d1f"><img src="${SITE}/assets/img/email/${slug}.jpg" alt="The ${name}" width="230" style="display:block;width:100%;max-width:230px;height:auto;border-radius:12px;background:#f5f5f7">
<p style="margin:10px 0 2px;font-size:12px;font-weight:600;color:#347c6e">${label}</p>
<p style="margin:0;font-size:18px;font-weight:700">The ${name}</p>
<p style="margin:2px 0 0;font-size:13px;color:#6e6e73">${seriesName}</p></a></td>`;
}

function shell(inner: string) {
  return `<!doctype html><html><body style="margin:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif;color:#1d1d1f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:18px">
<tr><td style="background:#ffffff;border-radius:18px 18px 0 0;padding:28px 32px 20px;border-bottom:1px solid #e8e8ed"><img src="${SITE}/assets/img/logo-dark-email.png" alt="AquaZen" width="150" height="91" style="display:block;border:0"></td></tr>
<tr><td style="padding:32px;font-size:16px;line-height:1.55">${inner}</td></tr>
</table>
<p style="font-size:12px;color:#86868b;margin:20px 0 0">Aqua Zen Wellness Consulting, operating as AquaZen. Burnaby, BC.</p>
</td></tr></table></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  let b: Record<string, any>;
  try {
    b = await req.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }

  // Honeypot: bots fill the hidden website field. Pretend it worked.
  if (clip(b.website, 200)) return json({ ok: true });

  const first = clip(b.first_name, 80);
  const last = clip(b.last_name, 80);
  const email = clip(b.email, 200).toLowerCase();
  const phone = clip(b.phone, 40);
  const city = clip(b.city, 80);
  const bestTime = clip(b.best_time, 20);
  const visit = clip(b.visit, 40);
  const meet = String(b.meet ?? "");
  const phoneFirst = meet === "phone", emailFirst = meet === "email";
  const rec = clip(b.recommendation, 500);
  const answers = typeof b.answers === "object" && b.answers ? b.answers : {};
  const readable: Record<string, string> = typeof b.readable === "object" && b.readable ? b.readable : {};
  // Readiness drives the next step (Dec 23, 2026, Arbutus SELL-NEXT-STEP-001): active ("within a couple of weeks")
  // = a call to book the free in-home consultation; future / exploring = nurture by email, not a cold call.
  const intent = String((answers as Record<string, unknown>).intent ?? "");
  const readiness = String((answers as Record<string, unknown>).readiness ?? "");
  const activeNow = intent === "consultation" || readiness === "active";

  // Dec 5, 2026 (Shaun): only a phone number OR an email is required; the name helps but isn't required.
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), phoneOk = phone.replace(/\D/g, "").length >= 10;
  if (email && !emailOk) return json({ error: "Check the email address" }, 400);
  if (phone && !phoneOk) return json({ error: "Add a phone number with area code" }, 400);
  if (!emailOk && !phoneOk) return json({ error: "A phone number or an email is required" }, 400);
  const firstOr = first || "there";

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // $500 coupon (Shaun, Dec 6, 2026): everyone who sends Find your Zen at the end of the presentation gets a personal
  // code toward any Series Two or Series Three hot tub. Hot tub leads only (the presentation never asks swim spa / mini pool).
  const src = String((answers as Record<string, unknown>).source ?? "");
  // The coupon: everyone who sends it at the end of the presentation, and anyone Noah registers in the builder (Find your Zen page too).
  const regBy = String(b.readable?.["Registered by"] ?? "");
  // ...and anyone who registers it in the coupon box on Your hot tub (Shaun, Dec 6, 2026).
  // ...and anyone who saves their two on Your hot tub (Save my two, Dec 14, 2026).
  // The value-led capture (Dec 23, 2026) is the save-your-two surface too, so it grants the coupon and sends the save email.
  const saveTwo = regBy.startsWith("Save my two") || regBy.startsWith("Value-led capture");
  const wantsCoupon = src.startsWith("presentation") || regBy.startsWith("Noah") || regBy.startsWith("The coupon box") || saveTwo;
  const base = (first.normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 8)) ||
    Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]).join("");
  const lead = {
    first_name: first || "(no name)", last_name: last || null, email: email || null, phone: phone || null, city: city || null,
    best_time: bestTime || null, answers, recommendation: rec || null,
    email_ok: !!b.email_ok, newsletter: !!b.newsletter, sms_ok: !!b.sms_ok && !!phone,
  };
  let coupon = "";
  let row: { id: string } | null = null, error: unknown = null;
  for (let i = 0; i < 6; i++) {
    coupon = wantsCoupon ? `ZEN-${base}${i ? Math.floor(Math.random() * 90 + 10) : ""}-500` : "";
    const r = await db.from("leads").insert({ ...lead, coupon: coupon || null }).select("id").single();
    row = r.data; error = r.error;
    if (!error || !wantsCoupon || !String((error as { message?: string }).message ?? "").includes("leads_coupon_key")) break;
  }
  if (error || !row) {
    console.error("insert", error);
    return json({ error: "Could not save" }, 500);
  }

  // Also put them on the staff portal's Customers tab as an unassigned lead, so a sale can be written up from it.
  let assess = "", ptoken = "";
  try {
    const stamp = new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver", year: "numeric", month: "short", day: "numeric" });
    const notes = [`Find your Zen (${stamp}), from the website:`,
      ...Object.entries(readable).map(([q, a]) => `- ${q}: ${a}`),
      `- Best time to call: ${bestTime || "not given"}`,
      `- ${phoneFirst ? "Wants a phone call first (no in-home consultation yet)" : emailFirst ? "Wants an email first (no call or in-home consultation yet)" : `In-home consultation: ${visit ? `asked for ${visit}` : "call to set a time"}`}`,
      (answers as Record<string, unknown>).interested_in ? `- Looked at: ${clip((answers as Record<string, unknown>).interested_in, 80)}` : "",
      rec ? `- Suggested (Shaun only): ${rec}` : "",
      coupon ? `- $500 coupon: ${coupon} (any Series Two or Series Three hot tub)` : ""].filter(Boolean).join("\n");
    const { data: existing } = email
      ? await db.from("customers").select("id, notes").ilike("email", email).limit(1).maybeSingle()
      : await db.from("customers").select("id, notes").eq("cell", phone).limit(1).maybeSingle();
    if (existing) {
      const u = await db.from("customers").update({ cell: phone || undefined, city_pc: city || undefined, coupon: coupon || undefined, notes: [notes, existing.notes].filter(Boolean).join("\n\n").slice(0, 8000) }).eq("id", existing.id).select("assess_token, profile_token").single();
      assess = String(u.data?.assess_token ?? ""); ptoken = String(u.data?.profile_token ?? "");
    } else {
      const ins = await db.from("customers").insert({ name: [first, last].filter(Boolean).join(" ") || "Website lead (no name)", email: email || null, cell: phone || null, city_pc: city || null, heard_about: "Website: Find your Zen", coupon: coupon || null, notes }).select("assess_token, profile_token").single();
      assess = String(ins.data?.assess_token ?? ""); ptoken = String(ins.data?.profile_token ?? "");
    }
  } catch (e) { console.error("customer from lead", e); }

  // The dashboard secret was saved as RESENC_API_KEY; accept either name.
  const key = Deno.env.get("RESEND_API_KEY") || Deno.env.get("RESENC_API_KEY");
  if (!key) {
    console.error("RESEND_API_KEY not set; lead saved without emails", row.id);
    return json({ ok: true, emailed: false, coupon: coupon || undefined, assess: assess || undefined });
  }

  // Everyone on the team with "New leads" ticked on the Team page (Dec 10, 2026); Shaun if nobody has it on.
  // Keep the defaults in step with NOTIFY_DEFAULTS in _shared/common.ts.
  let to: string[] = [];
  try {
    const { data: team } = await db.from("profiles").select("email, role, notify").in("role", ["admin", "staff"]).eq("active", true);
    to = (team ?? []).filter((p) => Array.isArray(p.notify) ? p.notify.includes("leads") : p.role === "admin").map((p) => String(p.email).toLowerCase());
  } catch (e) { console.error("lead recipients", e); }
  if (!to.length) to = [Deno.env.get("LEAD_TO") || "shaun@aquazen.ca"];
  const pk = Array.isArray(b.picks) ? (b.picks as unknown[]).map((x) => String(x)).filter((x) => x in TUBS).slice(0, 2) : [];
  const who = first || "them";
  const timeNote = bestTime && bestTime !== "Any time" ? ` (best time: ${bestTime.toLowerCase()})` : "";
  // The three things Shaun needs first (Dec 5, 2026): how they want to talk, the day, and the hot tubs they were shown.
  const wants = phoneFirst ? "A phone call first"
    : emailFirst ? "An email first"
    : meet === "home" ? (visit ? `In-home consultation on ${visit}` : "In-home consultation, call to pick a day")
    : saveTwo ? (activeNow ? "Ready within a couple of weeks \u2014 asked for a call"
        : readiness === "future" ? "Saved their two \u2014 nurture (next few months)"
        : readiness === "exploring" ? "Saved their two \u2014 nurture (just looking)"
        : (phone ? "Saved their two, left a phone number" : "Saved their two (email only)"))
    : regBy.startsWith("Noah") ? "Coupon registered by Noah in the builder" : regBy.startsWith("The coupon box") ? (phone ? "Registered the $500 coupon on Your hot tub and wants a call" : "Registered the $500 coupon on Your hot tub (email only)") : "Not asked yet: on the call, offer an in-home consultation or a call first";
  const todo = emailFirst
    ? (emailOk ? `Email ${who} their two matches and answer their questions.` : `They asked for email but gave only a phone number. Call ${who}.`)
    : phoneFirst
      ? (phoneOk ? `Call ${who}${timeNote} to talk it through.` : `They asked for a call but gave only an email. Email ${who} for a good number and time.`)
      : saveTwo
        ? (activeNow
            ? (phoneOk ? `Call ${who}${timeNote} to book the free in-home consultation. They're ready within a couple of weeks.` : `They're ready within a couple of weeks but gave only an email. Email ${who} to set up the in-home consultation.`)
            : (emailOk ? `Email ${who} their two matches and a few honest tips. They're ${readiness === "future" ? "hoping for the next few months" : "just looking for now"}, so nurture by email and let them come back, no cold call.` : `They saved their two but gave only a phone number. Reach ${who}.`))
        : visit
          ? (phoneOk ? `Call ${who}${timeNote} to confirm a time on ${visit}.` : `Email ${who} to confirm a time on ${visit} (no phone given).`)
          : (phoneOk ? `Call ${who}${timeNote} to book the in-home consultation.` : `Email ${who} to book the in-home consultation (no phone given).`);
  const reach = [phoneOk ? `Phone: ${phone}` : "", emailOk ? `Email: ${email}` : ""].filter(Boolean).join(" · ");
  const keyRow = (k: string, v: string) => `<tr><td style="padding:6px 0;color:#6e6e73;width:38%;vertical-align:top">${k}</td><td style="padding:6px 0 6px 12px;font-weight:700">${v}</td></tr>`;
  const name = [first, last].filter(Boolean).join(" ") || "No name given";
  const rows = Object.entries(readable).map(([q, a]) =>
    `<tr><td style="padding:8px 0;border-top:1px solid #eee;color:#6e6e73;vertical-align:top;width:45%">${esc(q)}</td><td style="padding:8px 0 8px 12px;border-top:1px solid #eee;font-weight:600">${esc(a)}</td></tr>`
  ).join("");

  // The AquaZen $500 coupon in the email (Dec 6, 2026): the artwork is a picture, because Gmail's dark mode recolours
  // HTML colours (Shaun saw it go grey on his phone) but never pictures; their own code sits right under it as plain text.
  const couponHtml = (code: string) => `
<img src="${SITE}/assets/img/email/coupon-500.png" width="520" alt="AquaZen coupon: $500 off your Series Two or Series Three hot tub. Toward the purchase of any new AquaSolus Series Two or Series Three hot tub from AquaZen. One per household." style="display:block;width:100%;max-width:520px;height:auto;border:0;margin:0 0 12px">
<p style="margin:0 0 6px;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#6e6e73;font-weight:700">Your code</p>
<p style="margin:0 0 22px;font-size:28px;font-weight:800;letter-spacing:2px">${esc(code)}</p>`;

  const staff = shell(`
<h1 style="font-size:24px;margin:0 0 6px">New Find your Zen lead</h1>
<p style="margin:0 0 18px;color:#1d1d1f;font-weight:600">${esc(todo)}</p>
<div style="margin:0 0 22px;padding:14px 18px;background:#f5f5f7;border-radius:12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px">
${keyRow("Wants", esc(wants))}
${keyRow("Reach them by", esc(reach || "No contact given"))}
${bestTime ? keyRow("Best time", esc(bestTime)) : ""}
${coupon ? keyRow("$500 coupon", `${esc(coupon)} <span style="font-weight:400;color:#6e6e73">(Series Two or Three; counts toward Noah's extra-off limit)</span>`) : ""}
${pk.length ? keyRow("Recommended", esc(pk.map((k, i) => `${TUBS[k][0]} (${TUBS[k][2]}${i === 0 ? ", best fit" : ", one step up"})`).join(" and "))) : ""}
</table></div>
<p style="margin:0 0 4px;font-size:20px;font-weight:700">${esc(name)}</p>
<p style="margin:0">${phoneOk ? `<a href="tel:${esc(phone.replace(/[^\d+]/g, ""))}" style="color:#347c6e">${esc(phone)}</a> &nbsp; ` : ""}${emailOk ? `<a href="mailto:${esc(email)}" style="color:#347c6e">${esc(email)}</a>` : ""}</p>
${city ? `<p style="margin:4px 0 0;color:#6e6e73">${esc(city)}</p>` : ""}
${rec ? `<div style="margin:24px 0;padding:16px 18px;background:#eef6f2;border-radius:12px"><strong>Suggested starting point (only you see this):</strong><br>${esc(rec)}</div>` : ""}
${pk.length === 2 ? `<p style="margin:0 0 10px;font-weight:700">The two hot tubs they were shown</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px"><tr>${pickCard(pk[0], "Best fit")}${pickCard(pk[1], TUBS[pk[0]][1] === "series-three" ? "Also worth a look" : "One series up")}</tr></table>` : ""}
<p style="margin:0 0 6px;font-weight:700">Their answers</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px">${rows}</table>
<p style="margin:20px 0 0;font-size:13px;color:#6e6e73">Emails about their search: ${b.email_ok ? "yes" : "no"}. Texts: ${b.sms_ok && phone ? "yes" : "no"}. AquaZen notes: ${b.newsletter ? "yes" : "no"}.</p>`);

  const picksHtml = pk.length === 2 ? `
<p style="margin:0 0 12px">From your answers, these are the two I'd recommend:</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr>${pickCard(pk[0], "Your best fit")}${pickCard(pk[1], TUBS[pk[0]][1] === "series-three" ? "Also worth a look" : "One series up")}</tr></table>
<p style="margin:0 0 14px">Specs only go so far. When we meet, we'll find the one that fits you best, plan how we get it there and what you need ready for delivery day, and I'll show you the one detail that decides how little time you'll spend on your water.</p>` : "";

  const customer = shell(`
<h1 style="font-size:24px;margin:0 0 16px">Thank you${first ? `, ${esc(first)}` : ""}.</h1>
<p style="margin:0 0 14px">${emailFirst ? "I've got your answers. Your two matches are below, and I'll follow up by email to answer any questions you have, which means you can take your time." : `I've got your answers, and I'll ${phoneOk ? "call" : "email"} you${bestTime && bestTime !== "Any time" ? ` in the ${esc(bestTime.toLowerCase())}` : ""} ${visit ? `to confirm a time for your in-home consultation on ${esc(visit)}` : phoneFirst ? "to talk it through" : "to set up your in-home consultation"}.`}</p>
${coupon ? `<p style="margin:0 0 12px">${src.startsWith("presentation") ? "And here's your thank-you for giving us 5 minutes" : "And here's your thank-you for finding your Zen"}: $500 off any Series Two or Series Three hot tub, on top of the season of giving back. It never expires.${phone ? " I'll give you a call to answer your questions." : ""}</p>${couponHtml(coupon)}` : ""}
${coupon && pk.length && b.readable && b.readable["Registered by"] ? `<p style="margin:0 0 18px"><a href="${SITE}/your-hot-tub/?m=${pk.join(",")}${coupon ? `&c=${encodeURIComponent(coupon)}` : ""}" style="display:inline-block;background:#1d1d1f;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">Back to building yours</a></p>` : ""}
${picksHtml}
<p style="margin:0 0 14px">Here's why I start with questions instead of a sales pitch. The reason people want a hot tub is they actually want a place of peace: twenty minutes a night where the phones stay inside and you can actually breathe and talk to the people you love. The right hot tub is the one built for exactly how you'll use it.</p>
<p style="margin:0 0 14px">So I read every answer myself. When we talk, I'll tell you exactly which hot tub I'd choose for your family, and why.</p>
<p style="margin:0 0 24px">Can't wait for my call? Call or text me any time at <a href="tel:+12363044424" style="color:#347c6e">${PHONE}</a>, or just reply to this email.</p>
<p style="margin:0">Talk soon,<br><strong>Shaun McAvoy</strong><br>AquaZen, Burnaby, BC</p>`);

  // Save my two (Dec 14, 2026, Shaun: give 5 to 10 times more than we ask): their two saved, with prices and
  // everything included, today's package kept, a free delivery assessment, a stock heads-up, the presentation and the coupon.
  let saveMail = "";
  if (saveTwo && pk.length) {
    const { data: pc } = await db.from("product_costs").select("model, msrp, sale_price").eq("product_type", "hot_tub");
    const money = (n: unknown) => Number(n) ? "$" + Math.round(Number(n)).toLocaleString("en-CA") : "";
    const priceOf = (k: string) => (pc ?? []).find((r) => String(r.model).toLowerCase() === TUBS[k][0].toLowerCase());
    const build = String((answers as Record<string, unknown>).build_model ?? "");
    // Their profile link (Dec 15, 2026: no password): p= signs them back in on any device while they're shopping.
    const hasProfile = regBy.includes("profile");
    const back = `${SITE}/your-hot-tub/?m=${pk.join(",")}${coupon ? `&c=${encodeURIComponent(coupon)}` : ""}${hasProfile && ptoken ? `&p=${ptoken}` : ""}`;
    const tubCell = (k: string, label: string) => {
      const [nm, series, seriesName] = TUBS[k], pr = priceOf(k);
      return `<td width="50%" valign="top" style="padding:0 6px">
<a href="${back}" style="text-decoration:none;color:#1d1d1f"><img src="${SITE}/assets/img/email/${k}.jpg" alt="The ${nm}" width="230" style="display:block;width:100%;max-width:230px;height:auto;border-radius:12px;background:#f5f5f7">
<p style="margin:10px 0 2px;font-size:12px;font-weight:600;color:#347c6e">${label}</p>
<p style="margin:0;font-size:18px;font-weight:700">The ${nm}</p>
<p style="margin:2px 0 0;font-size:13px;color:#6e6e73">${seriesName}</p>
${pr?.sale_price ? `<p style="margin:6px 0 0;font-size:16px;font-weight:700">${money(pr.sale_price)}${pr.msrp && Number(pr.msrp) > Number(pr.sale_price) ? ` <span style="font-weight:400;font-size:13px;color:#86868b;text-decoration:line-through">${money(pr.msrp)}</span>` : ""}</p>` : ""}</a>
<p style="margin:4px 0 0"><a href="${SITE}/hot-tubs/${series}/${k}/" style="font-size:13px;color:#347c6e">See every detail</a></p></td>`;
    };
    const li = (t: string, d: string) => `<tr><td style="vertical-align:top;padding:0 12px 14px 0;font-size:18px;color:#347c6e;font-weight:700">&#10003;</td><td style="padding:0 0 14px;font-size:15px;line-height:1.5"><strong>${t}</strong><br>${d}</td></tr>`;
    saveMail = shell(`
<h1 style="font-size:24px;margin:0 0 12px">Your two are saved${first ? `, ${esc(first)}` : ""}.</h1>
<p style="margin:0 0 18px">Here they are, with your price and everything that comes with them${build ? `. You were building the ${esc(build)}, so pick up right where you left off` : ". Pick the one you see in your backyard and build it"}.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr>${tubCell(pk[0], "Our pick for you")}${pk[1] ? tubCell(pk[1], "If you want more") : ""}</tr></table>
<p style="margin:0 0 22px"><a href="${back}" style="display:inline-block;background:#1d1d1f;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">Build my hot tub</a></p>
${activeNow ? `<p style="margin:0 0 22px;padding:14px 18px;background:#eafaf2;border-radius:12px">You said you're hoping to be in it within a couple of weeks, so I'll give you a call to set up your free in-home consultation and make sure it's the right one for your space.</p>` : ""}
${hasProfile ? `<p style="margin:0 0 22px;padding:14px 18px;background:#fdf5e8;border-radius:12px">Your $500 off and today's package are locked into your AquaZen profile, with your two and your cart. Keep this email: the <strong>Build my hot tub</strong> button takes you straight back into your profile on any phone or computer, no password needed.</p>` : ""}
<p style="margin:0 0 12px;font-weight:700;font-size:17px">Everything that's locked in for you</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 8px">
${li("Today's price and package, locked in", "It's the season of giving back, for a limited time: every available upgrade for your model, steps, a cover lifter and delivery are included at $0, and they're held in your profile. Delivery timing depends on stock.")}
${li("A free delivery assessment", `Send us a few photos of where it's going and the way in, which means we can tell you which hot tub fits and how we'll get it there, so there are no surprises. <a href="${SITE}/assess/?t=${assess}" style="color:#347c6e;font-weight:700">Send my photos</a>`)}
${li("First in line for stock", "These hot tubs are shared by every AquaSolus dealer in North America. If yours starts selling out, you hear first, so you don't miss it.")}
${li("Easy to share", "Forward this email to whoever you'd be soaking with, so you can decide together.")}
${li("The 5-minute presentation", `What makes a great hot tub, and how ours give back to your Zen. <a href="${SITE}/how-we-deliver-zen/" style="color:#347c6e;font-weight:700">Watch the 5 minutes</a>`)}
${coupon ? li("And $500 off, on top", "Your own AquaZen coupon for any Series Two or Series Three hot tub. It never expires.") : ""}
</table>
${coupon ? couponHtml(coupon) : ""}
<p style="margin:0 0 14px">Here's what I believe: a hot tub should be a place of peace at home, the part of the day where the phones stay inside and you actually breathe and talk. My job is to help you find yours, and get it into your backyard.</p>
<p style="margin:0 0 24px">Questions? Reply to this email, or call or text me at <a href="tel:+12363044424" style="color:#347c6e">${PHONE}</a>.</p>
<p style="margin:0">Talk soon,<br><strong>Shaun McAvoy</strong><br>AquaZen, Burnaby, BC</p>`);
  }

  const byNoah = !!coupon && String(b.readable?.["Registered by"] ?? "").startsWith("Noah");
  const noahMail = shell(`
<h1 style="font-size:24px;margin:0 0 16px">Here's your $500 coupon${first ? `, ${esc(first)}` : ""}.</h1>
<p style="margin:0 0 14px">It's Noah from AquaZen. As promised, your coupon is registered to you: $500 off any Series Two or Series Three hot tub, on top of the season of giving back. ${src.startsWith("presentation") ? "It's our thank-you for giving us 5 minutes." : "It's our thank-you for taking the time to find your Zen."}</p>
${couponHtml(coupon)}
${pk.length ? `<p style="margin:0 0 18px"><a href="${SITE}/your-hot-tub/?m=${pk.join(",")}${coupon ? `&c=${encodeURIComponent(coupon)}` : ""}" style="display:inline-block;background:#1d1d1f;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">Back to building yours</a></p>` : ""}
<p style="margin:0 0 14px">It's already applied to your build, which means your price includes every available upgrade, steps, a cover lifter, delivery and the $500 off. Pick your colour, sign and pay right there, and Shaun will call to confirm your delivery day.</p>
<p style="margin:0 0 24px">Any questions? Just reply to this email, or call or text Shaun at <a href="tel:+12363044424" style="color:#347c6e">${PHONE}</a>.</p>
<p style="margin:0 0 4px">Talk soon,</p><table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 0"><tr><td style="padding-right:12px;vertical-align:middle"><img src="${SITE}/assets/img/email/noah.jpg" width="52" height="52" alt="Noah" style="display:block;border-radius:50%;border:0"></td><td style="vertical-align:middle;font-size:15px;line-height:1.4"><strong>Noah</strong><br><span style="color:#6e6e73;font-size:13px">AquaZen's Internet Manager &middot; AI assistant</span></td></tr></table>
<p style="margin:14px 0 0;font-size:12px;color:#6e6e73">Noah is an AI. A person on our team reads every reply.</p>`);
  await Promise.all([
    sendEmail(key, { from: NOAH_FROM, to, reply_to: emailOk ? email : NOAH_REPLY_TO, subject: `New lead: ${name}${city ? `, ${city}` : ""} · ${wants}${pk.length ? ` · ${TUBS[pk[0]][0]}` : ""}`, html: staff }),
    emailOk ? (saveMail
      ? sendEmail(key, { from: FROM, to: [email], reply_to: REPLY_TO, subject: `Your two hot tubs are saved${first ? `, ${first}` : ""}`, html: saveMail })
      : byNoah
      ? sendEmail(key, { from: NOAH_FROM, to: [email], reply_to: NOAH_REPLY_TO, subject: "Your $500 coupon is registered. Here's your Zen code.", html: noahMail })
      : sendEmail(key, { from: FROM, to: [email], reply_to: REPLY_TO, subject: coupon ? "Thanks for finding your Zen. Your $500 coupon is inside." : "Thanks for finding your Zen with AquaZen", html: customer })) : Promise.resolve(),
  ]);

  return json({ ok: true, coupon: coupon || undefined, assess: assess || undefined });
});
