# Workshop LangChain (TypeScript) — 30 minutes, de 0 à agent

Ce workshop est conçu pour un·e débutant·e : tu exécutes, tu observes, puis tu modifies.

## Objectifs

À la fin, tu sais :
- écrire un chain `Prompt -> LLM -> Parser`
- forcer une sortie JSON validée (Zod)
- comprendre et exécuter le **tool calling**
- faire tourner un mini **agent** (boucle tool calls)

---

## 0) Setup (3 min)

1. Installer les dépendances :

```bash
npm install
```

2. Créer `.env` à la racine :

```dotenv
OPENAI_API_KEY=...

# (Optionnel) timeouts + debug agent (ms). Mets 0 pour désactiver.
AGENT_LLM_TIMEOUT_MS=120000
AGENT_TOOL_TIMEOUT_MS=30000
DEBUG_AGENT=0
```

3. Smoke test rapide :

```bash
npm run agent:test
```

Si ça marche, tu es prêt.

---

## 1) Hello LangChain : prompt simple (5 min)

Lance :

```bash
npm run 1
```

Fichier : `hello.ts`

### Ce que tu dois repérer
- `PromptTemplate` définit un texte avec des variables `{topic}`, `{level}`
- `prompt.pipe(model).pipe(new StringOutputParser())` retourne une string

### Exercice (2 min)
Dans `hello.ts` :
- Change `topic` et `level` (ex: topic = "les fonctions fléchées", level = "débutant")
- Mets `temperature: 0` et compare le style de réponse

---

## 2) Sortie structurée (JSON) avec Zod (7 min)

Lance :

```bash
npm run 2
```

Fichier : `structured.ts`

### Ce que tu dois repérer
- `ExplanationSchema` = contrat de sortie (Zod)
- `StructuredOutputParser.fromZodSchema(...)` valide la réponse
- `parser.getFormatInstructions()` explique au modèle le format attendu

### Exercice (3 min)
Dans `structured.ts` :
1) Ajoute un champ `keywords: z.array(z.string()).min(3).max(8)` dans le schema.
2) Relance. Observe : si le modèle ne respecte pas, la validation casse.
3) Corrige en ajoutant dans le prompt une contrainte claire (et en gardant `getFormatInstructions()`).

---

## 3) Mini-CLI : mémoire + repair (7 min)

Lance :

```bash
npm run 3
```

Fichier : `cli.ts`

### Ce que tu dois repérer
- `history` stocke un mini résumé des échanges
- `invokeWithRepair()` : si parsing échoue, on reprompt pour “réparer” la sortie

### Exercice (3 min)
Dans `cli.ts` :
- Diminue `HISTORY_MAX_CHARS` à 500
- Discute 5-6 messages
- Observe à quel moment le contexte se perd

Option : change `HISTORY_MAX_CHARS` à 4000 et observe l’effet.

---

## 4) Tool calling : comprendre le “content vide” (5 min)

Lance :

```bash
npm run 4
```

Fichier : `tools-agent.ts`

### Concept clé
Quand tu bind une tool, le modèle peut répondre avec :
- `tool_calls`: une liste d’appels à exécuter
- `content`: parfois vide

Donc si tu parses seulement `content`, tu peux avoir “rien”.
La solution :
1) détecter les `tool_calls`
2) exécuter l’outil côté code
3) renvoyer un `ToolMessage` au modèle
4) redemander une réponse finale

### Exercice (2 min)
Dans `tools-agent.ts` :
- change la question pour forcer une division (`a=12, b=0`) et observe la gestion d’erreur

---

## 5) Tool calling “pro” : allowlist + logs + JSON final (5 min)

Lance :

```bash
npm run 5
```

Fichier : `manual-tools-pro.ts`

### Ce que tu dois repérer
- `TOOL_REGISTRY`: allowlist (sécurité)
- logs `usedTools`: args / ok / erreur / durée
- sortie finale **validée** par Zod (prête UI)
- fallback si le modèle ne respecte pas le JSON

### Exercice (2 min)
- Change la question pour faire `12 / 4` puis `12 - 4`.
- Vérifie que `usedTools` reflète exactement les appels.

---

## 6) Agent : boucle + tools + sortie JSON (5 min)

Lance :

```bash
npm run 6
```

Fichiers :
- `cli-agent.ts` (interface utilisateur)
- `agent/invokeAgent.ts` (cœur agent)

### Ce que tu dois repérer dans l’agent
- boucle `MAX_STEPS`
- allowlist strict via `TOOL_REGISTRY`
- **phase 0 (intent router)** : petit JSON qui décide si on active les tools et peut donner une `toolHint` (ex: `calculate`)
- parsing robuste + repair JSON
- timeouts + retries
- fallback final JSON si ça ne converge pas

### Exercice (2 min)
Dans `cli-agent.ts` :
- Après chaque tour, affiche aussi `usedTools.length`.
- Pose une question qui **n’a pas besoin** de calcul et vérifie que `usedTools` reste vide.

### Bonus (2 min) — Review de fichier dans la CLI
Dans la CLI (`npm run 6`), teste :
- `/help`
- `/review agent/invokeAgent.ts`

L'idée : lire le fichier côté code (déterministe), puis demander au modèle une review structurée.

Note : la sortie de `/review` est structurée ainsi :
- `answer` contient uniquement le bloc `BEGIN_META...END_META` (ancrage)
- la review (résumé, issues, quick wins) est dans `payload.kind="dev_review"` et rendue via `render/`

Option (opt-in) : proposition de patch + validation
- Après la review, la CLI te demande si tu veux générer une proposition de modification.
- Le modèle appelle `write_text_file` pour créer une **proposition** (aucun fichier n'est modifié à ce stade).
- La CLI te redemande une confirmation avant d'appliquer l'écriture sur disque.

Où c'est codé :
- `commands/taskCommand.ts` : interface + runner
- `commands/reviewCommand.ts` : implémentation de `/review`
- `commands/helpCommand.ts` : implémentation de `/help`
- `render/` : rendu terminal (registry de renderers + renderer `dev_review`)

Où est la logique agent :
- `agent/invokeAgent.ts` : orchestration + boucle agent
- `agent/intentRouter.ts` : phase 0 (intent + shouldUseTool + toolHint)
- `agent/utils.ts` : helpers partagés (timeouts, parsing JSON best-effort, normalisation tool calls)

---

## Debug rapide

### Activer les logs tool calls dans l’agent

PowerShell (session courante) :
```powershell
$env:DEBUG_AGENT = "1"
npm run 6
```

### Breakpoints
Utilise la config VS Code dans `.vscode/launch.json` (debug Node + ts-node/esm).

---

## Mini-défis (si tu as 10 min de plus)

1) Ajoute une 2ᵉ tool “convert” (ex: celsius↔fahrenheit) dans `tools/`.
2) Ré-exporte dans `tools/index.ts`.
3) Ajoute-la dans `agent/tools.ts` (`TOOL_REGISTRY`).
4) Demande au `cli-agent` : “Convertis 20°C en Fahrenheit”.

---

## Checklist mentale (à retenir)

- Si tu veux une sortie fiable → **Zod + StructuredOutputParser**
- Si tu bind des tools → le modèle peut renvoyer `tool_calls` avec `content` vide
- Exécuter une tool = côté code, pas côté modèle
- Un agent minimal = boucle (LLM → tool_calls → exécution → ToolMessages → LLM)
