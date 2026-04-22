# Vault: Google Drive Semantic & Keyword Search Project Report

## 1. Project Overview

**Vault** is a full-stack Next.js application that enables intelligent search over Google Drive documents using hybrid keyword and semantic search capabilities. Users can index their Drive files and query them using either exact word matching (BM25) or meaning-based search (embeddings), with results synthesized by an LLM assistant.

**Tech Stack:**
- Frontend: React + TypeScript + Tailwind CSS
- Backend: Next.js API Routes + Node.js
- Search: BM25 keyword search + Semantic embeddings (Xenova/multilingual-e5-small)
- LLM: OpenAI GPT-4o-mini for synthesis
- Auth: NextAuth.js with Google OAuth
- Storage: Local JSON files (`.drive-docs.json`, `.drive-embeddings.json`)

---

## 2. System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Frontend (React)                         │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────┐  │
│  │  Drive Panel     │  │  Chat Assistant  │  │  Search Mode │  │
│  │  (Sync/Clear)    │  │  (LLM + Tools)   │  │  (Keyword/   │  │
│  │                  │  │                  │  │   Semantic)  │  │
│  └──────────────────┘  └──────────────────┘  └──────────────┘  │
└──────────────┬─────────────────────────┬──────────────────┬─────┘
               │                         │                  │
        ┌──────▼──────┐         ┌────────▼────────┐  ┌─────▼──────┐
        │ /api/drive/* │         │ /api/chat       │  │ /api/search│
        │              │         │ (streaming)     │  │            │
        └──────┬──────┘         └────────┬────────┘  └─────┬──────┘
               │                         │                  │
        ┌──────▼────────────────┐  ┌─────▼─────────┐  ┌────▼─────────┐
        │   Google Drive API    │  │  Vector Store │  │  Search Lib  │
        │  (googleapis)         │  │  (JSON files) │  │  (BM25 +     │
        │                       │  │               │  │   Embeddings)│
        └──────────────────────┘  └───────────────┘  └──────────────┘
               │                         │
        ┌──────▼────────────────┐  ┌─────▼──────────────┐
        │  File Export +        │  │  Embeddings Model  │
        │  Content Download     │  │  (Xenova/e5-small) │
        └──────────────────────┘  └────────────────────┘
```

---

## 3. Core Mechanisms

### 3.1 Keyword Search (BM25)

**Algorithm:** Okapi BM25 (probabilistic relevance model)

**Implementation:** `/lib/vector-store.ts:76-138`

**Steps:**

1. **Tokenization**
   - Convert query & documents to lowercase
   - Remove special characters
   - Split on whitespace
   - Example: `"What is Node.js?"` → `["what", "is", "nodejs"]`

2. **Document Frequency (DF) Calculation**
   - Count how many documents contain each term
   - Common terms (e.g., "the") have high DF
   - Rare terms have low DF

3. **IDF (Inverse Document Frequency)**
   - Formula: `log((N - df + 0.5) / (df + 0.5) + 1)`
   - Weighs rare terms higher (more informative)
   - Example: "machine" is rarer than "the", scores higher

4. **BM25 Scoring**
   - For each document, sum term contributions:
   - `score = Σ IDF(term) × (TF × (k1 + 1)) / (TF + k1 × (1 - b + b × (dl / avgDl)))`
   - **k1 = 1.5** (term frequency saturation)
   - **b = 0.75** (length normalization factor)
   - **TF** = term frequency in document
   - **dl** = document length, **avgDl** = average document length

5. **Ranking**
   - Sort documents by BM25 score (descending)
   - Return top-K results

**Characteristics:**
- ✅ Fast (O(n) with n = document count)
- ✅ Exact word matching
- ✅ No external models needed
- ❌ Misses synonyms & related concepts
- ❌ Fails for misspellings

---

### 3.2 Semantic Search (Embedding-Based)

**Algorithm:** Cosine similarity on dense embeddings

**Implementation:** `/lib/vector-store.ts:157-185`

**Model:** `Xenova/multilingual-e5-small` (ONNX, 384-dimensional)

**Steps:**

1. **Document Indexing (During Sync)**
   - Read `.drive-docs.json` to get all documents
   - Filter documents that are new or modified
   - Batch embed documents (8 at a time) using the transformer model
   - Store embeddings in `.drive-embeddings.json`

2. **Query Embedding**
   - Convert query to 384-dimensional vector
   - Same model as document embeddings (ensures alignment)
   - Normalized (L2 norm = 1)

3. **Similarity Computation**
   - For each document embedding, compute cosine similarity to query:
   - `similarity = dot(query, doc) / (norm(query) × norm(doc))`
   - Range: [-1, 1], where 1 = identical, 0 = orthogonal

4. **Ranking**
   - Sort documents by cosine similarity (descending)
   - Return top-K results

**Characteristics:**
- ✅ Understands meaning & context
- ✅ Handles synonyms ("cloud computing" ≈ "distributed systems")
- ✅ Works across languages (multilingual model)
- ❌ Slower than BM25 (requires embedding inference)
- ❌ One-time indexing cost
- ❌ Requires model download (300MB+)

---

### 3.3 Google Drive Integration

**Flow:**

```
User Clicks "Sync Drive"
        ↓
[GET] /api/drive/sync (POST)
        ↓
    auth() → verify session + accessToken
        ↓
    listDriveFiles(accessToken) → paginate & fetch all file metadata
        ↓
    For each file batch (5 concurrent):
        ├─ exportFileContent(fileId) → download as plain text
        ├─ Truncate to 50,000 chars
        ├─ upsertDocument() → save to .drive-docs.json (BM25 store)
        └─ Track progress: "Fetching X / Y" via SSE
        ↓
    indexDocumentsBatch(docs) → embed all docs
        ├─ Filter new/modified documents
        ├─ Batch embed (8 at a time)
        ├─ Save to .drive-embeddings.json
        └─ Track progress: "Embedding X / Y" via SSE
        ↓
    Return: { indexed: N, errors: [] }
```

**Key Points:**
- **OAuth 2.0 Token Refresh**: Auto-refresh expired tokens in JWT callback
- **Access Type:** `offline` → receive refresh token
- **Scopes:** `drive.readonly` (read-only, safe)
- **Supported Formats:** Google Docs, Sheets, PDFs, plain text, CSV, Markdown
- **Concurrency:** 5 files fetched in parallel (avoid rate limiting)

---

## 4. Data Flow Diagrams

### 4.1 Sync Flow (Indexing)

```
┌─────────────────────────────────────────────────────────────┐
│                     SYNC FLOW                               │
└─────────────────────────────────────────────────────────────┘

    User Clicks "Sync Drive"
              ↓
    ┌─────────────────────┐
    │ Check Authentication │
    │ (auth session)      │
    └────────┬────────────┘
             │
             ├─ Not authed → 401 Unauthorized
             │
             └─ Authed → Continue
                        ↓
    ┌─────────────────────────────┐
    │ STAGE 1: FETCH FILES        │
    │ (SSE: "fetching")           │
    └────────┬────────────────────┘
             │
             ├─ listDriveFiles() → paginate Drive
             │   (supports 100+ files)
             │
             ├─ For batch of 5 files:
             │   ├─ exportFileContent(fileId)
             │   ├─ Trim whitespace
             │   ├─ Truncate to 50KB
             │   └─ upsertDocument() → .drive-docs.json
             │
             └─ Emit SSE: {current, total, stage: "fetching"}
                        ↓
    ┌─────────────────────────────┐
    │ STAGE 2: EMBED DOCUMENTS    │
    │ (SSE: "embedding")          │
    └────────┬────────────────────┘
             │
             ├─ indexDocumentsBatch()
             │   ├─ Filter new/modified docs
             │   ├─ Batch embed (8 at a time)
             │   │   └─ Xenova/multilingual-e5-small
             │   ├─ Save to .drive-embeddings.json
             │   └─ Emit SSE: {current, total, stage: "embedding"}
             │
             └─ Emit SSE: {done: true, indexed: N, errors: []}
                        ↓
             Complete (on frontend: show "Indexed N files")
```

### 4.2 Search Flow

```
┌─────────────────────────────────────────────────────────────┐
│                   SEARCH FLOW                               │
└─────────────────────────────────────────────────────────────┘

    User: "Find documents about machine learning"
              ↓
    ┌─────────────────────────────────┐
    │ Choose Search Mode              │
    │ [Keyword] [Semantic] [None]     │
    └────────┬────────────────────────┘
             │
    ┌────────┴──────────────┬───────────────────────┐
    │                       │                       │
    ▼ "keyword"             ▼ "semantic"            ▼ null (disabled)
    │                       │                       │
    └─────────┬─────────────┴──────────────────┬────┴────────────┐
              │                                │                 │
       ┌──────▼──────┐              ┌──────────▼────────┐  LLM responds
       │ BM25 Search │              │ Semantic Search   │  w/o search
       │             │              │                   │
       │ ┌─────────┐ │              │ ┌──────────────┐  │
       │ │Tokenize │ │              │ │Embed query   │  │
       │ └────┬────┘ │              │ └────┬─────────┘  │
       │      │      │              │      │            │
       │ ┌────▼────────────┐        │ ┌────▼──────────┐ │
       │ │Calculate IDF    │        │ │Load embeddings│ │
       │ │for each term    │        │ │from .json     │ │
       │ └────┬────────────┘        │ └────┬──────────┘ │
       │      │                     │      │            │
       │ ┌────▼────────────┐        │ ┌────▼──────────┐ │
       │ │BM25 score each  │        │ │Cosine sim     │ │
       │ │document         │        │ │each doc       │ │
       │ └────┬────────────┘        │ └────┬──────────┘ │
       │      │                     │      │            │
       │ ┌────▼────────────┐        │ ┌────▼──────────┐ │
       │ │Sort by score    │        │ │Sort by score  │ │
       │ └────┬────────────┘        │ └────┬──────────┘ │
       │      │                     │      │            │
       │ ┌────▼────────────┐        │ ┌────▼──────────┐ │
       │ │Top-K results    │        │ │Top-K results  │ │
       │ └────┬────────────┘        │ └────┬──────────┘ │
       └──────┴─────────────────────┴──────┴──────────────┘
              │
              └──────────────────┬──────────────────┘
                                 ▼
        ┌────────────────────────────────────┐
        │ searchDrive Tool (in chat)          │
        │ Returns: {results, links}          │
        └────────┬───────────────────────────┘
                 │
        ┌────────▼──────────────────────────┐
        │ LLM Synthesis                      │
        │ ├─ Analyze snippets               │
        │ ├─ Mention search mode used       │
        │ ├─ Answer user question           │
        │ └─ Include Sources section        │
        └────────┬──────────────────────────┘
                 │
                 ▼
        "Found via [keyword/semantic] search:
         ...synthesized answer...

         **Sources:**
         - [file1.pdf](link)
         - [file2.docx](link)"
```

### 4.3 Chat Flow (LLM Integration)

```
┌─────────────────────────────────────────────────────────────┐
│                   CHAT FLOW                                 │
└─────────────────────────────────────────────────────────────┘

    User Message: "Tell me about machine learning"
              ↓
    ┌─────────────────────────────────┐
    │ POST /api/chat                   │
    │ ├─ messages                      │
    │ ├─ searchMode: "semantic"        │
    │ ├─ system prompt (optional)      │
    │ └─ tools (optional)              │
    └────────┬────────────────────────┘
             │
    ┌────────▼──────────────────────────┐
    │ Determine System Prompt           │
    │                                   │
    │ IF searchMode == "keyword":       │
    │  → "Keyword search (exact words)" │
    │ ELSE IF searchMode == "semantic": │
    │  → "Semantic search (meaning)"    │
    │ ELSE:                             │
    │  → "General LLM (no search)"      │
    └────────┬───────────────────────────┘
             │
    ┌────────▼──────────────────────────┐
    │ Register searchDrive Tool         │
    │ (only if searchMode != null)      │
    │                                   │
    │ Tool executes:                    │
    │  1. keywordSearch() OR            │
    │  2. semanticSearch()              │
    │  3. Build links for each result   │
    │  4. Return {results, links}       │
    └────────┬───────────────────────────┘
             │
    ┌────────▼──────────────────────────┐
    │ streamText() via OpenAI GPT-4o    │
    │                                   │
    │ ├─ System prompt (context)        │
    │ ├─ Conversation history           │
    │ ├─ Available tools                │
    │ └─ Stream response                │
    └────────┬───────────────────────────┘
             │
             ├─ LLM decides:
             │  ├─ Use searchDrive tool? (if search mode enabled)
             │  └─ Or answer from knowledge?
             │
             └─ Tool Call (if triggered):
                ├─ Execute searchDrive(query, topK)
                ├─ Get {results: [{fileName, snippet, score, link}]}
                └─ LLM gets results back
                   │
                   └─ Synthesize final response:
                      ├─ Mention search mode
                      ├─ Cite retrieved files
                      ├─ Answer question
                      └─ Include **Sources:** links

```

---

## 5. File Structure

```
vault/
├── app/
│   ├── api/
│   │   ├── auth/[...nextauth]/route.ts       (OAuth, token refresh)
│   │   ├── drive/
│   │   │   ├── sync/route.ts                 (SSE streaming indexing)
│   │   │   ├── files/route.ts                (list indexed files)
│   │   │   └── clear/route.ts                (delete indices)
│   │   ├── chat/route.ts                     (LLM with search tools)
│   │   └── search/route.ts                   (direct search endpoint)
│   ├── page.tsx                              (home)
│   ├── layout.tsx                            (root)
│   └── assistant.tsx                         (chat UI)
├── components/
│   ├── drive/
│   │   └── drive-panel.tsx                   (sync/clear buttons + progress)
│   ├── search-mode-selector.tsx              (keyword/semantic toggle)
│   └── assistant-ui/                         (chat components)
├── lib/
│   ├── vector-store.ts                       (BM25 + embeddings + search)
│   ├── google-drive.ts                       (Drive API wrapper)
│   ├── auth.ts                               (NextAuth config)
│   ├── search-context.tsx                    (search mode state)
│   └── custom-transport.ts                   (chat transport)
├── types/
│   └── xenova.d.ts                           (embedding model types)
├── .drive-docs.json                          (BM25 document store)
├── .drive-embeddings.json                    (embedding cache)
└── next.config.ts                            (server config)
```

---

## 6. Key Features

### 6.1 Hybrid Search Options

| Feature | Keyword (BM25) | Semantic (Embeddings) |
|---------|---|---|
| **Speed** | Fast (~ms) | Slower (requires embedding inference) |
| **Accuracy** | Good for exact terms | Better for meaning & synonyms |
| **Recall** | Exact word match only | Conceptually related documents |
| **Model** | None (pure algorithm) | Xenova/multilingual-e5-small |
| **Best For** | "Find the PDF about Node.js" | "Show me cloud computing resources" |

### 6.2 OAuth Token Management

- Stores `accessToken`, `refreshToken`, `expiresAt` in JWT
- Auto-refreshes 1 minute before expiry
- Fallback: User signs out and re-authenticates
- Scope: `drive.readonly` (read-only access)

### 6.3 Server-Sent Events (SSE) for Progress

```
Data stream example:
data: {"current": 5, "total": 118, "stage": "fetching"}
data: {"current": 10, "total": 118, "stage": "fetching"}
...
data: {"current": 50, "total": 118, "stage": "embedding"}
data: {"current": 100, "total": 118, "stage": "embedding"}
data: {"done": true, "indexed": 118, "errors": []}
```

- Frontend consumes EventSource stream
- Updates progress bar in real-time
- Displays current stage ("Fetching" or "Embedding")

### 6.4 LLM Integration

- Uses OpenAI GPT-4o-mini for synthesis
- System prompt varies by search mode:
  - **Keyword:** "Results found via exact word matching"
  - **Semantic:** "Results found via meaning similarity"
  - **None:** General knowledge-based response
- Tool: `searchDrive` executes appropriate search
- Hardcoded Sources links (not dependent on LLM compliance)

---

## 7. Performance Characteristics

| Operation | Time | Notes |
|-----------|------|-------|
| Fetch 118 files | ~30-60s | Depends on file size, Google API rate limits |
| Embed 118 docs | ~20-40s | Batch size 8, model inference on CPU |
| BM25 search | <100ms | O(n) tokenization + scoring |
| Semantic search | 500ms-2s | Embedding inference time |
| LLM synthesis | 2-5s | Depends on OpenAI API latency |

---

## 8. Future Improvements

1. **Two-Stage Hybrid Search** (reranking)
   - BM25 filters to top 15 candidates
   - Semantic search re-ranks only those (faster)

2. **Vector Database** (LanceDB, Pinecone)
   - Replace JSON embeddings with proper DB
   - Better for large document sets (1000+)

3. **Caching**
   - Cache embeddings by document hash
   - Skip re-embedding unchanged documents

4. **Model Switching**
   - Support different embedding models
   - Trade-off: speed vs. accuracy

5. **Full-Text Search**
   - Index documents with database (PostgreSQL + pgvector)
   - Combine keyword + semantic in one query

6. **Multi-Language Support**
   - Current model already multilingual
   - Add language detection & switching

---

## 9. Dependencies

**Core:**
- `next` — React framework
- `next-auth` — Authentication
- `googleapis` — Google Drive API
- `@xenova/transformers` — Embedding inference (local, no API key)
- `ai` — AI SDK for LLM streaming
- `@openai/sdk` — OpenAI API

**UI:**
- `react` — Frontend
- `tailwindcss` — Styling
- `shadcn/ui` — Component library
- `lucide-react` — Icons

---

## 10. Security Considerations

✅ **Implemented:**
- OAuth 2.0 with refresh tokens
- Read-only Drive access (`drive.readonly`)
- Server-side token validation
- No credentials in frontend code

⚠️ **To Consider:**
- Rate limiting on sync endpoint
- File size limits (50KB per document)
- API key protection (use `.env.local`)
- CORS policy enforcement

---

## Conclusion

Vault combines classical information retrieval (BM25) with modern deep learning (embeddings) to provide flexible, accurate search over personal document collections. The hybrid approach lets users choose between precision (keyword) and recall (semantic), with real-time indexing and LLM-powered synthesis for natural answers.
