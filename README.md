# LangChain Intro (TypeScript) — de 0 à agent

Ce repo est une série de petits exemples **progressifs** pour apprendre LangChain en TypeScript, en partant de zéro.

Pour un parcours guidé (exercices + explications étape par étape) : **WORKSHOP** → [WORKSHOP.md](WORKSHOP.md)

L’objectif :
- comprendre le “pipeline” LangChain (`Prompt -> LLM -> Parser`)
- obtenir des **sorties structurées** (JSON validé)
- comprendre le **tool calling** (le modèle appelle un outil)
- construire un mini **agent** (boucle: tool calls → exécution → réponse finale)

---

## 1) Prérequis

- Node.js **18+** (idéalement 20+)
- Une clé OpenAI (variable d’environnement `OPENAI_API_KEY`)

---

## 2) Installation

```bash
npm install
```

---

## 3) Configuration de la clé OpenAI

Crée un fichier `.env` à la racine (il est ignoré par git via `.gitignore`) :

```dotenv
OPENAI_API_KEY=...
```

Tu as un modèle `.env.example` si besoin.

Variables utiles (optionnelles) pour l'agent :
- `AGENT_LLM_TIMEOUT_MS` (ms) : timeout des appels modèle (mets `0` pour désactiver)
- `AGENT_TOOL_TIMEOUT_MS` (ms) : timeout d'exécution des tools
- `DEBUG_AGENT=1` : logs de debug sur les tool calls

Variables utiles (optionnelles) pour configurer le modèle :
- `OPENAI_MODEL` (ex: `gpt-4.1`)
- `OPENAI_TEMPERATURE` (ex: `0`)
- `OPENAI_STREAMING` (`0/1`)
- `OPENAI_VERBOSE` (`0/1`)
- `OPENAI_MAX_RETRIES` (ex: `3`)
- `OPENAI_ROUTER_MAX_RETRIES` (ex: `2`, pour le routeur d'intention)

> Important : ne commit jamais `.env`.

---

## 4) Lancer les exemples

Tous les scripts se lancent via `node --loader ts-node/esm ...` (déjà câblé dans `package.json`).

### Sommaire des scripts

- `npm run 1` → exemple de base (prompt simple)
- `npm run 2` → sortie structurée avec Zod
- `npm run 3` → mini chat CLI avec mémoire + “repair mode”
- `npm run 4` → tool calling “manuel” (exécution de tool à la main)
- `npm run 5` → version “pro” du tool calling (allowlist + logs + JSON final)
- `npm run 6` → CLI “agentique” (outil(s) + boucle agent)
- `npm run agent:test` → smoke test de l’agent (vérifie qu’il répond en JSON)

---

## 5) Les exemples, expliqués (ordre recommandé)

### Exemple 1 — Prompt + LLM + String output
Fichier : `hello.ts` (script `npm run 1`)

Ce que tu apprends :
- créer un modèle (`ChatOpenAI`)
- créer un prompt (`PromptTemplate`)
- chaîner `prompt.pipe(model).pipe(parser)`
- récupérer une simple string en sortie (`StringOutputParser`)

Quand l’utiliser :
- quand tu veux juste du texte (pas du JSON strict)

---

### Exemple 2 — Sortie structurée (JSON validé)
Fichier : `structured.ts` (script `npm run 2`)

Ce que tu apprends :
- définir un schéma Zod (le “contrat” de sortie)
- utiliser `StructuredOutputParser.fromZodSchema(...)`
- forcer le modèle à respecter le format avec `parser.getFormatInstructions()`

Pourquoi c’est important :
- c’est le meilleur moyen d’avoir une sortie stable pour une UI / API

---

### Exemple 3 — Chat CLI (mémoire + repair)
Fichier : `cli.ts` (script `npm run 3`)

Ce que tu apprends :
- faire une CLI interactive avec `readline`
- garder un “résumé” d’historique (mémoire simple)
- gérer le cas où le modèle ne renvoie pas un JSON valide → **repair mode**

Pattern clé :
- “J’attends du JSON. Si ça casse, je reprompt le modèle pour qu’il corrige.”

---

### Exemple 4 — Tool calling (manuel)
Fichier : `tools-agent.ts` (script `npm run 4`)

Ce que tu apprends :
- déclarer une tool (`calculateTool`)
- binder une tool au modèle (`bindTools`)
- détecter si le modèle a demandé un appel d’outil (`tool_calls`)
- exécuter l’outil côté code, puis renvoyer un `ToolMessage` au modèle

Point important :
- quand le modèle demande une tool, il peut répondre avec un **content vide** + `tool_calls`.
  Si tu fais un `StringOutputParser` direct, tu peux afficher “rien”. D’où la boucle manuelle.

---

### Exemple 5 — Tool calling “pro” (allowlist + logs + JSON final)
Fichier : `manual-tools-pro.ts` (script `npm run 5`)

Ce que tu apprends :
- allowlist stricte (seules les tools autorisées sont exécutées)
- logs d’exécution (durée, args, ok/erreur)
- sortie finale JSON **validée** par un schéma (prête pour UI)
- fallback si le modèle ne respecte pas le format

C’est une très bonne base “production-like”.

---

### Exemple 6 — Agent (boucle tool calls → exécution → réponse)
Fichier : `cli-agent.ts` (script `npm run 6`)

- La CLI affiche la réponse + la liste des tools réellement utilisées.
- Le cœur de la logique agent est dans `agent/invokeAgent.ts`.

Nouveauté : l’agent démarre par une **phase 0 de routage d’intention** (un mini-appel LLM, JSON minuscule) pour décider si des tools sont nécessaires et, si oui, proposer une `toolHint` (ex: forcer `calculate` pour un calcul).

Fichiers importants :
- `agent/invokeAgent.ts` :
  - orchestration (messages, boucle agent, choix de modèle)
  - phase 0 : intent routing (outil ou non, et `toolHint`)
  - boucle agent (max steps)
  - parsing JSON + repair
  - allowlist strict (pas de tool inconnue)
  - timeouts + retries
  - fallback final JSON si ça ne converge pas
- `agent/intentRouter.ts` :
  - router d’intention (phase 0) → retourne `{ intent, shouldUseTool, toolHint? }`
  - robuste (repair + fallback) et volontairement minimal
- `agent/utils.ts` :
  - helpers partagés (timeouts, parsing JSON best-effort, normalisation des tool calls)
- `agent/smokeTest.ts` : test rapide via `npm run agent:test`

Commandes utiles dans la CLI :
- `/help` : affiche les commandes disponibles + les payloads supportés.
- `/review <chemin>` : lit le fichier côté code et demande une review TypeScript structurée.

Note importante sur `/review` :
- `answer` contient uniquement un bloc `BEGIN_META...END_META` (ancrage déterministe).
- Le contenu de la review (summary/issues/quickWins) est dans `payload.kind="dev_review"`.

Nouveau : proposition de modifications (opt-in)
- Après la review, `/review` peut proposer de générer un patch et de l'appliquer.
- Le patch est d'abord créé via la tool `write_text_file` sous forme de **proposition** (aucun fichier n'est modifié).
- La CLI te redemande une confirmation explicite avant d'écrire réellement le fichier sur disque.

Qualité de vie
- Si le chemin est invalide, `/review` affiche un message clair et propose des noms de fichiers proches (ex: `cli-agent.ts`).

Architecture (petit pattern) :
- Les commandes slash (comme `/review`) sont implémentées via le pattern `TaskCommand` dans `commands/`.
  Ajoute une nouvelle commande en créant un fichier dans `commands/` puis en l'enregistrant dans `cli-agent.ts`.

Rendu terminal (sans magie, extensible) :
- `render/` contient un mini framework de rendu CLI **zéro dépendance**.
- Le CLI appelle `render/renderAgentOutput.ts` qui délègue ensuite à un renderer selon `payload.kind` (ex: `dev_review`).
- Helpers ANSI partagés: `render/ansi.ts` (ex: `bold`, `dim`, `color`).

Astuce debug : avec `DEBUG_AGENT=1`, tu verras aussi la décision du routeur (intent/shouldUseTool/toolHint) et, si applicable, quel tool est forcé en premier.

Exemples (dans la CLI `npm run 6`) :
- Calcul (doit utiliser `calculate`) : `calcul 2/6 + 5*4` → `usedTools` non vide, et en debug tu verras souvent `toolHint: 'calculate'`.
- Question “normale” (souvent sans tool) : `explique la différence entre let et const` → `usedTools` reste vide.

---

## 6) Les tools

- `tools/calculateTool.ts` : la tool `calculate` (add/sub/mul/div) validée par Zod
- `tools/readTextFileTool.ts` : lit un fichier local (utile pour une review ou un agent “file-aware”)
- `tools/writeTextFileTool.ts` : propose une écriture de fichier texte via `write_text_file` (ne touche pas au disque sans validation utilisateur)
- `tools/httpGetJsonTool.ts` : GET HTTP + JSON (utile pour récupérer une ressource publique)
- `tools/index.ts` : ré-export des tools
- `agent/tools.ts` : registre allowlist côté agent (`TOOL_REGISTRY`)

Sécurité : si tu exposes ces tools dans un agent, garde une **allowlist** et évite de laisser le modèle lire n'importe quel fichier/URL sans contrôle.

---

## 7) Debug / Breakpoints (VS Code)

Tu as une config de debug VS Code pour `tools-agent.ts` :
- `.vscode/launch.json` → **Debug tools-agent.ts (ts-node/esm)**

Et une config pour la CLI agentique :
- `.vscode/launch.json` → **Debug cli-agent.ts (ts-node/esm)**

Tu peux aussi activer des logs côté agent :

### PowerShell (session courante)
```powershell
$env:DEBUG_AGENT = "1"
npm run 6
```

### PowerShell (persistant)
```powershell
setx DEBUG_AGENT 1
```

---

## 8) Erreurs fréquentes

### `OPENAI_API_KEY environment variable is missing`
- Vérifie que `.env` existe à la racine et contient `OPENAI_API_KEY=...`
- Les scripts importent `dotenv/config` au tout début, donc l’env doit être chargée.

### `Error [AbortError]: Request was aborted`
- L'appel modèle a expiré (timeout) ou a été abort.
- Augmente `AGENT_LLM_TIMEOUT_MS` (ex: `180000`) ou mets `0` pour désactiver le timeout.

### `ENOENT: no such file or directory, open ...`
- Le chemin fourni à `/review` est invalide (typo, mauvais dossier, etc).
- Relance `/review` avec le bon nom. La commande propose aussi des suggestions proches.

### “Le script n’affiche rien” avec les tools
- C’est souvent parce que le modèle a renvoyé `tool_calls` mais pas de texte final.
  Il faut exécuter la tool et renvoyer un `ToolMessage` (c’est ce que font les exemples tool/agent).

---

## 9) Où aller ensuite ? (idées)

- Ajouter une deuxième tool (ex: conversion d’unités) et mettre à jour `TOOL_REGISTRY`
- Remplacer la mémoire “brute” par un vrai résumé (LLM summarizer)
- Ajouter des tests (mocks du modèle) pour valider le parsing/repair
- Ajouter un mode streaming (avec une gestion propre des tool calls)
