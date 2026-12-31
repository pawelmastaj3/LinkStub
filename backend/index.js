import "dotenv/config";
import express from "express";
import cors from "cors";
import { nanoid } from "nanoid";
import QRCode from "qrcode";
import { z } from "zod";
import { db } from "./db.js";

const app = express();
const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;

app.use(cors());
app.use(express.json());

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
  DELETE FROM 
  links WHERE code = ?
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
    .string({ message: "Pole url jest wymagane" })
    .trim()
    .url("Podaj poprawny adres URL (np. https://github.com)")
    .refine(
      (val) => val.startsWith("http://") || val.startsWith("https://"),
      "Adres musi zaczynać się od http:// lub https://"
    ),
  customCode: z
    .string()
    .trim()
    .min(3, "Kod musi mieć co najmniej 3 znaki")
    .max(20, "Kod nie może mieć więcej niż 20 znaków")
    .regex(/^[a-zA-Z0-9-]+$/, "Kod może zawierać tylko litery, cyfry, myślniki")
    .optional()
    .or(z.literal("")), // Pozwala na pusty ciąg, który zostanie zignorowany
});

app.get("/:code", (req, res) => {
  try{
    const code = req.params.code;
    const link = getLinkByCodeStmt.get(code);

    if (!link) {
      return res.status(404).send("Nie znaleziono linku");
    }
    incrementClicksStmt.run(new Date().toISOString(), code);
    const now = new Date().toISOString();
    res.redirect(302, link.originalUrl);
  }catch (error) {
    console.error("Błąd podczas przekierowania:", error);
    res.status(500).send("Wystąpił błąd podczas przekierowania");
  }
});

// 1. Tworzenie krótkiego linku
app.post("/api/links", async (req, res) => {
  const result = createLinkSchema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).json({
      error: result.error.issues[0]?.message || "Niepoprawne dane",
    });
  }

  const { url, customCode } = result.data;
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
          error: "Podany kod jest już zajęty. Wybierz inny.",
        });
      }
      return res.status(500).json({
        error: "Kolizja losowego kodu, spróbuj ponownie.",
      });
    }

    console.error("Błąd podczas tworzenia linku:", error);
    res.status(500).json({ error: "Błąd serwera podczas zapisu linku" });
  }
});

// 2. Pobranie listy linków
app.get("/api/links", async (req, res) => {
  try {
    const rows = getAllLinksStmt.all();
    const links = await Promise.all(rows.map(formatLink));
    res.json(links);
  } catch (error) {
    console.error("Błąd podczas pobierania linków:", error);
    return res.status(500).json({ error: "Wystąpił błąd podczas pobierania linków" });
  }
});

// 4. Statystyki
app.get("/api/stats", (req, res) => {
  try {
    const stats = getStatsStmt.get();
    res.json(stats);
  } catch (error) {
    console.error("Błąd podczas pobierania statystyk:", error);
    return res.status(500).json({ error: "Wystąpił błąd podczas pobierania statystyk" });
  }
});

app.listen(PORT, () => {
  console.log(`Serwer działa na ${BASE_URL}`);
});

app.delete("/api/links/:code", (req, res) => {
  try {
    const result = deleteLinkStmt.run(req.params.code);

    if (result.changes === 0) {
      return res.status(404).json({ error: "Nie znaleziono linku do usunięcia" });
    }

    res.status(204).send();
  } catch (error) {
    console.error("Błąd podczas usuwania linku:", error);
    res.status(500).json({ error: "Wystąpił błąd podczas usuwania linku" });
  }
});