// The AquaZen commission sheet (Dec 10, 2026, Shaun): every product's MSRP, Zen price, the salesperson's cost
// (true cost + pad, never the true cost), the GP and their commission, built fresh from Products each time it's
// downloaded so it always matches the deal builder. Team only, never public.
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";
import { SITE_URL } from "./common.ts";

type Tub = { line: string; model: string; your_cost: number; msrp: number | null; zen: number | null };
type Addon = { name: string; your_cost: number; price: number | null };

const $ = (n: number | null | undefined) => n == null ? "-" : "$" + Math.round(Number(n)).toLocaleString("en-CA");
const clean = (s: unknown) => String(s ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "");

export async function buildCommissionPdf(opts: { tubs: Tub[]; addons: Addon[]; pct: number; who: string; asOf: string; included: string[] }) {
  const { tubs, addons, pct } = opts;
  const pdf = await PDFDocument.create();
  pdf.setTitle("AquaZen Commission Sheet");
  pdf.setAuthor("AquaZen");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.114, 0.114, 0.122), muted = rgb(0.43, 0.43, 0.45), line = rgb(0.86, 0.86, 0.88), white = rgb(1, 1, 1);
  const green = rgb(0.204, 0.486, 0.431), paper = rgb(0.961, 0.961, 0.969);
  const STRIPES = [[0.788, 0.208, 0.2], [0.969, 0.533, 0], [0.941, 0.749, 0.2], [0.773, 0.812, 0.6], [0.431, 0.667, 0.561], [0.204, 0.486, 0.431]];
  const W = 792, H = 612, M = 36;
  let logo: any = null;
  try { logo = await pdf.embedPng(new Uint8Array(await (await fetch(`${SITE_URL}/assets/img/logo-word.png`)).arrayBuffer())); } catch { /* optional */ }

  const share = pct / 100;
  // Included on every standard deal: these add-ons' costs come off the GP. Upgrades cost us nothing.
  const incl = addons.filter((a) => opts.included.includes(a.name));
  const inclCost = incl.reduce((s, a) => s + a.your_cost, 0);

  let page = pdf.addPage([W, H]);
  let y = H;
  const stripes = (yy: number, h = 3) => STRIPES.forEach((c, i) => page.drawRectangle({ x: 0, y: yy - (i + 1) * h, width: W, height: h, color: rgb(c[0], c[1], c[2]) }));
  const header = (sub: string) => {
    page.drawRectangle({ x: 0, y: H - 78, width: W, height: 78, color: rgb(0, 0, 0) });
    if (logo) page.drawImage(logo, { x: M, y: H - 56, width: 100, height: 100 * 260 / 900 });
    page.drawText("Commission sheet", { x: M + 124, y: H - 44, size: 22, font: bold, color: white });
    page.drawText(clean(sub), { x: M + 124, y: H - 62, size: 10, font, color: rgb(0.75, 0.75, 0.78) });
    const conf = "Confidential: for the AquaZen sales team only";
    page.drawText(conf, { x: W - M - font.widthOfTextAtSize(conf, 9), y: H - 44, size: 9, font, color: rgb(0.75, 0.75, 0.78) });
    stripes(H - 78);
    y = H - 78 - 18 - 18;
  };
  const footer = (n: number) => {
    stripes(18);
    const t = `Prices as of ${opts.asOf}. Built from Products, so it always matches the deal builder. Page ${n}`;
    page.drawText(clean(t), { x: M, y: 26, size: 8, font, color: muted });
  };

  header(`For ${opts.who}. You earn ${pct}% of the GP on every deal, paid once the deal is paid in full.`);

  // How it works, in one band.
  const how = [
    ["GP", "The price the customer pays (before tax) minus your cost."],
    ["Your commission", `${pct}% of the GP. Every $100 off the price is $${(100 * share).toFixed(0)} less commission.`],
    ["Standard deal", `Zen price with every available upgrade, ${incl.map((a) => a.name.replace(/^VX4 hydraulic /, "")).join(", ").toLowerCase()} included. Upgrades cost nothing; the included add-ons come off the GP.`],
  ];
  const colW = (W - 2 * M - 20) / 3;
  page.drawRectangle({ x: M, y: y - 52, width: W - 2 * M, height: 58, color: paper });
  how.forEach(([h, t], i) => {
    const x = M + 12 + i * (colW + 10);
    page.drawText(h, { x, y: y - 10, size: 10, font: bold, color: ink });
    page.drawText(clean(t), { x, y: y - 24, size: 8.5, font, color: muted, maxWidth: colW - 14, lineHeight: 11 });
  });
  y -= 74;

  // Products table.
  const cols = [
    { h: "Hot tub", w: 0.15, a: "l" }, { h: "MSRP", w: 0.1 }, { h: "Zen price", w: 0.1 }, { h: "Your cost", w: 0.11 },
    { h: "GP at Zen price", w: 0.13 }, { h: `Commission (${pct}%)`, w: 0.13, hi: true },
    { h: "Standard deal GP", w: 0.13 }, { h: "Standard deal commission", w: 0.15, hi: true },
  ];
  const TW = W - 2 * M;
  const drawRow = (vals: string[], opt: { head?: boolean; band?: boolean; boldFirst?: boolean } = {}) => {
    const h = opt.head ? 28 : 18;
    if (opt.head) page.drawRectangle({ x: M, y: y - h + 8, width: TW, height: h, color: rgb(0, 0, 0) });
    else if (opt.band) page.drawRectangle({ x: M, y: y - h + 6, width: TW, height: h, color: paper });
    let x = M;
    cols.forEach((c, i) => {
      const w = TW * c.w, v = clean(vals[i]), f = opt.head || (i === 0 && opt.boldFirst) || (c.hi && !opt.head) ? bold : font;
      const size = opt.head ? 8 : 9.5;
      const lines = opt.head ? (f.widthOfTextAtSize(v, size) > w - 10 ? v.split(" ").reduce((acc: string[], word) => {
        const last = acc[acc.length - 1];
        if (last && f.widthOfTextAtSize(last + " " + word, size) <= w - 10) acc[acc.length - 1] = last + " " + word; else acc.push(word);
        return acc;
      }, []) : [v]) : [v];
      lines.forEach((ln, li) => {
        const tw = f.widthOfTextAtSize(ln, size);
        const tx = c.a === "l" ? x + 6 : x + w - 6 - tw;
        const ty = opt.head ? y - 8 - li * 9 + (lines.length > 1 ? 4 : 0) : y - 6;
        page.drawText(ln, { x: tx, y: ty, size, font: f, color: opt.head ? white : (c.hi ? green : ink) });
      });
      x += w;
    });
    y -= h;
    if (!opt.head) page.drawLine({ start: { x: M, y: y + 6 }, end: { x: M + TW, y: y + 6 }, thickness: 0.4, color: line });
  };
  const needPage = (room: number) => {
    if (y - room > 44) return;
    footer(pdf.getPageCount());
    page = pdf.addPage([W, H]);
    header(`For ${opts.who}. Continued.`);
  };

  const lines = [...new Set(tubs.map((t) => t.line))];
  for (const ln of lines) {
    const rows = tubs.filter((t) => t.line === ln);
    needPage(40 + rows.length * 18);
    page.drawText(clean(ln), { x: M, y: y, size: 13, font: bold, color: ink });
    y -= 12;
    drawRow(cols.map((c, i) => (i === 0 && /swim/i.test(ln) ? "Swim spa" : c.h)), { head: true });
    rows.forEach((t, i) => {
      const gp = t.zen == null ? null : t.zen - t.your_cost;
      const sgp = gp == null ? null : gp - inclCost;
      drawRow([t.model, $(t.msrp), $(t.zen), $(t.your_cost), $(gp), $(gp == null ? null : Math.max(gp, 0) * share), $(sgp), $(sgp == null ? null : Math.max(sgp, 0) * share)], { band: i % 2 === 1, boldFirst: true });
    });
    y -= 14;
  }

  // Add-ons.
  if (addons.length) {
    needPage(40 + addons.length * 18 + 60);
    page.drawText("Add-ons", { x: M, y, size: 13, font: bold, color: ink });
    y -= 12;
    const save = cols.splice(0, cols.length, { h: "Add-on", w: 0.3, a: "l" }, { h: "Price", w: 0.14 }, { h: "Your cost", w: 0.14 },
      { h: "GP if sold at full price", w: 0.2 }, { h: `Commission (${pct}%)`, w: 0.22, hi: true });
    drawRow(cols.map((c) => c.h), { head: true });
    addons.forEach((a, i) => {
      const gp = a.price == null ? null : a.price - a.your_cost;
      drawRow([a.name, $(a.price), $(a.your_cost), $(gp), $(gp == null ? null : Math.max(gp, 0) * share)], { band: i % 2 === 1, boldFirst: true });
    });
    cols.splice(0, cols.length, ...save);
    y -= 14;
  }

  // Quick maths.
  needPage(56);
  page.drawRectangle({ x: M, y: y - 50, width: W - 2 * M, height: 56, color: paper });
  page.drawText("Quick maths", { x: M + 12, y: y - 10, size: 10, font: bold, color: ink });
  const tips = [
    `$100 off the price = $${(100 * share).toFixed(0)} less commission. A $500 coupon = $${(500 * share).toFixed(0)} less.`,
    `Selling an included add-on at full price instead adds its price to the GP (for example, steps at $399 adds $${(399 * share).toFixed(2)} commission).`,
    "Every hot tub and swim spa has a lowest price. The deal builder tells you if a price is under it, so you never have to guess.",
  ];
  tips.forEach((t, i) => page.drawText(clean("- " + t), { x: M + 12, y: y - 24 - i * 11, size: 8.5, font, color: muted }));
  y -= 70;
  footer(pdf.getPageCount());
  return await pdf.save();
}
