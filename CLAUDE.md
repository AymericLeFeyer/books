# CLAUDE.md — Books

Journal de lecture et base de connaissances d'Aymeric (pendant de Watched pour les livres, créé le 26/12/2026).
Node 24 TypeScript (type stripping), `node:http`, `node:sqlite`, zod ; React 19 + Vite + Tailwind 4 + Vibe Design (même base que Watched).
Décisions : mémoire globale `books-cadrage.md` (voix d'abord, Claude via le Bibliothécaire du QG, embeddings locaux).

## Modèle (`shared/types.ts`, `server/db.ts`)
- `books` : fiche (Google Books / Open Library / manuel), couverture copiée en BLOB, `kind` livre | serie (tome en cours `current_volume`, `volumes` parus), statut, page / chapitre / tome courants. Passer « en cours »/« lu » date début/fin.
- `progress` : historique des « j'en suis là ».
- `chapters` : numéro libre (« 3 », « IV », « Prologue » → `position` calculée par `positionOf`), titre, tome, `tldr`, `points`, `summarized_upto` (rowid du dernier message résumé : `stale` = un message de lui est arrivé après).
- `logs` (séances : nouvelle séance après 2 h sans message) et `messages` (`moi` voix/texte, `ia`).
- `chunks` (synthèse + ce qu'il a raconté, découpés, embedding Float32 bge-m3) et `index_queue` (chapitres à réindexer, vidée en arrière-plan ; si Ollama ne répond pas, la recherche se fait sur les mots).
- `questions` : les questions posées à toute la base et leurs citations.

## IA (`server/ai.ts`, `server/librarian.ts`)
- Le **Bibliothécaire** du QG : `POST <QG_URL>/api/agent/bibliothecaire {system, prompt, schema?, label}` (Bearer `QG_TOKEN` = AGENT_TOKEN du QG) → moteur du Mac → Claude Sonnet (`claude -p`, abonnement). Sans QG : Ollama `maison`.
- Trois usages : `reply` (relance courte, parlée, sans markdown), `summarize` (JSON titre/tldr/points), `answer` (sources = chapitres, citations [n]). `plain()` retire le markdown, `cleanTitle()` le « Chapitre N : ».
- Si l'IA échoue pendant une discussion, le message d'Aymeric est gardé (`replyError`).

## Voix (`server/voice.ts`)
Whisper `:8000/v1/audio/transcriptions` (indice : titre du livre + points du chapitre), Piper `:8010/synthesize`. Tout sur le Mac (192.168.68.97), joint en direct depuis le homelab. Côté page : `useVoiceRecorder` (copie du QG), morceaux coupés aux pauses et transcrits pendant qu'il parle.

## Bibliothécaire → Books
`GET /api/agent/relance?days=3` (Bearer `AGENT_TOKEN` = BOOKS_TOKEN du QG) : livres en cours, `idle`, `sleeping`. La routine du QG (`moteur/lecture.ts`, 20 h 30) relance sur Telegram (Loisirs). Pangolin doit laisser passer `/api/agent/*` sans connexion.

## API
`GET /api/health`, `GET/POST /api/books`, `GET/PATCH/DELETE /api/books/:id`, `GET/PUT /api/books/:id/cover`, `POST /api/books/:id/progress`,
`GET /api/catalog/search?q=`, `GET /api/catalog/cover?url=` (hôtes connus seulement), `POST /api/books/:id/chapters {number, title?, volume?}` (même numéro = même chapitre ; avance le point de lecture),
`GET/PATCH/DELETE /api/chapters/:id`, `POST /api/chapters/:id/messages {text, mode, reply}`, `POST /api/chapters/:id/reply`, `POST /api/chapters/:id/summary`,
`PATCH/DELETE /api/messages/:id`, `POST /api/transcribe {audio, mime, chapterId?}`, `POST /api/tts {text}`, `POST /api/ask {question}`, `GET /api/answers`, `DELETE /api/answers/:id`, `POST /api/index/rebuild`.

## Déploiement
Stack Dockhand `books`, port hôte 3330, réseau 10.20.34.0/24, volume `books-data`. `~/.claude/bin/ship ~/Git/books`.
