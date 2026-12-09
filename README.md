# Lost & Found Detective (PromptWars × NIAT_Aurora)

An AI-powered Lost & Found web platform built for **Google Cloud Run** and **Google Gemini Multimodal Agents**, designed to stay well under the **10 MB** repository limit with zero committed datasets or binary weights.

## Key Differentiators

1. **4-Agent Pipeline (`src/agents/detectiveWorkflow.js`):**
   - **Vision Intake Agent (`gemini-2.5-flash`):** Extracts category, colors, public tags, screen-reader `alt` text, PII flags, and **confidential verification traits** (`hiddenTraits`) that are never returned by public listing APIs.
   - **2-Stage Autonomous Matching Agent:** Stage 1 pre-filters candidates by **Haversine distance**, **timestamp plausibility**, **cached `gemini-embedding-001` cosine similarity**, and attribute overlap before invoking Stage 2 multimodal visual judging on only the top-K candidates.
   - **Ownership Verification Agent:** Generates 3 targeted anti-spoofing questions from hidden traits, evaluates claimant answers semantically, and locks verification after 3 failed attempts.
   - **Recovery & Handoff Agent:** Issues a CSPRNG 6-digit Claim Code, provides a safe handoff location + Google Maps link, and streams live notifications via Server-Sent Events (SSE).
2. **Security & Efficiency:**
   - Environment-only `GEMINI_API_KEY` (never committed or logged).
   - Magic-byte verification + 4 MB cap on uploaded PNG/JPEG/WEBP images.
   - Strict CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and non-root Alpine `Dockerfile`.
3. **Accessibility:**
   - Semantic HTML5 landmarks, skip link, keyboard-accessible tabs and modals, `aria-live="polite"` notifications, and AI-generated image `alt` descriptions.

## Quick Start (Local)

```bash
npm install
cp .env.example .env
# Add your free Gemini API key from https://aistudio.google.com/apikey into .env
npm test
npm start
```

Open `http://localhost:8080`.

## Deploy to Google Cloud Run

```bash
gcloud run deploy lost-found-detective \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=YOUR_KEY_HERE
```
