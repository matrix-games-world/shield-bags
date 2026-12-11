import fs from "node:fs/promises";
import path from "node:path";

const projectId = "shield-bags-store";
const apiKey = process.env.FIREBASE_API_KEY;
if (!apiKey) throw new Error("Missing FIREBASE_API_KEY");

function decodeValue(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decodeValue);
  if ("mapValue" in v) return decodeFields(v.mapValue.fields || {});
  return null;
}
function decodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([k,v]) => [k, decodeValue(v)]));
}
async function getAllProducts() {
  const all = [];
  let pageToken = "";
  do {
    const url = new URL(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/products`);
    url.searchParams.set("pageSize", "1000");
    url.searchParams.set("key", apiKey);
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Firestore read failed (${res.status}): ${await res.text()}`);
    const data = await res.json();
    for (const doc of data.documents || []) {
      const id = doc.name.split("/").pop();
      all.push({ id, ...decodeFields(doc.fields || {}) });
    }
    pageToken = data.nextPageToken || "";
  } while (pageToken);
  return all;
}
function safeName(s) {
  return String(s || "product").normalize("NFKD").replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-").slice(0,70) || "product";
}
async function copyImage(url, filename) {
  if (typeof url !== "string" || !url.startsWith("https://")) return url;
  const host = new URL(url).hostname;
  if (!["firebasestorage.googleapis.com","storage.googleapis.com"].includes(host)) return url;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Image download failed (${res.status}): ${filename}`);
  const type = (res.headers.get("content-type") || "").split(";")[0].toLowerCase();
  const ext = type === "image/png" ? ".png" : type === "image/webp" ? ".webp" : type === "image/gif" ? ".gif" : type === "image/jpeg" ? ".jpg" : path.extname(new URL(url).pathname) || ".jpg";
  const relative = `assets/products/${filename}${ext}`;
  const full = path.join(process.cwd(), relative);
  await fs.mkdir(path.dirname(full), { recursive: true });
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > 20 * 1024 * 1024) throw new Error(`Image too large for repository: ${filename}`);
  await fs.writeFile(full, bytes);
  return relative;
}
const products = await getAllProducts();
const synced = [];
for (const p of products) {
  const base = safeName(p.id);
  const originalMain = p.image || (Array.isArray(p.images) ? p.images[0] : "");
  if (originalMain) p.image = await copyImage(originalMain, `${base}-main`);
  if (Array.isArray(p.images)) {
    const updated = [];
    for (let i=0;i<p.images.length;i++) updated.push(await copyImage(p.images[i], `${base}-${i+1}`));
    p.images = updated;
  } else if (p.image) {
    p.images = [p.image];
  }
  synced.push(p);
}
await fs.mkdir("data", { recursive: true });
await fs.writeFile("data/products.json", JSON.stringify(synced, null, 2) + "\n");
console.log(`Synced ${synced.length} products and their Firebase Storage images to GitHub.`);
