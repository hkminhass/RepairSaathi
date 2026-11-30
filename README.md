# RepairSaathi — Voice-First Business Assistant

> **Your Business, Just a Conversation Away.**  
> Built for the **Scaler × Wispr Flow — India Runs on Voice** Hackathon (Theme: *Livelihoods and Small Business*).

RepairSaathi helps independent Indian service professionals — electricians, plumbers, AC/appliance technicians, and mechanics — manage customers, repair jobs, appointments, and payments simply by speaking naturally in **Hindi, Hinglish, Marathi, or English**.

---

## Why RepairSaathi?

Most local technicians manage their business across phone calls, WhatsApp chats, paper notebooks, and memory — leading to missed appointments, lost customer histories, and forgotten payment follow-ups.

RepairSaathi replaces complex forms with a voice-first workflow:
1. **Tap the mic and speak naturally** (or type in the editable fallback box).
2. **See live transcription** and edit if needed.
3. **Review the structured action preview** extracted from your speech.
4. **Confirm & save** to persistent SQLite storage.
5. **Ask questions about your business** ("Kitne customers ka payment abhi baaki hai?") and get answers grounded strictly in saved database records.

---

## Key Features

- **Multilingual Voice & NLU Engine**: Supports Hindi (Devanagari & Romanized), Hinglish, Marathi (Devanagari & Romanized), and English without requiring any paid API key. Optional `OPENAI_API_KEY` enhancement is supported via environment variables.
- **Browser Speech Recognition + Honest Fallback**: Uses the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) for `en-IN` (Hinglish), `hi-IN` (Hindi), and `mr-IN` (Marathi), plus Text-to-Speech (`speechSynthesis`) reply playback, an editable transcript box, and one-tap demo commands when a browser lacks native speech support.
- **End-to-End Business Management**:
  - **Voice Assistant**: Speak commands or ask questions; confirm before database mutations.
  - **Dashboard**: Today's jobs, upcoming appointments, active/completed counts, pending payments, monthly revenue, and recent activity.
  - **Customers**: Search, create/edit customers, view complete job & payment history.
  - **Repair Jobs**: Track `New`, `Scheduled`, `In Progress`, `Completed`, and `Cancelled` jobs with Indian dates (`IST`) and `INR (₹)` estimates/final costs.
  - **Payments**: Record full or partial payments, compute remaining balances automatically, and prevent accidental double-entries via `idempotency_key` enforcement.
  - **Settings**: Business profile, preferred spoken & reply languages, TTS toggle, browser speech diagnostics, and one-click **Reset Demo Data**.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Backend**: Node.js 22, Express, TypeScript, Zod validation
- **Database**: SQLite (Node 22 built-in `node:sqlite`, persisted via Docker volume)
- **Containerization**: Docker, Docker Compose, Nginx reverse proxy

---

## Quick Start with Docker Compose (Recommended)

No API keys or secrets are required.

```bash
git clone https://github.com/hkminhass/RepairSaathi.git
```

```bash
cd RepairSaathi
```

```bash
cp .env.example .env
```

```bash
docker compose up --build
```

Once running:
- **Web App**: `http://localhost:3000`
- **Backend API Health**: `http://localhost:4000/api/health`
- **SQLite Persistence**: Stored in Docker volume `repairsaathi_data` at `/app/data/repairsaathi.db`.

To stop containers:

```bash
docker compose stop
```

To stop containers and remove them (keep the data volume):

```bash
docker compose down
```

---

## Local Development Setup (Without Docker)

Requires **Node.js 22+**.

### 1. Start the Backend
```bash
cd backend
npm install
npm run dev
```
The API starts at `http://localhost:4000` and automatically initializes `./data/repairsaathi.db` with realistic Indian sample records.

### 2. Start the Frontend
In a second terminal:
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in **Google Chrome** or **Microsoft Edge** for best live Hindi/Marathi/Hinglish microphone support.

### 3. Run Automated Tests
```bash
cd backend
npm test
```

---

## Complete Demonstration Workflow

You can speak these commands into the microphone (or click the Quick Demo chips in the Voice Assistant tab):

1. **Create Customer & Scheduled Job**:  
   `"Rahul ka AC repair job add karo. Kal subah 11 baje appointment hai. Estimate 1500 rupaye hai."`  
   → Review extracted JSON (`Rahul`, `AC Repair`, `Tomorrow, 11:00 AM`, `₹1,500`, `Scheduled`) → Click **Confirm & Save**.
2. **Update Job Status**:  
   `"Rahul ka kaam complete ho gaya."`  
   → Review status change (`Completed`) → Click **Confirm & Save**.
3. **Record Partial Payment**:  
   `"Rahul ne 500 rupaye diye."`  
   → Review payment (`₹500 Cash`, remaining balance `₹1,000`) → Click **Confirm & Save**.
4. **Query Business Records**:  
   `"Rahul ka kitna payment baaki hai?"` → Answers `₹1,000` remaining from SQLite.  
   `"Kitne customers ka payment abhi baaki hai?"` → Returns exact count & customer breakdown.  
   `"Aaj kitne jobs hain?"` / `"Kal ke pending jobs dikhao."` / `"Is mahine kitna payment receive hua?"`

---

## Known Limitations

- **Browser Speech Recognition**: Live microphone STT relies on the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`), which works best in Chrome/Edge on desktop and Android; browsers like Firefox do not expose it and automatically fall back to the editable text command input.
- **No Built-in Auth**: Designed as a single-shop hackathon prototype with zero login friction so technicians can open and speak immediately.
- **Audio Capture Storage**: Transcription is processed client-side by the browser's speech engine; raw audio files are not stored on the server.
