<div align="center">

<img src="web/public/icon.svg" alt="" width="72" />

# Books

**Mon journal de lecture, et la mémoire de ce que j’ai appris.**<br/>
J’ouvre le livre, je raconte le chapitre à la voix, l’IA en discute avec moi, puis rédige le TL;DR et les points clés.
Plus tard : « c’est dans quel livre déjà ? », et la réponse cite le livre et le chapitre.

[![Image Docker](https://github.com/aymericlefeyer/books/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/aymericlefeyer/books/actions/workflows/release.yml)
![Node ≥ 24](https://img.shields.io/badge/node-%E2%89%A5%2024-417e38?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-2b4593?logo=typescript&logoColor=white)
[![Vibe Design](https://img.shields.io/badge/Vibe%20Design-1.9.0-0ea5e9)](https://github.com/AymericLeFeyer/vibe-design)

</div>

## Ce que ça fait

- **Ajouter un livre** par titre, auteur ou ISBN ([Google Books](https://developers.google.com/books) et [Open Library](https://openlibrary.org)) : couverture, auteurs, pages, présentation. Ou à la main.
- **Où j’en suis** : statut (à lire, en cours, lu, abandonné), page, chapitre ; pour une série (mangas, BD), le tome en cours.
- **Raconter un chapitre** : un gros bouton micro (Espace), transcription par Whisper ; ou à l’écrit.
- **En discuter** : le Bibliothécaire (Claude, par le QG AyLabs) reformule, précise et relance par une question ; ses réponses sont lues à voix haute (Piper).
- **La fiche du chapitre** : TL;DR et points clés rédigés à partir de tout ce qui a été dit ; modifiables.
- **Demander à mes livres** : recherche sémantique (embeddings bge-m3 sur Ollama) dans tout ce que j’ai raconté, réponse avec les sources (livre + chapitre).

L’audio et les embeddings restent à la maison (Mac). Seuls les textes passent par Claude.

## Lancer

```bash
npm install
npm run dev                    # API sur :3330 (PORT)
API_PORT=3330 npm run dev:web
```

Sans `QG_URL` / `QG_TOKEN`, c’est le modèle « maison » d’Ollama qui répond à la place du Bibliothécaire.
Tests : `npm test` (faux Bibliothécaire, faux embeddings), `npm run typecheck`.
