import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { nanoid } from "nanoid";
import QRCode from "qrcode";
import { z } from "zod";
import { db } from "./db.js";
import rateLimit from "express-rate-limit";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set("trust p,roxy", 1);

const createLinkLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {error: "Too many links created. Please try again later."},
});

const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, "");
const FRONTEND_URL = process.env.FRONTEND_URL?.replace(/\/+$/, "");

app.use(cors(FRONTEND_URL ? { origin: FRONTEND_URL, credentials: true } : undefined));
app.use(express.json());

const RESERVED_CODES = new Set(["api", "health", "assets"]);
const OWNER_COOKIE = "linkstub_owner";

// Jednorazowa migracja bazy (nie usuwa istniejących linków)
const columns = db.prepare("PRAGMA table_info(links)").all();
if (!columns.some((col) => col.name === "owner_token")) {
  db.exec("ALTER TABLE links ADD COLUMN owner_token TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS idx_links_owner_token ON links(owner_token)");
}

function getCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    if (trimmed.slice(0, eqIndex) === name) {
      try {
        return decodeURIComponent(trimmed.slice(eqIndex + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

function ensureOwner(req, res, next) {
  const existing = getCookie(req, OWNER_COOKIE);
  if (existing && /^[a-zA-Z0-9_-]{20,64}$/.test(existing)) {
    req.ownerToken = existing;
    return next();
  }

  const token = nanoid(24);
  const isHttps =
    req.secure ||
    String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";

  res.cookie(OWNER_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    maxAge: 1000 * 60 * 60 * 24 * 365, // 1 rok
    path: "/",
  });

  req.ownerToken = token;
  next();
}

const insertLinkStmt = db.prepare(`
  INSERT INTO links (code, original_url, created_at, owner_token)
  VALUES (?, ?, ?, ?)
`);

const getAllLinksStmt = db.prepare(`
  SELECT
    code,
    original_url AS originalUrl,
    clicks,
    created_at AS createdAt,
    last_clicked_at AS lastClickedAt
  FROM links
  WHERE owner_token = ?
  ORDER BY created_at DESC
`);

const deleteLinkStmt = db.prepare(`
  DELETE FROM links
  WHERE code = ? AND owner_token = ?
`);

const getStatsStmt = db.prepare(`
  SELECT
    COUNT(*) AS totalLinks,
    COALESCE(SUM(clicks), 0) AS totalClicks
  FROM links
  WHERE owner_token = ?
`);

const getLinkByCodeStmt = db.prepare(`
  SELECT code, original_url AS originalUrl
  FROM links
  WHERE code = ?
`);

const getLinkByCodeInsensitiveStmt = db.prepare(`
  SELECT code, original_url AS originalUrl
  FROM links
  WHERE code = ? COLLATE NOCASE
  LIMIT 1
`);

const findExistingCodeStmt = db.prepare(`
  SELECT 1
  FROM links
  WHERE code = ? COLLATE NOCASE
  LIMIT 1
`);

const incrementClicksStmt = db.prepare(`
  UPDATE links
  SET clicks = clicks + 1,
      last_clicked_at = ?
  WHERE code = ?
`);

async function formatLink(row) {
  const shortUrl = `${BASE_URL}/${row.code}`;
  const qrCode = await QRCode.toDataURL(shortUrl);
  return {
    code: row.code,
    originalUrl: row.originalUrl,
    shortUrl,
    qrCode,
    clicks: row.clicks,
    createdAt: row.createdAt,
    lastClickedAt: row.lastClickedAt,
  };
}

// Schemat walidacji danych wejściowych dla POST /api/links
const createLinkSchema = z.object({
  url: z
    .string({ message: "Url is required" })
    .trim()
    .url("Please enter a valid URL (e.g. https://github.com)")
    .refine(
      (val) => val.startsWith("http://") || val.startsWith("https://"),
      "Url must start with http:// or https://"
    ),
  customCode: z
    .string()
    .trim()
    .min(3, "Code must be at least 3 characters")
    .max(20, "Code cannot be longer than 20 characters")
    .regex(/^[a-zA-Z0-9-]+$/, "Code can only contain letters, numbers, and hyphens")
    .optional()
    .or(z.literal("")), // Allows for an empty string, which will be ignored
});

const frontendDistPath = path.join(__dirname, "../frontend/dist");

// Ustawia ciasteczko przed załadowaniem strony, żeby /api/links i /api/stats od razu miały ten sam token
app.get("/", ensureOwner);
app.use(express.static(frontendDistPath));

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api", ensureOwner);

// 1. Tworzenie krótkiego linku
app.post("/api/links",createLinkLimiter, async (req, res) => {
  const result = createLinkSchema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).json({
      error: result.error.issues[0]?.message || "Invalid data",
    });
  }

  const { url, customCode } = result.data;
  const normalizedCustomCode = customCode ? customCode.toLowerCase() : "";

  if (normalizedCustomCode && RESERVED_CODES.has(normalizedCustomCode)) {
    return res.status(400).json({
      error: "This code is reserved. Please choose another.",
    });
  }

  if (normalizedCustomCode && findExistingCodeStmt.get(normalizedCustomCode)) {
    return res.status(409).json({
      error: "The provided code is already taken. Please choose another.",
    });
  }

  const code = customCode || nanoid(6);
  const createdAt = new Date().toISOString();

  try {
    insertLinkStmt.run(code, url, createdAt, req.ownerToken);

    const newLink = await formatLink({
      code,
      originalUrl: url,
      clicks: 0,
      createdAt,
      lastClickedAt: null,
    });

    res.status(201).json(newLink);
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_PRIMARYKEY") {
      if (customCode) {
        return res.status(409).json({
          error: "The provided code is already taken. Please choose another.",
        });
      }
      return res.status(500).json({
        error: "Collision with random code, please try again.",
      });
    }

    console.error("Error while creating link:", error);
    res.status(500).json({ error: "An error occurred while saving the link" });
  }
});

// 2. Pobranie listy linków
app.get("/api/links", async (req, res) => {
  try {
    const rows = getAllLinksStmt.all(req.ownerToken);
    const links = await Promise.all(rows.map(formatLink));
    res.json(links);
  } catch (error) {
    console.error("Error while fetching links:", error);
    return res.status(500).json({ error: "An error occurred while fetching links" });
  }
});

// 3. Statystyki
app.get("/api/stats", (req, res) => {
  try {
    const stats = getStatsStmt.get(req.ownerToken);
    res.json(stats);
  } catch (error) {
    console.error("Error while fetching stats:", error);
    return res.status(500).json({ error: "An error occurred while fetching stats" });
  }
});

// 4. Usuwanie linku
app.get("/:code", (req, res) => {
  try {
    const requestedCode = req.params.code;
    const link =
      getLinkByCodeStmt.get(requestedCode) ||
      getLinkByCodeInsensitiveStmt.get(requestedCode);

    if (!link) {
      return res.status(404).send("Link not found");
    }

    incrementClicksStmt.run(new Date().toISOString(), link.code);
    res.redirect(302, link.originalUrl);
  } catch (error) {
    console.error("Error while redirecting:", error);
    res.status(500).send("An error occurred while redirecting");
  }
});

// 5. Przekierowanie krótkiego linku (na samym końcu tras)
app.get("/:code", (req, res) => {
  try {
    const code = req.params.code;
    const link = getLinkByCodeStmt.get(code);

    if (!link) {
      return res.status(404).send("Link not found");
    }

    incrementClicksStmt.run(new Date().toISOString(), code);
    res.redirect(302, link.originalUrl);
  } catch (error) {
    console.error("Error while redirecting:", error);
    res.status(500).send("An error occurred while redirecting");
  }
});

// Usuwanie linku (odporne na wielkość liter w slugu)
app.delete("/api/links/:code", (req, res) => {
  try {
    const requestedCode = req.params.code;
    const result = db
      .prepare("DELETE FROM links WHERE code = ? COLLATE NOCASE AND owner_token = ?")
      .run(requestedCode, req.ownerToken);

    if (result.changes === 0) {
      return res.status(404).json({ error: "Link not found" });
    }

    res.status(204).send();
  } catch (error) {
    console.error("Error while deleting link:", error);
    res.status(500).json({ error: "An error occurred while deleting the link" });
  }
});

app.listen(PORT, () => {
  console.log(`Server is running on ${BASE_URL}`);
});