# Pixel Siege Online

Node.js sunucu + oyun. Global siralama `/api/leaderboard` ve `/api/score` uzerinden calisir.

## Render'a yayinlama
1. Bu klasoru bir GitHub reposuna yukle.
2. Ucretsiz bir Postgres olustur (Neon: neon.tech) ve baglanti adresini kopyala.
3. Render > New > Web Service > repoyu sec. Build: `npm install`, Start: `node server.js`.
4. Environment kismina `DATABASE_URL` = Postgres baglanti adresi ekle.
5. Deploy et.

Yerelde: `npm install && npm start` (DATABASE_URL yoksa skorlar data/scores.json'a yazilir).
