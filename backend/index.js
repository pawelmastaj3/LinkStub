import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { nanoid } from "nanoid";
import QRCode from "qrcode";
import { z } from "zod";
import { db } from "./db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, "");
const FRONTEND_URL = process.env.FRONTEND_URL?.replace(/\/+$/, "");

app.use(cors(FRONTEND_URL ? { origin: FRONTEND_URL } : undefined));
app.use(express.json());

const RESERVED_CODES = new Set(["api", "health", "assets"]);

const insertLinkStmt = db.prepare(`
  INSERT INTO links (code, original_url, created_at)
  VALUES (?, ?, ?)
`);

const getAllLinksStmt = db.prepare(`
  SELECT
    code,
    original_url AS originalUrl,
    clicks,
    created_at AS createdAt,
    last_clicked_at AS lastClickedAt
  FROM links
  ORDER BY created_at DESC
`);

const deleteLinkStmt = db.prepare(`
  DELETE FROM links
  WHERE code = ?
`);

const getStatsStmt = db.prepare(`
  SELECT
    COUNT(*) AS totalLinks,
    COALESCE(SUM(clicks), 0) AS totalClicks
  FROM links
`);

const getLinkByCodeStmt = db.prepare(`
  SELECT original_url AS originalUrl
  FROM links
  WHERE code = ?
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
app.use(express.static(frontendDistPath));

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// 1. Tworzenie krótkiego linku
app.post("/api/links", async (req, res) => {
  const result = createLinkSchema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).json({
      error: result.error.issues[0]?.message || "Invalid data",
    });
  }

  const { url, customCode } = result.data;

  if (customCode && RESERVED_CODES.has(customCode.toLowerCase())) {
    return res.status(400).json({
      error: "This code is reserved. Please choose another.",
    });
  }

  const code = customCode || nanoid(6);
  const createdAt = new Date().toISOString();

  try {
    insertLinkStmt.run(code, url, createdAt);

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
    const rows = getAllLinksStmt.all();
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
    const stats = getStatsStmt.get();
    res.json(stats);
  } catch (error) {
    console.error("Error while fetching stats:", error);
    return res.status(500).json({ error: "An error occurred while fetching stats" });
  }
});

// 4. Usuwanie linku
app.delete("/api/links/:code", (req, res) => {
  try {
    const result = deleteLinkStmt.run(req.params.code);

    if (result.changes === 0) {
      return res.status(404).json({ error: "Link not found" });
    }

    res.status(204).send();
  } catch (error) {
    console.error("Error while deleting link:", error);
    res.status(500).json({ error: "An error occurred while deleting the link" });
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

app.listen(PORT, () => {
  console.log(`Server is running on ${BASE_URL}`);
});