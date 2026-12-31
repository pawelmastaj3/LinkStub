# Mini-Bitly

Prosty skracacz linków z generatorami kodów QR, wyszukiwarką i statystykami kliknięć.

## Funkcje
- Skracanie linków (losowy lub własny kod) i przekierowania `302`
- Zliczanie kliknięć per link oraz globalne statystyki
- Generowanie kodów QR z podglądem w modalu
- Wyszukiwarka po skrócie i adresie docelowym
- Kopiowanie jednym kliknięciem i modal potwierdzenia usunięcia (`Escape` zamyka okna)
- Interfejs w czystym CSS w stylu etykiety / biletu

## Technologie
- **Backend:** Node.js, Express, SQLite (`better-sqlite3`)
- **Frontend:** React, Vite, czysty CSS

## Uruchomienie lokalne
1. Zainstaluj zależności w głównym folderze oraz w `backend` i `frontend`:
   ```bash
   npm install
   npm --prefix backend install
   npm --prefix frontend install