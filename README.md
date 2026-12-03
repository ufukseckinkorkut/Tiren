# Tiren — English ↔ Turkish Dictionary (MVP)

**Tiren** (TR ↔ EN) is an iPhone-first English–Turkish and Turkish–English dictionary built with **React Native, Expo, and TypeScript** under a strict **zero-budget, free-first policy** (no ads, no accounts, no subscriptions, and no paid APIs).

## Features (MVP)

- **Bidirectional lookup:** Switch between `EN → TR` and `TR → EN` with one tap.
- **Structured meanings:** Groups definitions by part of speech and sense, with multiple equivalents, usage labels, synonyms, natural example sentences, and related phrases.
- **Offline Mock Mode:** Built-in sample entries (`issue`, `run`, `açık`) and parser-validated fallback entries work without an internet connection or backend.
- **Local Favorites & History:** Save words, revisit recent searches, set a default startup direction, and clear local data on-device via AsyncStorage.
- **Zero-cost local AI proxy:** Uses a zero-dependency Node.js proxy on your PC (`server/proxy.mjs`) so your free-tier Google AI Studio API key is never bundled into the mobile app or committed to Git.

## Prerequisites (Free)

- **Windows PC** with [Node.js](https://nodejs.org/) installed
- **iPhone** with the free **Expo Go** app installed from the App Store (on the same Wi-Fi network as your PC)
- Optional for live AI lookups: a free **Google AI Studio** API key with **no billing enabled**

## Setup on Windows (PowerShell)

1. **Install dependencies:**
   ```powershell
   npm.cmd install